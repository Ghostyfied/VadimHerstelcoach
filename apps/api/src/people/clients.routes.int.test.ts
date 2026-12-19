import { randomUUID } from 'node:crypto';
import {
  activePractitionerListResponseSchema,
  type ClientListResponse,
  clientCreateResponseSchema,
  clientInvitationResendResponseSchema,
  clientListResponseSchema,
  clientRowOverviewSchema,
  clientSummaryResponseSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  failingLastDatabase,
  impatientDatabase,
  ownerRow,
  ownerRows,
  whileAChangeIsUncommitted,
  whileAccountRowIsHeld,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  makeAccount,
  makeInvitation,
  makeMembership,
  makeSchemaVersion,
  makeTraining,
  makeTrajectory,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { readOutbox } from '../../test-support/outbox.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  stateOf,
  tokenOf,
} from '../../test-support/route-tests.ts';
import { type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { tokenHash } from '../access/tokens.ts';
import type { Database } from '../db/database.ts';

// No route of this file writes to the audit log: only the owner's team changes do.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-14T09:00:00.000Z');
const day = 24 * 60 * 60_000;
const earlier = new Date(moment.getTime() - day);
const inAWeek = new Date(moment.getTime() + 7 * day);
// After the fixed start of the factory's memberships.
const endedAt = new Date('2026-06-01T09:00:00.000Z');
const newClient = { name: 'Noor Nieuw', email: 'noor@example.test', language: 'en' } as const;

/** The app with the recording mailer of the route tests, on this worker's database or on `db`. */
const setUp = (
  clock: TestClock,
  mail: 'working' | 'failing' = 'working',
  db: Database = workerDatabase(),
) => appWithRecordingMailer(clock, { mail, db });

/**
 * Two organisations. In the first: a client signed in, Robin, whose team has one member, Bo, signed
 * in; an invited client, Ina, on Bo's team too, with an open link; a practitioner on no team; the
 * owner, on no team; another client, signed in. In the second: a practitioner signed in, a member
 * of a client of their own.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const self = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const member = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Bo Lid', roleLabel: 'strength_trainer' },
  });
  const invited = await makeAccount(first, {
    role: 'client',
    state: 'invited',
    name: 'Ina Uitgenodigd',
    language: 'en',
  });
  const invitation = await makeInvitation(invited, { expiresAt: inAWeek });
  await makeMembership(invited, member.account);
  const outsider = await signInAs(first, 'practitioner', {
    clock,
    account: { name: 'Olle Buiten' },
  });
  const owner = await signInAs(first, 'owner', {
    clock,
    secondStepAt: moment,
    account: { name: 'Olga Eigenaar', roleLabel: 'technique_analyst' },
  });
  const anotherClient = await signInAs(first, 'client', { clock, account: { name: 'Ab Ander' } });
  const elsewhereClient = await makeAccount(second, { role: 'client', name: 'Eva Elders' });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: elsewhereClient,
    account: { name: 'Els Elders' },
  });
  return {
    first,
    second,
    self,
    member,
    invited,
    invitation,
    outsider,
    owner,
    anotherClient,
    elsewhere,
    elsewhereClient,
  };
}

type World = Awaited<ReturnType<typeof practice>>;
type Caller = readonly [string, number, string, (w: World) => string | undefined];

/**
 * That the route at `path` answers the caller of `cookie`, a caller it allows, with 200: what tells
 * a refusal of the route from the answer to an address no route has.
 */
async function expectServed(
  routes: Awaited<ReturnType<typeof setUp>>,
  method: 'GET' | 'POST',
  path: string,
  cookie: string,
): Promise<void> {
  expect((await routes.call(method, path, cookie)).status).toBe(200);
}

/** The rows of `table` of the organisation that belong to the account `accountId`. */
async function rowsOfAccount(
  table: 'invitations' | 'team_memberships',
  organisation: Organisation,
  accountId: string,
): Promise<Record<string, unknown>[]> {
  const column = table === 'invitations' ? 'account_id' : 'client_account_id';
  return (await ownerRows(table, organisation)).filter((row) => row[column] === accountId);
}

// Kind C: a practitioner route that is not about one client.
const kindCRefused: readonly Caller[] = [
  ['a client', 403, 'not_allowed', (w) => w.self.cookie],
  ['nobody signed in', 401, 'not_signed_in', () => undefined],
];

// Kind A, the client summary, asked about Robin: callers 2, 3, 5, 6 and 7 of the matrix.
const kindARefused: readonly Caller[] = [
  [
    'a practitioner of the organisation not on the team',
    404,
    'not_found',
    (w) => w.outsider.cookie,
  ],
  ['a practitioner of another organisation', 404, 'not_found', (w) => w.elsewhere.cookie],
  ['another client', 404, 'not_found', (w) => w.anotherClient.cookie],
  ['nobody signed in', 401, 'not_signed_in', () => undefined],
  ['the owner, not on the team', 404, 'not_found', (w) => w.owner.cookie],
];

// Kind B, the invitation of Ina: callers 2, 3, 6 and 7 of the matrix, and any other client.
const kindBRefused: readonly Caller[] = [
  [
    'a practitioner of the organisation not on the team',
    404,
    'not_found',
    (w) => w.outsider.cookie,
  ],
  ['a practitioner of another organisation', 404, 'not_found', (w) => w.elsewhere.cookie],
  ['a client who is not Ina', 404, 'not_found', (w) => w.anotherClient.cookie],
  ['nobody signed in', 401, 'not_signed_in', () => undefined],
  ['the owner, not on the team', 404, 'not_found', (w) => w.owner.cookie],
];

const summaryOf = (id: string): string => `/api/clients/${id}`;
const invitationOf = (id: string): string => `/api/clients/${id}/invitation`;

// The row of a client with no trajectory, no mark and no training.
const nothingOn = { openItems: 0, signals: [], trajectory: null, next: null };
const entrySchema = clientListResponseSchema.shape.clients.element;
const keysOf = (shape: object): string[] => Object.keys(shape).sort();
const rowTrajectorySchema = clientRowOverviewSchema.shape.trajectory.unwrap();
const robinsNote = 'Mijn knie zeurt sinds gisteren';

/** The response's clients, parsed with the shared schema; the status must be 200. */
async function listIn(response: Response): Promise<ClientListResponse['clients']> {
  expect(response.status).toBe(200);
  return clientListResponseSchema.parse(await response.json()).clients;
}

const signalsOf = (listed: ClientListResponse['clients'], name: string) =>
  listed.find((client) => client.name === name)?.overview.signals;

/**
 * Today is Monday 14 December 2026, and the practice's inactivity days are 7. On Bo's team besides
 * Robin and Ina: Kees, active, whose trajectory began on 7 December, with nothing logged; Lot,
 * active, whose trajectory's end date, 10 December, has passed, with a training of the 12th; and
 * Wim, withdrawn, whose trajectory's end date, 30 November, has passed, with a training with pain
 * `more`. Robin's trajectory runs from 1 December, with a next from 1 March, and a training of the
 * 13th with a note and pain `more`.
 */
async function rowsRecord(w: World) {
  const bo = w.member.account;
  const kees = await makeAccount(w.first, { role: 'client', name: 'Kees Stil' });
  const lot = await makeAccount(w.first, { role: 'client', name: 'Lot Laat' });
  const wim = await makeAccount(w.first, { role: 'client', state: 'withdrawn', name: 'Wim Weg' });
  for (const client of [kees, lot, wim]) {
    await makeMembership(client, bo);
  }
  await makeTrajectory(kees, bo, { startDate: '2026-12-07', endDate: '2027-01-31' });
  await makeTrajectory(lot, bo, { startDate: '2026-10-01', endDate: '2026-12-10' });
  await makeTraining(await makeSchemaVersion(lot, bo), {
    loggedAt: new Date('2026-12-12T08:00:00.000Z'),
    loggedOn: '2026-12-12',
  });
  await makeTrajectory(wim, bo, { startDate: '2026-10-01', endDate: '2026-11-30' });
  await makeTraining(await makeSchemaVersion(wim, bo), {
    loggedAt: new Date('2026-11-20T08:00:00.000Z'),
    loggedOn: '2026-11-20',
    pains: ['more'],
  });
  await makeTrajectory(w.self.account, bo, { startDate: '2026-12-01', endDate: '2027-02-28' });
  await makeTrajectory(w.self.account, bo, {
    slot: 'next',
    startDate: '2027-03-01',
    endDate: '2027-05-30',
  });
  const robinsTraining = await makeTraining(await makeSchemaVersion(w.self.account, bo), {
    loggedAt: new Date('2026-12-13T08:00:00.000Z'),
    loggedOn: '2026-12-13',
    note: robinsNote,
    pains: ['more'],
  });
  return { kees, lot, wim, robinsTraining };
}

describe('the kind C routes, for a caller who is not a practitioner', () => {
  const kindCRoutes = [
    ['GET', '/api/clients'],
    ['POST', '/api/clients'],
    ['GET', '/api/active-practitioners'],
  ] as const;

  it.each(
    kindCRoutes.flatMap(([method, path]) =>
      kindCRefused.map(([who, status, code, cookieOf]) => ({
        method,
        path,
        who,
        cookieOf,
        status,
        code,
      })),
    ),
  )(
    'answers $method $path $code for $who, naming no client or practitioner and changing nothing',
    async ({ method, path, cookieOf, status, code }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(method, path, cookieOf(w), newClient);

      const text = await response.clone().text();
      for (const name of ['Robin Cliënt', 'Ina Uitgenodigd', 'Bo Lid', 'Olga Eigenaar']) {
        expect(text).not.toContain(name);
      }
      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each([
    ['a body that is not JSON', 'not json'],
    ['a field beyond the three', { ...newClient, isOwner: true }],
  ])(
    'answers POST /api/clients not_allowed for a client who sends %s: the access check comes before the body',
    async (_what, body) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', '/api/clients', w.self.cookie, body);

      await expectRefused(response, 403, 'not_allowed');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('GET /api/clients', () => {
  it('gives a practitioner exactly the clients on whose team they are an active member, by name, each with only id, name, state and overview, and changes no row', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const ended = await makeAccount(w.first, { role: 'client', name: 'Cas Gestopt' });
    await makeMembership(ended, w.member.account, { endedAt });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', '/api/clients', w.member.cookie);

    expect(response.status).toBe(200);
    const text = await response.text();
    const body = JSON.parse(text);
    expect(clientListResponseSchema.parse(body)).toEqual({
      clients: [
        { id: w.invited.id, name: 'Ina Uitgenodigd', state: 'invited', overview: nothingOn },
        { id: w.self.account.id, name: 'Robin Cliënt', state: 'active', overview: nothingOn },
      ],
    });
    for (const row of body.clients) {
      expect(Object.keys(row).sort()).toEqual(keysOf(entrySchema.shape));
      expect(Object.keys(row.overview).sort()).toEqual(keysOf(clientRowOverviewSchema.shape));
    }
    for (const value of [ended.id, w.anotherClient.account.id, w.elsewhereClient.id]) {
      expect(text).not.toContain(value);
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('gives the owner only the clients on whose team they are, and a practitioner on no team none', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const ownersClient = await makeAccount(w.first, { role: 'client', name: 'Pim Eigen' });
    await makeMembership(ownersClient, w.owner.account);
    const routes = await setUp(clock);

    const owners = await routes.call('GET', '/api/clients', w.owner.cookie);
    const outsiders = await routes.call('GET', '/api/clients', w.outsider.cookie);

    expect(clientListResponseSchema.parse(await owners.json())).toEqual({
      clients: [{ id: ownersClient.id, name: 'Pim Eigen', state: 'active', overview: nothingOn }],
    });
    expect(clientListResponseSchema.parse(await outsiders.json())).toEqual({ clients: [] });
  });

  it("gives a practitioner who is deactivated, or whose membership has ended, nothing of the team's clients", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const gone = await signInAs(w.first, 'practitioner', { clock });
    await makeMembership(w.self.account, gone.account, { endedAt });
    const deactivated = await signInAs(w.first, 'practitioner', {
      clock,
      memberOf: w.self.account,
      account: { state: 'deactivated' },
    });
    const routes = await setUp(clock);

    const endedAnswer = await routes.call('GET', '/api/clients', gone.cookie);

    expect(clientListResponseSchema.parse(await endedAnswer.json())).toEqual({ clients: [] });
    await expectRefused(
      await routes.call('GET', '/api/clients', deactivated.cookie),
      401,
      'not_signed_in',
    );
  });

  it("gives a practitioner of another organisation their own organisation's clients alone", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('GET', '/api/clients', w.elsewhere.cookie);

    expect(clientListResponseSchema.parse(await response.json())).toEqual({
      clients: [
        { id: w.elsewhereClient.id, name: 'Eva Elders', state: 'active', overview: nothingOn },
      ],
    });
  });
});

describe("GET /api/clients, each client's row", () => {
  it("answers each client's open items, signals, trajectory with its start date and week and next trajectory; a client who is not active has no open item and no signal", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const rows = await rowsRecord(w);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', '/api/clients', w.member.cookie);

    expect(response.status).toBe(200);
    const body = JSON.parse(await response.text());
    // Each trajectory's keys as sent, before the schema's parse could refuse one more.
    const trajectoryKeys = body.clients.flatMap(
      ({ overview }: { overview: { trajectory: object | null } }) =>
        overview.trajectory === null ? [] : [Object.keys(overview.trajectory).sort()],
    );
    expect(trajectoryKeys).toEqual(
      Array.from({ length: 4 }, () => keysOf(rowTrajectorySchema.shape)),
    );
    const listed = clientListResponseSchema.parse(body).clients;
    expect(listed.map(({ name, overview }) => [name, overview])).toEqual([
      ['Ina Uitgenodigd', nothingOn],
      [
        'Kees Stil',
        {
          openItems: 0,
          signals: [{ kind: 'nothingLogged', days: 7 }],
          trajectory: { state: 'running', startDate: '2026-12-07', week: { number: 2, of: 8 } },
          next: null,
        },
      ],
      [
        'Lot Laat',
        {
          openItems: 1,
          signals: [{ kind: 'endDatePassed', endDate: '2026-12-10' }],
          trajectory: { state: 'running', startDate: '2026-10-01', week: { number: 11, of: 11 } },
          next: null,
        },
      ],
      [
        'Robin Cliënt',
        {
          openItems: 1,
          signals: [{ kind: 'morePain' }],
          trajectory: { state: 'running', startDate: '2026-12-01', week: { number: 2, of: 13 } },
          next: { startDate: '2027-03-01' },
        },
      ],
      [
        'Wim Weg',
        {
          openItems: 0,
          signals: [],
          trajectory: { state: 'running', startDate: '2026-10-01', week: { number: 9, of: 9 } },
          next: null,
        },
      ],
    ]);
    expect(listed.map(({ id }) => id)).toEqual([
      w.invited.id,
      rows.kees.id,
      rows.lot.id,
      w.self.account.id,
      rows.wim.id,
    ]);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("counts nothing logged with the practice's inactivity days: once the owner sets them above the days counted, the signal is off", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await rowsRecord(w);
    const routes = await setUp(clock);

    const atSeven = await listIn(await routes.call('GET', '/api/clients', w.member.cookie));
    const changed = await routes.call('PUT', '/api/practice-settings', w.owner.cookie, {
      inactivityDays: 8,
    });
    const atEight = await listIn(await routes.call('GET', '/api/clients', w.member.cookie));

    expect(changed.status).toBe(204);
    expect([atSeven, atEight].map((listed) => signalsOf(listed, 'Kees Stil'))).toEqual([
      [{ kind: 'nothingLogged', days: 7 }],
      [],
    ]);
  });

  it("counts to today in the practice's time zone: at 00:30 on 14 December in Amsterdam, still the 13th in UTC, nothing logged is on", async () => {
    const clock = testClock(new Date('2026-12-13T23:30:00.000Z'));
    const w = await practice(clock);
    await rowsRecord(w);
    const routes = await setUp(clock);

    const listed = await listIn(await routes.call('GET', '/api/clients', w.member.cookie));

    expect(signalsOf(listed, 'Kees Stil')).toEqual([{ kind: 'nothingLogged', days: 7 }]);
  });

  it('shows a second member no open item for the client once one member has marked the client handled, the pain with it', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const colleague = await signInAs(w.first, 'practitioner', {
      clock,
      memberOf: w.self.account,
      account: { name: 'Cor Collega' },
    });
    const { robinsTraining } = await rowsRecord(w);
    const routes = await setUp(clock);
    const robinOf = async (cookie: string) =>
      (await listIn(await routes.call('GET', '/api/clients', cookie))).find(
        ({ id }) => id === w.self.account.id,
      )?.overview;

    const beforeTheMark = await robinOf(w.member.cookie);
    const marked = await routes.call(
      'POST',
      `/api/clients/${w.self.account.id}/handled`,
      colleague.cookie,
      { upTo: robinsTraining.loggedAt.toISOString() },
    );
    const afterTheMark = await robinOf(w.member.cookie);

    expect(marked.status).toBe(204);
    expect([beforeTheMark, afterTheMark].map((row) => [row?.openItems, row?.signals])).toEqual([
      [1, [{ kind: 'morePain' }]],
      [0, []],
    ]);
  });

  it('writes neither the note nor the pain value of an open training to the application log', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { robinsTraining } = await rowsRecord(w);
    const routes = await setUp(clock);

    const listed = await listIn(await routes.call('GET', '/api/clients', w.member.cookie));

    // The record has the note and the pain the log must not show.
    expect(await ownerRow('trainings', robinsTraining.id)).toMatchObject({ note: robinsNote });
    expect(signalsOf(listed, 'Robin Cliënt')).toEqual([{ kind: 'morePain' }]);
    expect(routes.capture.entries.map((entry) => entry.route)).toEqual(['/api/clients']);
    const logText = JSON.stringify(routes.capture.entries);
    for (const kept of [robinsNote, 'more', 'pain', 'note']) {
      expect(logText).not.toContain(kept);
    }
  });
});

describe('POST /api/clients', () => {
  it.each([
    ['a practitioner on no team', 'outsider', 'en', 'The link works once, for 7 days.'],
    ['the owner', 'owner', 'nl', 'De link werkt één keer, 7 dagen lang.'],
  ] as const)(
    'for %s, makes an invited client with a link of 7 days and the creator as the one member, sends the invitation in the language after the commit, naming the lifetime of its link, and answers 201 with the id and emailSent',
    async (_who, creatorOf, language, lifetime) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const creator = w[creatorOf];
      const routes = await setUp(clock);
      const beforeSecond = await stateOf(w.second);

      const response = await routes.call('POST', '/api/clients', creator.cookie, {
        ...newClient,
        language,
      });

      expect(response.status).toBe(201);
      const text = await response.text();
      const body = JSON.parse(text);
      expect(Object.keys(body).sort()).toEqual(['emailSent', 'id']);
      const { id, emailSent } = clientCreateResponseSchema.parse(body);
      expect(emailSent).toBe(true);
      expect(await ownerRow('accounts', id)).toMatchObject({
        organisation_id: w.first.id,
        role: 'client',
        role_label: null,
        name: 'Noor Nieuw',
        email: 'noor@example.test',
        language,
        state: 'invited',
        is_owner: false,
        password_hash: null,
      });
      const invitations = await rowsOfAccount('invitations', w.first, id);
      expect(invitations).toEqual([
        expect.objectContaining({ expires_at: inAWeek, used_at: null, ended_at: null }),
      ]);
      expect(await rowsOfAccount('team_memberships', w.first, id)).toEqual([
        expect.objectContaining({
          organisation_id: w.first.id,
          practitioner_account_id: creator.account.id,
          added_by: creator.account.id,
          started_at: moment,
          ended_at: null,
        }),
      ]);
      expect(routes.sent).toEqual([
        expect.objectContaining({
          to: 'noor@example.test',
          toName: 'Noor Nieuw',
          template: 'invitation',
          language,
          committed: true,
        }),
      ]);
      const [email, ...more] = await readOutbox(routes.outbox);
      expect(more).toEqual([]);
      const token = tokenOf(email?.link);
      expect(tokenHash(token)).toEqual(invitations[0]?.token_hash);
      expect(email?.text).toContain(email?.link);
      expect(email?.text).toContain(lifetime);
      expect(text).not.toContain(token);
      expect(text).not.toContain('noor@example.test');
      expect(await stateOf(w.second)).toEqual(beforeSecond);

      const listed = await routes.call('GET', '/api/clients', creator.cookie);
      expect(clientListResponseSchema.parse(await listed.json()).clients).toContainEqual({
        id,
        name: 'Noor Nieuw',
        state: 'invited',
        overview: nothingOn,
      });
    },
  );

  it('answers emailSent false when the email fails, with the client, the link and the membership stored', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock, 'failing');

    const response = await routes.call('POST', '/api/clients', w.member.cookie, newClient);

    expect(response.status).toBe(201);
    const { id, emailSent } = clientCreateResponseSchema.parse(await response.json());
    expect(emailSent).toBe(false);
    expect(await ownerRow('accounts', id)).toMatchObject({ state: 'invited' });
    const invitations = await rowsOfAccount('invitations', w.first, id);
    expect(invitations).toHaveLength(1);
    expect(await rowsOfAccount('team_memberships', w.first, id)).toHaveLength(1);
    expect(routes.sent).toEqual([expect.objectContaining({ committed: true })]);
    expect(tokenHash(tokenOf(routes.sent[0]?.link))).toEqual(invitations[0]?.token_hash);
  });

  it('leaves no account, link or membership when the transaction fails after the account was stored, and sends nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock, 'working', failingLastDatabase());
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', '/api/clients', w.member.cookie, newClient);

    await expectRefused(response, 500, 'unexpected');
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it("answers email_unavailable alike for an address that has an account in the caller's organisation and one in another, changing nothing in either", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeAccount(w.first, { role: 'practitioner', email: 'hier@example.test' });
    await makeAccount(w.second, { role: 'client', email: 'elders@example.test' });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const answers = [];
    for (const email of ['hier@example.test', 'elders@example.test']) {
      const response = await routes.call('POST', '/api/clients', w.member.cookie, {
        ...newClient,
        email,
      });
      answers.push({ status: response.status, body: await response.json() });
    }

    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]?.status).toBe(409);
    expect(answers[0]?.body).toEqual({
      error: { code: 'email_unavailable', message: expect.any(String) },
    });
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it.each([
    ['empty', ''],
    ['without a letter or digit', '---'],
    ['holding a control character', 'Noor\u0007Nieuw'],
    ['of 101 characters', 'n'.repeat(101)],
  ])(
    'answers invalid_input for a name %s, which the invitation service refuses, storing nothing and sending nothing',
    async (_what, name) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', '/api/clients', w.member.cookie, {
        ...newClient,
        name,
      });

      await expectRefused(response, 400, 'invalid_input');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each([
    ['an address the service refuses', { ...newClient, email: 'noor at example' }],
    ['a language that is neither', { ...newClient, language: 'de' }],
    ['a role label, which a client has not', { ...newClient, roleLabel: 'physio' }],
    ['no address', { name: 'Noor Nieuw', language: 'en' }],
    ['a body that is not JSON', 'not json'],
  ])('answers invalid_input for %s, storing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', '/api/clients', w.member.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it("creates in the caller's own organisation alone, for a practitioner of another one", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const beforeFirst = await stateOf(w.first);

    const response = await routes.call('POST', '/api/clients', w.elsewhere.cookie, newClient);

    expect(response.status).toBe(201);
    const { id } = clientCreateResponseSchema.parse(await response.json());
    expect(await ownerRow('accounts', id)).toMatchObject({ organisation_id: w.second.id });
    expect(await rowsOfAccount('team_memberships', w.second, id)).toEqual([
      expect.objectContaining({ practitioner_account_id: w.elsewhere.account.id }),
    ]);
    expect(await stateOf(w.first)).toEqual(beforeFirst);
  });

  it('writes no name, address or token to the application log', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await routes.call('POST', '/api/clients', w.member.cookie, newClient);
    await routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {
      correctedEmail: 'juist@example.test',
    });

    const logged = JSON.stringify(routes.capture.entries);
    expect(routes.capture.entries).not.toEqual([]);
    const tokens = routes.sent.map((email) => tokenOf(email.link));
    expect(tokens).toHaveLength(2);
    for (const value of [
      'Noor Nieuw',
      'noor@example.test',
      'Ina Uitgenodigd',
      'juist@example.test',
      ...tokens,
    ]) {
      expect(logged).not.toContain(value);
    }
  });
});

