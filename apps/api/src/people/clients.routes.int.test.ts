import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  activePractitionerListResponseSchema,
  clientCreateResponseSchema,
  clientInvitationResendResponseSchema,
  clientListResponseSchema,
  clientSummaryResponseSchema,
} from '@herstelcoach/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  failingLastDatabase,
  ownerRow,
  ownerRows,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { fromOwnApp, testDependencies } from '../../test-support/dependencies.ts';
import {
  makeAccount,
  makeInvitation,
  makeMembership,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { readOutbox } from '../../test-support/outbox.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { tokenHash } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import { createAttemptStore } from '../db/attempts.ts';
import type { Database } from '../db/database.ts';
import { createIdentity } from '../db/identity.ts';
import type { HandlerSettings } from '../http/routes.ts';
import { type EmailRequest, fileMailer, type Mailer } from '../mail/mailer.ts';

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

const moment = new Date('2026-12-14T09:00:00.000Z');
const day = 24 * 60 * 60_000;
const earlier = new Date(moment.getTime() - day);
const inAWeek = new Date(moment.getTime() + 7 * day);
// After the fixed start of the factory's memberships.
const endedAt = new Date('2026-06-01T09:00:00.000Z');
const newClient = { name: 'Noor Nieuw', email: 'noor@example.test', language: 'en' } as const;
const invitationLink = /^http:\/\/localhost:5173\/invitation#([A-Za-z0-9_-]{43})$/;

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** The token an invitation link carries; empty for anything that is not one. */
const tokenOf = (link: string | undefined): string => invitationLink.exec(link ?? '')?.[1] ?? '';

/** Whether the invitation whose token `link` carries is stored and committed: the owner role sees it. */
async function isCommitted(link: string): Promise<boolean> {
  const { rows } = await workerOwnerPool().query(
    'select id from invitations where token_hash = $1',
    [tokenHash(tokenOf(link))],
  );
  return rows.length === 1;
}

/** An email the app asked to send, and whether its invitation had been committed at that moment. */
type Sent = EmailRequest & { readonly committed: boolean };

/**
 * The app on this worker's database — or on `db` — with the real identity lookups and attempt
 * store, and a mailer that records each request and whether its invitation was committed when the
 * request was made. The `Mailer` contract (`apps/api/src/mail/mailer.ts`): `send` answers whether
 * the email was handed on and never throws. `working` hands it to the file mailer, whose outbox
 * holds the email as built; `failing` answers false and hands it to nothing — no source,
 * implementation-derived from that contract.
 */
async function setUp(
  clock: TestClock,
  mail: 'working' | 'failing' = 'working',
  db: Database = workerDatabase(),
) {
  const capture = captureLog();
  const outbox = await mkdtemp(join(tmpdir(), 'clients-routes-test-'));
  directories.push(outbox);
  const file = fileMailer(outbox, capture.log);
  const sent: Sent[] = [];
  const mailer: Mailer = {
    async send(request) {
      sent.push({ ...request, committed: await isCommitted(request.link) });
      return mail === 'working' ? file.send(request) : false;
    },
  };
  const deps = testDependencies({
    config,
    db,
    log: capture.log,
    clock,
    identity: createIdentity(workerAppPool()),
    attempts: createAttemptStore(workerAppPool()),
    mailer,
  });
  const { app } = buildApp(deps);
  return {
    capture,
    outbox,
    sent,
    call: (method: 'GET' | 'POST', path: string, cookie?: string, body: unknown = {}) =>
      app.request(path, {
        method,
        headers: {
          ...(method === 'GET' ? {} : fromOwnApp),
          ...(cookie === undefined ? {} : { Cookie: cookie }),
        },
        ...(method === 'GET'
          ? {}
          : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      }),
  };
}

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

/** Every row of an organisation that a route of this file could change, as the owner role sees them. */
async function stateOf(organisation: { readonly id: string }) {
  return {
    accounts: await ownerRows('accounts', organisation),
    invitations: await ownerRows('invitations', organisation),
    password_resets: await ownerRows('password_resets', organisation),
    recovery_codes: await ownerRows('recovery_codes', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
    team_memberships: await ownerRows('team_memberships', organisation),
    audit_log: await ownerRows('audit_log', organisation),
  };
}

/** Both organisations' rows, for a comparison before and after. */
async function bothOf(first: Organisation, second: Organisation) {
  return { first: await stateOf(first), second: await stateOf(second) };
}

async function expectRefused(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status);
  expect(await errorCodeOf(response)).toBe(code);
}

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
  it('gives a practitioner exactly the clients on whose team they are an active member, by name, each with only id, name and state, and changes no row', async () => {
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
        { id: w.invited.id, name: 'Ina Uitgenodigd', state: 'invited' },
        { id: w.self.account.id, name: 'Robin Cliënt', state: 'active' },
      ],
    });
    for (const row of body.clients) {
      expect(Object.keys(row).sort()).toEqual(['id', 'name', 'state']);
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
      clients: [{ id: ownersClient.id, name: 'Pim Eigen', state: 'active' }],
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
      clients: [{ id: w.elsewhereClient.id, name: 'Eva Elders', state: 'active' }],
    });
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