describe('GET /api/clients/:clientId', () => {
  it("answers a member of the team and the client themself alike: the client's name and state and the open team, each member with only id, name, role label and whether active — an ended member left out, no membership's id — and changes no row", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const deactivated = await makeAccount(w.first, {
      role: 'practitioner',
      name: 'Dirk Gedeactiveerd',
      state: 'deactivated',
      roleLabel: 'technique_analyst',
    });
    await makeMembership(w.self.account, deactivated);
    const ended = await makeAccount(w.first, { role: 'practitioner', name: 'Cas Gestopt' });
    await makeMembership(w.self.account, ended, { endedAt });
    const routes = await setUp(clock);
    const memberships = await ownerRows('team_memberships', w.first);
    const before = await bothOf(w.first, w.second);

    const answers = [];
    for (const cookie of [w.member.cookie, w.self.cookie]) {
      const response = await routes.call('GET', summaryOf(w.self.account.id), cookie);
      expect(response.status).toBe(200);
      answers.push(await response.text());
    }

    expect(answers[0]).toEqual(answers[1]);
    const body = JSON.parse(answers[0] ?? '');
    expect(clientSummaryResponseSchema.parse(body)).toEqual({
      name: 'Robin Cliënt',
      state: 'active',
      team: [
        { id: w.member.account.id, name: 'Bo Lid', roleLabel: 'strength_trainer', active: true },
        {
          id: deactivated.id,
          name: 'Dirk Gedeactiveerd',
          roleLabel: 'technique_analyst',
          active: false,
        },
      ],
    });
    expect(Object.keys(body).sort()).toEqual(['name', 'state', 'team']);
    for (const entry of body.team) {
      expect(Object.keys(entry).sort()).toEqual(['active', 'id', 'name', 'roleLabel']);
    }
    expect(memberships).toHaveLength(4);
    for (const value of [...memberships.map((row) => String(row.id)), ended.id]) {
      expect(answers[0]).not.toContain(value);
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("answers a member about an invited client of their team, with the client's state", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('GET', summaryOf(w.invited.id), w.member.cookie);

    expect(clientSummaryResponseSchema.parse(await response.json())).toMatchObject({
      name: 'Ina Uitgenodigd',
      state: 'invited',
    });
  });

  it.each(kindARefused)(
    'answers %s with %s %s about Robin, naming nothing of Robin and changing nothing',
    async (_who, status, code, cookieOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('GET', summaryOf(w.self.account.id), cookieOf(w));

      const text = await response.clone().text();
      expect(text).not.toContain('Robin');
      expect(text).not.toContain('Bo Lid');
      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
      await expectServed(routes, 'GET', summaryOf(w.self.account.id), w.member.cookie);
    },
  );

  it('answers not_found to a practitioner whose membership has ended, and not_signed_in to a member who is deactivated', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const gone = await signInAs(w.first, 'practitioner', { clock });
    await makeMembership(w.self.account, gone.account, { endedAt });
    const deactivated = await signInAs(w.first, 'practitioner', {
      clock,
      memberOf: w.self.account,
      account: { state: 'deactivated' },
    });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('GET', summaryOf(w.self.account.id), gone.cookie),
      404,
      'not_found',
    );
    await expectRefused(
      await routes.call('GET', summaryOf(w.self.account.id), deactivated.cookie),
      401,
      'not_signed_in',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
    await expectServed(routes, 'GET', summaryOf(w.self.account.id), w.member.cookie);
  });

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["the client's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
  ])('answers not_found for %s, to a member and to the client', async (_what, idOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    for (const cookie of [w.member.cookie, w.self.cookie]) {
      await expectRefused(await routes.call('GET', summaryOf(idOf(w)), cookie), 404, 'not_found');
      await expectServed(routes, 'GET', summaryOf(w.self.account.id), cookie);
    }
  });
});

describe('POST /api/clients/:clientId/invitation', () => {
  it('ends the earlier links, an expired one too, makes a new one of 7 days, sends it to the stored address after the commit, naming the lifetime of its link, and answers emailSent alone', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const expired = await makeInvitation(w.invited, { expiresAt: earlier });
    const routes = await setUp(clock);
    const beforeSecond = await stateOf(w.second);

    const response = await routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {});

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(clientInvitationResendResponseSchema.parse(JSON.parse(text))).toEqual({
      emailSent: true,
    });
    const invitations = await rowsOfAccount('invitations', w.first, w.invited.id);
    expect(invitations.filter((row) => row.ended_at === null)).toEqual([
      expect.objectContaining({ expires_at: inAWeek, used_at: null }),
    ]);
    expect(await ownerRow('invitations', w.invitation.id)).toMatchObject({ ended_at: moment });
    expect(await ownerRow('invitations', expired.id)).toMatchObject({ ended_at: moment });
    const open = invitations.find((row) => row.ended_at === null);
    expect(routes.sent).toEqual([
      expect.objectContaining({
        to: w.invited.email,
        toName: 'Ina Uitgenodigd',
        template: 'invitation',
        language: 'en',
        committed: true,
      }),
    ]);
    const [email] = await readOutbox(routes.outbox);
    const token = tokenOf(email?.link);
    expect(tokenHash(token)).toEqual(open?.token_hash);
    expect(email?.text).toContain('The link works once, for 7 days.');
    expect(text).not.toContain(token);
    expect(text).not.toContain(w.invited.email);
    expect(await stateOf(w.second)).toEqual(beforeSecond);
  });

  it('corrects the address, sends the new link to the corrected one, and ends the earlier link', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {
      correctedEmail: 'juist@example.test',
    });

    expect(response.status).toBe(200);
    expect(clientInvitationResendResponseSchema.parse(await response.json())).toEqual({
      emailSent: true,
    });
    expect(await ownerRow('accounts', w.invited.id)).toMatchObject({
      email: 'juist@example.test',
      state: 'invited',
    });
    expect(await ownerRow('invitations', w.invitation.id)).toMatchObject({ ended_at: moment });
    expect(routes.sent).toEqual([
      expect.objectContaining({ to: 'juist@example.test', committed: true }),
    ]);
  });

  it('answers emailSent false when the email fails, with the new link stored and the earlier one ended', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock, 'failing');

    const response = await routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {});

    expect(response.status).toBe(200);
    expect(clientInvitationResendResponseSchema.parse(await response.json())).toEqual({
      emailSent: false,
    });
    const open = (await rowsOfAccount('invitations', w.first, w.invited.id)).filter(
      (row) => row.ended_at === null,
    );
    expect(open).toHaveLength(1);
    expect(tokenHash(tokenOf(routes.sent[0]?.link))).toEqual(open[0]?.token_hash);
    expect(routes.sent).toEqual([expect.objectContaining({ committed: true })]);
  });

  it.each(['active', 'withdrawn', 'deactivated'] as const)(
    'answers conflict for a client of the team who is %s, changing nothing and sending nothing',
    async (state) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await workerOwnerPool().query('update accounts set state = $1 where id = $2', [
        state,
        w.invited.id,
      ]);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {});

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it("answers email_unavailable alike for a correction to an address that has an account in the caller's organisation and one in another, changing nothing in either", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeAccount(w.first, { role: 'client', email: 'hier@example.test' });
    await makeAccount(w.second, { role: 'practitioner', email: 'elders@example.test' });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const answers = [];
    for (const correctedEmail of ['hier@example.test', 'elders@example.test']) {
      const response = await routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {
        correctedEmail,
      });
      answers.push({ status: response.status, body: await response.json() });
    }

    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]?.status).toBe(409);
    expect(answers[0]?.body).toEqual({
      error: { code: 'email_unavailable', message: expect.any(String) },
    });
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it.each([
    ['a corrected address the service refuses', { correctedEmail: 'juist at example' }],
    ['a body that is not JSON', 'not json'],
    ['a field beyond the corrected address', { isOwner: true }],
    ['a corrected address that is null', { correctedEmail: null }],
  ])(
    'answers invalid_input for %s from a member, changing nothing and sending nothing',
    async (_what, body) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', invitationOf(w.invited.id), w.member.cookie, body);

      await expectRefused(response, 400, 'invalid_input');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each(kindBRefused)(
    "answers %s with %s %s about Ina's invitation, changing nothing and sending nothing",
    async (_who, status, code, cookieOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', invitationOf(w.invited.id), cookieOf(w), {});

      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(routes.sent).toEqual([]);
      await expectServed(routes, 'POST', invitationOf(w.invited.id), w.member.cookie);
    },
  );

  it('answers not_allowed to the client about their own record, and not_found to them for a text that is no id, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', invitationOf(w.self.account.id), w.self.cookie, {}),
      403,
      'not_allowed',
    );
    await expectRefused(
      await routes.call('POST', invitationOf('abc'), w.self.cookie, {}),
      404,
      'not_found',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it('answers the access check before the body: not_found to a practitioner not on the team and not_allowed to the client, each sending a body that is not JSON', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', invitationOf(w.invited.id), w.outsider.cookie, 'not json'),
      404,
      'not_found',
    );
    await expectRefused(
      await routes.call('POST', invitationOf(w.self.account.id), w.self.cookie, 'not json'),
      403,
      'not_allowed',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers not_found to a practitioner whose membership has ended, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const gone = await signInAs(w.first, 'practitioner', { clock });
    await makeMembership(w.invited, gone.account, { endedAt });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', invitationOf(w.invited.id), gone.cookie, {});

    await expectRefused(response, 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);
    await expectServed(routes, 'POST', invitationOf(w.invited.id), w.member.cookie);
  });

  it.each([
    [
      'whose membership is ended',
      (w: World) =>
        [
          'update team_memberships set ended_at = $1, ended_by = $2 where client_account_id = $3 and practitioner_account_id = $2',
          [moment, w.member.account.id, w.invited.id],
        ] as const,
    ],
    [
      'whose account is deactivated',
      (w: World) =>
        ["update accounts set state = 'deactivated' where id = $1", [w.member.account.id]] as const,
    ],
  ])(
    "answers not_found to a member %s while their resend waits for the client's row, the link, the address and the outbox left as they were",
    async (_what, changeOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const invitations = await rowsOfAccount('invitations', w.first, w.invited.id);
      const account = await ownerRow('accounts', w.invited.id);
      const beforeSecond = await stateOf(w.second);
      const [statement, values] = changeOf(w);

      const [response] = await whileAccountRowIsHeld(
        w.invited.id,
        [
          async () =>
            routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {
              correctedEmail: 'juist@example.test',
            }),
        ],
        (holder) => holder.query(statement, [...values]),
      );

      await expectRefused(response, 404, 'not_found');
      expect(await rowsOfAccount('invitations', w.first, w.invited.id)).toEqual(invitations);
      expect(await ownerRow('accounts', w.invited.id)).toEqual(account);
      expect(await stateOf(w.second)).toEqual(beforeSecond);
      expect(routes.sent).toEqual([]);
    },
  );

  it("serves a member whose resend waited for the client's row and found their membership as it was", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const [response] = await whileAccountRowIsHeld(w.invited.id, [
      async () => routes.call('POST', invitationOf(w.invited.id), w.member.cookie, {}),
    ]);

    expect(response.status).toBe(200);
    expect(clientInvitationResendResponseSchema.parse(await response.json())).toEqual({
      emailSent: true,
    });
    expect(await ownerRow('invitations', w.invitation.id)).toMatchObject({ ended_at: moment });
  });

  it('serves the owner who is on the team the summary and a new invitation, and answers not_signed_in to a member who is deactivated', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeMembership(w.invited, w.owner.account);
    const deactivated = await signInAs(w.first, 'practitioner', {
      clock,
      memberOf: w.invited,
      account: { state: 'deactivated' },
    });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', invitationOf(w.invited.id), deactivated.cookie, {}),
      401,
      'not_signed_in',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);

    const summary = await routes.call('GET', summaryOf(w.invited.id), w.owner.cookie);
    expect(summary.status).toBe(200);
    expect(clientSummaryResponseSchema.parse(await summary.json())).toMatchObject({
      name: 'Ina Uitgenodigd',
      state: 'invited',
    });
    const resent = await routes.call('POST', invitationOf(w.invited.id), w.owner.cookie, {});
    expect(resent.status).toBe(200);
    expect(clientInvitationResendResponseSchema.parse(await resent.json())).toEqual({
      emailSent: true,
    });
  });

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["the client's id in upper case", (w: World) => w.invited.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
  ])('answers not_found to a member for %s, changing nothing', async (_what, idOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', invitationOf(idOf(w)), w.member.cookie, {});

    await expectRefused(response, 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(routes.sent).toEqual([]);
    await expectServed(routes, 'POST', invitationOf(w.invited.id), w.member.cookie);
  });
});

describe('GET /api/active-practitioners', () => {
  it('gives a practitioner every active practitioner of the organisation, the owner among them, by name, each with only id, name and role label — no client, no one in another state, nobody of another organisation — and changes no row', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const others = [];
    for (const state of ['invited', 'withdrawn', 'deactivated'] as const) {
      others.push(await makeAccount(w.first, { role: 'practitioner', state, name: 'Anne Anders' }));
    }
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', '/api/active-practitioners', w.member.cookie);

    expect(response.status).toBe(200);
    const text = await response.text();
    const body = JSON.parse(text);
    expect(activePractitionerListResponseSchema.parse(body)).toEqual({
      practitioners: [
        { id: w.member.account.id, name: 'Bo Lid', roleLabel: 'strength_trainer' },
        { id: w.owner.account.id, name: 'Olga Eigenaar', roleLabel: 'technique_analyst' },
        { id: w.outsider.account.id, name: 'Olle Buiten', roleLabel: 'physio' },
      ],
    });
    for (const row of body.practitioners) {
      expect(Object.keys(row).sort()).toEqual(['id', 'name', 'roleLabel']);
    }
    for (const value of [
      ...others.map(({ id }) => id),
      w.self.account.id,
      w.elsewhere.account.id,
      w.member.account.email,
    ]) {
      expect(text).not.toContain(value);
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("gives a practitioner of another organisation their own organisation's practitioners alone", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('GET', '/api/active-practitioners', w.elsewhere.cookie);

    expect(activePractitionerListResponseSchema.parse(await response.json())).toEqual({
      practitioners: [{ id: w.elsewhere.account.id, name: 'Els Elders', roleLabel: 'physio' }],
    });
  });
});

const teamMembersOf = (clientId: string): string => `/api/clients/${clientId}/team-members`;
const teamMemberOf = (clientId: string, practitionerId: string): string =>
  `/api/clients/${clientId}/team-members/${practitionerId}`;
const minute = 60_000;

/** Robin's team gains a second active member, Cor, signed in. */
const colleagueIn = (w: World, clock: TestClock) =>
  signInAs(w.first, 'practitioner', {
    clock,
    memberOf: w.self.account,
    account: { name: 'Cor Collega' },
  });

/** That the response is the empty 204 of a team change: no body, so no membership's id. */
async function expectChanged(response: Response): Promise<void> {
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
}

/** The one of `answers` with `status`. */
function answerWith(answers: readonly Response[], status: number): Response {
  const found = answers.find((answer) => answer.status === status);
  if (found === undefined) {
    throw new Error(`No answer has the status ${status}.`);
  }
  return found;
}

/** The rows of Robin's team in the first organisation, as the owner role sees them. */
const robinsTeam = async (w: World) =>
  rowsOfAccount('team_memberships', w.first, w.self.account.id);

/** The open memberships of Robin's team, as practitioner ids, sorted. */
async function openMembersOfRobin(w: World): Promise<string[]> {
  return (await robinsTeam(w))
    .filter((row) => row.ended_at === null)
    .map((row) => String(row.practitioner_account_id))
    .sort();
}

describe('the team-member routes, for the callers of kind B', () => {
  /** Each route, with what a member sends it. */
  const requestOf = (method: 'POST' | 'DELETE', w: World) =>
    method === 'POST'
      ? ([teamMembersOf(w.self.account.id), { practitionerId: w.outsider.account.id }] as const)
      : ([teamMemberOf(w.self.account.id, w.member.account.id), undefined] as const);

  it.each(
    kindBRefused.flatMap(([who, status, code, cookieOf]) =>
      (['POST', 'DELETE'] as const).map((method) => ({ method, who, status, code, cookieOf })),
    ),
  )(
    'answers $method for $who with $status $code, changing nothing',
    async ({ method, status, code, cookieOf }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const colleague = await colleagueIn(w, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const [path, body] = requestOf(method, w);

      const response = await routes.call(method, path, cookieOf(w), body);

      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: a member is served by it.
      await expectChanged(await routes.call(method, path, colleague.cookie, body));
    },
  );

  it.each([
    ['POST', (w: World) => teamMembersOf(w.self.account.id)],
    ['DELETE', (w: World) => teamMemberOf(w.self.account.id, w.member.account.id)],
  ] as const)(
    'answers %s not_allowed to the client about their own team, and not_found to them for a text that is no id, changing nothing',
    async (method, pathOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      const body = { practitionerId: w.outsider.account.id };

      await expectRefused(
        await routes.call(method, pathOf(w), w.self.cookie, body),
        403,
        'not_allowed',
      );
      await expectRefused(
        await routes.call(
          method,
          method === 'POST' ? teamMembersOf('abc') : teamMemberOf('abc', w.member.account.id),
          w.self.cookie,
          body,
        ),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["the client's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
  ])(
    'answers not_found to a member for %s in the path, adding and removing, changing nothing',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await colleagueIn(w, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('POST', teamMembersOf(idOf(w)), w.member.cookie, {
          practitionerId: w.outsider.account.id,
        }),
        404,
        'not_found',
      );
      await expectRefused(
        await routes.call('DELETE', teamMemberOf(idOf(w), w.member.account.id), w.member.cookie),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The routes are there: the member is served by them on Robin.
      await expectChanged(
        await routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
          practitionerId: w.outsider.account.id,
        }),
      );
      await expectChanged(
        await routes.call(
          'DELETE',
          teamMemberOf(w.self.account.id, w.outsider.account.id),
          w.member.cookie,
        ),
      );
    },
  );

  it('writes no name to the application log, adding or removing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await expectChanged(
      await routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
        practitionerId: w.outsider.account.id,
      }),
    );
    await expectChanged(
      await routes.call(
        'DELETE',
        teamMemberOf(w.self.account.id, w.outsider.account.id),
        w.member.cookie,
      ),
    );

    const logged = JSON.stringify(routes.capture.entries);
    expect(routes.capture.entries).not.toEqual([]);
    for (const name of ['Robin Cliënt', 'Bo Lid', 'Olle Buiten']) {
      expect(logged).not.toContain(name);
    }
  });
});

describe('POST /api/clients/:clientId/team-members', () => {
  it('adds an active practitioner of the organisation to the team, started now and added by the member, answers 204 with no body, and changes nothing else; the practitioner then reaches the client', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const team = await robinsTeam(w);
    const beforeSecond = await stateOf(w.second);
    const { team_memberships: _memberships, ...rest } = await stateOf(w.first);

    await expectChanged(
      await routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
        practitionerId: w.outsider.account.id,
      }),
    );

    const after = await robinsTeam(w);
    expect(after.filter((row) => !team.some(({ id }) => id === row.id))).toEqual([
      expect.objectContaining({
        organisation_id: w.first.id,
        practitioner_account_id: w.outsider.account.id,
        started_at: moment,
        added_by: w.member.account.id,
        ended_at: null,
        ended_by: null,
      }),
    ]);
    expect(after.filter((row) => team.some(({ id }) => id === row.id))).toEqual(team);
    const { team_memberships: _changed, ...restAfter } = await stateOf(w.first);
    expect(restAfter).toEqual(rest);
    expect(await stateOf(w.second)).toEqual(beforeSecond);
    await expectServed(routes, 'GET', summaryOf(w.self.account.id), w.outsider.cookie);
  });

  it('adds again a practitioner whose membership has ended, keeping the ended row as it was', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const ended = await makeMembership(w.self.account, w.outsider.account, { endedAt });
    const routes = await setUp(clock);
    const endedRow = await ownerRow('team_memberships', ended.id);

    await expectChanged(
      await routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
        practitionerId: w.outsider.account.id,
      }),
    );

    expect(await ownerRow('team_memberships', ended.id)).toEqual(endedRow);
    expect(
      (await robinsTeam(w)).filter((row) => row.practitioner_account_id === w.outsider.account.id),
    ).toEqual(
      expect.arrayContaining([
        endedRow,
        expect.objectContaining({ ended_at: null, started_at: moment }),
      ]),
    );
    expect(await openMembersOfRobin(w)).toEqual(
      [w.member.account.id, w.outsider.account.id].sort(),
    );
  });

  it.each([
    ["another client's id", (w: World) => w.anotherClient.account.id],
    ["the client's own id", (w: World) => w.self.account.id],
    ['an unknown id', () => randomUUID()],
    ["a practitioner of another organisation's id", (w: World) => w.elsewhere.account.id],
    ['abc, a text that is not an id', () => 'abc'],
    ["a practitioner's id in upper case", (w: World) => w.outsider.account.id.toUpperCase()],
  ])(
    'answers not_found for %s as the practitioner to add, changing nothing',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        'POST',
        teamMembersOf(w.self.account.id),
        w.member.cookie,
        {
          practitionerId: idOf(w),
        },
      );

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      await expectChanged(
        await routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
          practitionerId: w.outsider.account.id,
        }),
      );
    },
  );

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'answers conflict for a practitioner who is %s, changing nothing',
    async (state) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const practitioner = await makeAccount(w.first, { role: 'practitioner', state });
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        'POST',
        teamMembersOf(w.self.account.id),
        w.member.cookie,
        {
          practitionerId: practitioner.id,
        },
      );

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['the member themself', (w: World) => w.member.account.id, async () => {}],
    [
      'another active member',
      (w: World) => w.outsider.account.id,
      (w: World) => makeMembership(w.self.account, w.outsider.account),
    ],
    [
      'a deactivated member, whose membership is open',
      (w: World) => w.outsider.account.id,
      async (w: World) => {
        await makeMembership(w.self.account, w.outsider.account);
        await workerOwnerPool().query("update accounts set state = 'deactivated' where id = $1", [
          w.outsider.account.id,
        ]);
      },
    ],
  ] as const)(
    'answers conflict for %s, already a member, changing nothing',
    async (_what, idOf, arrange) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await arrange(w);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        'POST',
        teamMembersOf(w.self.account.id),
        w.member.cookie,
        {
          practitionerId: idOf(w),
        },
      );

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['a body that is not JSON', 'not json'],
    ['a field beyond the practitioner', { practitionerId: randomUUID(), isOwner: true }],
    ['no practitioner', {}],
    ['a practitioner that is not a text', { practitionerId: 42 }],
  ])('answers invalid_input for %s from a member, changing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call(
      'POST',
      teamMembersOf(w.self.account.id),
      w.member.cookie,
      body,
    );

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers the access check before the body: not_found to a practitioner not on the team and not_allowed to the client, each sending a body that is not JSON', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', teamMembersOf(w.self.account.id), w.outsider.cookie, 'not json'),
      404,
      'not_found',
    );
    await expectRefused(
      await routes.call('POST', teamMembersOf(w.self.account.id), w.self.cookie, 'not json'),
      403,
      'not_allowed',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers conflict, from the unique index on open memberships, when the same open membership commits while the addition waits for it, writing nothing of its own', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    // Moving the owner's open membership of Robin's team to Olle makes the same open membership
    // as the addition's without locking Robin's account row, as an insert's reference check would:
    // the addition gets past the client's lock and the team read, and meets it in the index.
    const moved = await makeMembership(w.self.account, w.owner.account);
    const team = await robinsTeam(w);

    const response = await whileAChangeIsUncommitted(
      [
        'update team_memberships set practitioner_account_id = $1 where id = $2',
        [w.outsider.account.id, moved.id],
      ],
      async () =>
        routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
          practitionerId: w.outsider.account.id,
        }),
    );

    await expectRefused(response, 409, 'conflict');
    expect(await robinsTeam(w)).toEqual(
      team.map((row) =>
        row.id === moved.id ? { ...row, practitioner_account_id: w.outsider.account.id } : row,
      ),
    );
  });

  it('answers a general error and never conflict when the database refuses the addition for another reason — a wait for the index that it gives up — writing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    // A transaction of this app gives up a wait for a lock after 200 ms.
    const routes = await setUp(clock, 'working', impatientDatabase());
    const moved = await makeMembership(w.self.account, w.owner.account);
    const before = await bothOf(w.first, w.second);

    // The same uncommitted change as above, never committed: the addition gets past the client's
    // lock and the team read, waits in the index, and the database ends that wait itself — a
    // refusal that is not the index's.
    const holder = await workerOwnerPool().connect();
    let response: Response;
    try {
      await holder.query('begin');
      await holder.query('update team_memberships set practitioner_account_id = $1 where id = $2', [
        w.outsider.account.id,
        moved.id,
      ]);
      response = await routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
        practitionerId: w.outsider.account.id,
      });
    } finally {
      await holder.query('rollback');
      holder.release();
    }

    await expectRefused(response, 500, 'unexpected');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('DELETE /api/clients/:clientId/team-members/:practitionerId', () => {
  it("ends another member's membership, keeping its row with ended_at and ended_by set, answers 204 with no body, and changes nothing else; the removed practitioner is then not_found on the client", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const colleague = await colleagueIn(w, clock);
    const routes = await setUp(clock);
    const team = await robinsTeam(w);
    const beforeSecond = await stateOf(w.second);

    await expectChanged(
      await routes.call(
        'DELETE',
        teamMemberOf(w.self.account.id, colleague.account.id),
        w.member.cookie,
      ),
    );

    expect(await robinsTeam(w)).toEqual(
      team.map((row) =>
        row.practitioner_account_id === colleague.account.id
          ? { ...row, ended_at: moment, ended_by: w.member.account.id }
          : row,
      ),
    );
    expect(await stateOf(w.second)).toEqual(beforeSecond);
    await expectRefused(
      await routes.call('GET', summaryOf(w.self.account.id), colleague.cookie),
      404,
      'not_found',
    );
    await expectServed(routes, 'GET', summaryOf(w.self.account.id), w.member.cookie);
  });

  it('lets a member remove themself while another member is active; they are then not_found on the client', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const colleague = await colleagueIn(w, clock);
    const routes = await setUp(clock);

    await expectChanged(
      await routes.call(
        'DELETE',
        teamMemberOf(w.self.account.id, w.member.account.id),
        w.member.cookie,
      ),
    );

    expect(await openMembersOfRobin(w)).toEqual([colleague.account.id]);
    await expectRefused(
      await routes.call('GET', summaryOf(w.self.account.id), w.member.cookie),
      404,
      'not_found',
    );
    await expectServed(routes, 'GET', summaryOf(w.self.account.id), colleague.cookie);
  });

  it('removes a deactivated member, the remover staying the active one', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const deactivated = await makeAccount(w.first, { role: 'practitioner', state: 'deactivated' });
    await makeMembership(w.self.account, deactivated);
    const routes = await setUp(clock);

    await expectChanged(
      await routes.call('DELETE', teamMemberOf(w.self.account.id, deactivated.id), w.member.cookie),
    );

    expect(await openMembersOfRobin(w)).toEqual([w.member.account.id]);
  });

  it.each([
    ['the only member', async () => {}],
    [
      "while the team's only other member is deactivated",
      async (w: World) => {
        const deactivated = await makeAccount(w.first, {
          role: 'practitioner',
          state: 'deactivated',
        });
        await makeMembership(w.self.account, deactivated);
      },
    ],
  ])(
    'answers conflict to a member removing themself as %s, the last active member, changing nothing',
    async (_what, arrange) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await arrange(w);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        'DELETE',
        teamMemberOf(w.self.account.id, w.member.account.id),
        w.member.cookie,
      );

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['a practitioner who is not a member', (w: World) => w.outsider.account.id],
    ['a practitioner whose membership has ended', (w: World) => w.owner.account.id],
    ["a client's id", (w: World) => w.anotherClient.account.id],
    ["the client's own id", (w: World) => w.self.account.id],
    ['an unknown id', () => randomUUID()],
    ["a practitioner of another organisation's id", (w: World) => w.elsewhere.account.id],
    ['abc, a text that is not an id', () => 'abc'],
    ["a member's id in upper case", (w: World) => w.member.account.id.toUpperCase()],
  ])(
    'answers not_found for %s as the practitioner to remove, changing nothing',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const colleague = await colleagueIn(w, clock);
      await makeMembership(w.self.account, w.owner.account, { endedAt });
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        'DELETE',
        teamMemberOf(w.self.account.id, idOf(w)),
        w.member.cookie,
      );

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      await expectChanged(
        await routes.call(
          'DELETE',
          teamMemberOf(w.self.account.id, colleague.account.id),
          w.member.cookie,
        ),
      );
    },
  );
});

describe("a member's team change and the client's row lock", () => {
  // A member's change, with Cor as the colleague: adding Olle, or removing Cor.
  const changes = [
    [
      'adding',
      (w: World, _colleague: SignedIn) =>
        [
          'POST',
          teamMembersOf(w.self.account.id),
          { practitionerId: w.outsider.account.id },
        ] as const,
    ],
    [
      'removing',
      (w: World, colleague: SignedIn) =>
        ['DELETE', teamMemberOf(w.self.account.id, colleague.account.id), undefined] as const,
    ],
  ] as const;

  const secondLooks = [
    [
      'whose membership is ended',
      (w: World) =>
        [
          'update team_memberships set ended_at = $1, ended_by = $2 where client_account_id = $3 and practitioner_account_id = $2',
          [moment, w.member.account.id, w.self.account.id],
        ] as const,
    ],
    [
      'whose account is deactivated',
      (w: World) =>
        ["update accounts set state = 'deactivated' where id = $1", [w.member.account.id]] as const,
    ],
  ] as const;

  it.each(
    changes.flatMap(([change, requestOf]) =>
      secondLooks.map(([what, changeOf]) => ({ change, requestOf, what, changeOf })),
    ),
  )(
    "answers not_found to a member $what while their $change waits for the client's row, writing nothing",
    async ({ requestOf, changeOf }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const colleague = await colleagueIn(w, clock);
      const routes = await setUp(clock);
      const [method, path, body] = requestOf(w, colleague);
      const [statement, values] = changeOf(w);
      const others = (await robinsTeam(w)).filter(
        (row) => row.practitioner_account_id !== w.member.account.id,
      );
      const beforeSecond = await stateOf(w.second);

      let changed = false;

      const [{ response, waited }] = await whileAccountRowIsHeld(
        w.self.account.id,
        [
          async () => {
            const answer = await routes.call(method, path, w.member.cookie, body);
            return { response: answer, waited: changed };
          },
        ],
        async (holder) => {
          await holder.query(statement, [...values]);
          changed = true;
        },
      );

      // The request waited for the client's row while the change was made.
      expect(waited).toBe(true);
      await expectRefused(response, 404, 'not_found');
      expect(
        (await robinsTeam(w)).filter((row) => row.practitioner_account_id !== w.member.account.id),
      ).toEqual(others);
      expect(await stateOf(w.second)).toEqual(beforeSecond);
    },
  );

  it.each(changes)(
    "stamps %s with the clock's time once the client's row is held, not when the request came in",
    async (change, requestOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const colleague = await colleagueIn(w, clock);
      const routes = await setUp(clock);
      const [method, path, body] = requestOf(w, colleague);

      const [response] = await whileAccountRowIsHeld(
        w.self.account.id,
        [async () => routes.call(method, path, w.member.cookie, body)],
        async () => clock.advance(minute),
      );

      await expectChanged(response);
      const later = new Date(moment.getTime() + minute);
      const changed = (await robinsTeam(w)).filter(
        (row) =>
          row.practitioner_account_id ===
          (change === 'adding' ? w.outsider.account.id : colleague.account.id),
      );
      expect(changed).toEqual([
        expect.objectContaining(change === 'adding' ? { started_at: later } : { ended_at: later }),
      ]);
    },
  );

  it('runs two members removing each other at the same moment one after the other: one is removed, the other request is not_found with nothing written by it, and one active member remains', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const colleague = await colleagueIn(w, clock);
    const routes = await setUp(clock);
    const team = await robinsTeam(w);

    const answers = await whileAccountRowIsHeld(w.self.account.id, [
      async () =>
        routes.call(
          'DELETE',
          teamMemberOf(w.self.account.id, colleague.account.id),
          w.member.cookie,
        ),
      async () =>
        routes.call(
          'DELETE',
          teamMemberOf(w.self.account.id, w.member.account.id),
          colleague.cookie,
        ),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([204, 404]);
    const winner = answers[0]?.status === 204 ? w.member : colleague;
    const loser = winner === w.member ? colleague : w.member;
    await expectRefused(answerWith(answers, 404), 404, 'not_found');
    expect(await robinsTeam(w)).toEqual(
      team.map((row) =>
        row.practitioner_account_id === loser.account.id
          ? { ...row, ended_at: moment, ended_by: winner.account.id }
          : row,
      ),
    );
    expect(await openMembersOfRobin(w)).toEqual([winner.account.id]);
  });

  it('runs the two members of a team each removing themself at the same moment one after the other: one is removed, the other is conflict with nothing written by it, and one active member remains', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const colleague = await colleagueIn(w, clock);
    const routes = await setUp(clock);
    const team = await robinsTeam(w);

    const answers = await whileAccountRowIsHeld(w.self.account.id, [
      async () =>
        routes.call(
          'DELETE',
          teamMemberOf(w.self.account.id, w.member.account.id),
          w.member.cookie,
        ),
      async () =>
        routes.call(
          'DELETE',
          teamMemberOf(w.self.account.id, colleague.account.id),
          colleague.cookie,
        ),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);
    const removed = answers[0]?.status === 204 ? w.member : colleague;
    const remaining = removed === w.member ? colleague : w.member;
    await expectRefused(answerWith(answers, 409), 409, 'conflict');
    expect(await robinsTeam(w)).toEqual(
      team.map((row) =>
        row.practitioner_account_id === removed.account.id
          ? { ...row, ended_at: moment, ended_by: removed.account.id }
          : row,
      ),
    );
    expect(await openMembersOfRobin(w)).toEqual([remaining.account.id]);
  });

  it('runs two requests adding the same practitioner at once one after the other: one adds, the other is conflict, and one open membership is made', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const colleague = await colleagueIn(w, clock);
    const routes = await setUp(clock);

    const answers = await whileAccountRowIsHeld(w.self.account.id, [
      async () =>
        routes.call('POST', teamMembersOf(w.self.account.id), w.member.cookie, {
          practitionerId: w.outsider.account.id,
        }),
      async () =>
        routes.call('POST', teamMembersOf(w.self.account.id), colleague.cookie, {
          practitionerId: w.outsider.account.id,
        }),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([204, 409]);
    await expectRefused(answerWith(answers, 409), 409, 'conflict');
    expect(
      (await robinsTeam(w)).filter((row) => row.practitioner_account_id === w.outsider.account.id),
    ).toEqual([expect.objectContaining({ ended_at: null, started_at: moment })]);
  });
});
