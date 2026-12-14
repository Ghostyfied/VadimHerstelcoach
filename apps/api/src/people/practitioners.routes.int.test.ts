import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  meResponseSchema,
  practitionerInvitationResendResponseSchema,
  practitionerInviteResponseSchema,
  practitionerListResponseSchema,
  signInResponseSchema,
} from '@herstelcoach/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  ownerRow,
  ownerRows,
  whileAccountRowIsHeld,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { fromOwnApp, testDependencies } from '../../test-support/dependencies.ts';
import {
  type Account,
  type AccountOptions,
  makeAccount,
  makeInvitation,
  makePasswordReset,
  makeRecoveryCode,
  makeSecondStepLink,
  makeSession,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  LOCAL_SECOND_STEP_KEY,
  LOCAL_SECOND_STEP_KEY_ID,
} from '../../test-support/local-settings.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { readOutbox } from '../../test-support/outbox.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { tokenHash } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { createIdentity } from '../db/identity.ts';
import type { HandlerSettings } from '../http/routes.ts';
import { type EmailRequest, fileMailer, type Mailer } from '../mail/mailer.ts';

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  // The key the factories encrypt a second-step secret with.
  secondStepKey: {
    id: LOCAL_SECOND_STEP_KEY_ID,
    key: Buffer.from(LOCAL_SECOND_STEP_KEY, 'base64'),
  },
  addressHashKey: Buffer.alloc(32, 2),
};

const moment = new Date('2026-12-14T09:00:00.000Z');
const minute = 60_000;
const day = 24 * 60 * minute;
const earlier = new Date(moment.getTime() - 60 * minute);
const inAWeek = new Date(moment.getTime() + 7 * day);
const stale = new Date(moment.getTime() - 15 * minute - 1);
const password = 'paars-konijn-zingt-41';
const confirmedSecondStep = {
  // 20 bytes: the library that makes the codes refuses a secret of fewer than 16.
  secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  confirmedAt: new Date('2026-12-01T09:00:00.000Z'),
};
const newPractitioner = {
  name: 'Noor Nieuw',
  email: 'noor@example.test',
  roleLabel: 'strength_trainer',
  language: 'en',
} as const;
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
 * The app on this worker's database, with the real identity lookups and attempt store, a real
 * queue, and a mailer that records each request and whether its invitation was committed when the
 * request was made. The `Mailer` contract (`apps/api/src/mail/mailer.ts`): `send` answers whether
 * the email was handed on and never throws. `working` hands it to the file mailer, whose outbox
 * holds the email as built; `failing` answers false and hands it to nothing — no source,
 * implementation-derived from that contract.
 */
async function setUp(clock: TestClock, mail: 'working' | 'failing' = 'working') {
  const capture = captureLog();
  const outbox = await mkdtemp(join(tmpdir(), 'practitioners-routes-test-'));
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
    db: workerDatabase(),
    log: capture.log,
    clock,
    identity: createIdentity(workerAppPool()),
    attempts: createAttemptStore(workerAppPool()),
    mailer,
  });
  const { app } = buildApp(deps);
  return {
    capture,
    deps,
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
 * Two organisations, each with its owner signed in, the last code entered just now: the first is
 * the one the test works in, the second one whose rows nothing here may reach.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const owner = await signInAs(first, 'owner', {
    clock,
    secondStepAt: moment,
    account: { name: 'Olga Eigenaar' },
  });
  const otherOwner = await signInAs(second, 'owner', { clock, secondStepAt: moment });
  return { first, second, owner, otherOwner };
}

type State = 'invited' | 'active' | 'deactivated' | 'withdrawn';
const states: readonly State[] = ['invited', 'active', 'deactivated', 'withdrawn'];

/**
 * An account of `organisation` in `state`, a practitioner unless told otherwise, with what that
 * state holds: an open invitation when invited, an ended one when withdrawn, a session when active.
 */
async function accountIn(
  organisation: { readonly id: string },
  state: State,
  fields: AccountOptions = {},
): Promise<Account> {
  const account = await makeAccount(organisation, { role: 'practitioner', state, ...fields });
  if (state === 'invited') {
    await makeInvitation(account, { expiresAt: inAWeek });
  }
  if (state === 'withdrawn') {
    await makeInvitation(account, { expiresAt: inAWeek, endedAt: earlier });
  }
  if (state === 'active') {
    await makeSession(account, { expiresAt: inAWeek });
  }
  return account;
}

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

/** Each `/practitioners/:id/…` route: the action on one practitioner, and the state it acts from. */
const actions = [
  { action: 'invitation', from: 'invited' },
  { action: 'withdraw', from: 'invited' },
  { action: 'deactivate', from: 'active' },
  { action: 'reactivate', from: 'deactivated' },
  { action: 'second-step/reset', from: 'active' },
] as const;

const pathOf = (action: string, id: string): string => `/api/practitioners/${id}/${action}`;

const notOwners = [
  ['a practitioner without the owner mark, their last code fresh', 403, 'not_allowed'],
  ['a client', 403, 'not_allowed'],
  ['nobody signed in', 401, 'not_signed_in'],
] as const;

/** The cookie of each caller of `notOwners`, signed in to `organisation`. */
async function cookieOf(
  who: (typeof notOwners)[number][0],
  organisation: Organisation,
  clock: TestClock,
): Promise<string | undefined> {
  if (who === 'nobody signed in') {
    return undefined;
  }
  const person = who === 'a client' ? 'client' : 'practitioner';
  return (await signInAs(organisation, person, { clock, secondStepAt: moment })).cookie;
}

describe('the practitioners routes, for every caller of kind D who is not the owner', () => {
  it.each(
    actions.flatMap((entry) =>
      notOwners.map(([who, status, code]) => ({ ...entry, who, status, code })),
    ),
  )(
    'answers POST /api/practitioners/:id/$action $code for $who, changing nothing',
    async ({ action, from, who, status, code }) => {
      const clock = testClock(moment);
      const { first, second } = await practice(clock);
      const cookie = await cookieOf(who, first, clock);
      const target = await accountIn(first, from);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('POST', pathOf(action, target.id), cookie);

      await expectRefused(response, status, code);
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each(notOwners)(
    'answers POST /api/practitioners for %s with %s %s, storing no account',
    async (who, status, code) => {
      const clock = testClock(moment);
      const { first, second } = await practice(clock);
      const cookie = await cookieOf(who, first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('POST', '/api/practitioners', cookie, newPractitioner);

      await expectRefused(response, status, code);
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each(notOwners)(
    'answers GET /api/practitioners for %s with %s %s, naming no practitioner and changing nothing',
    async (who, status, code) => {
      const clock = testClock(moment);
      const { first, second, owner } = await practice(clock);
      const cookie = await cookieOf(who, first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('GET', '/api/practitioners', cookie);

      expect(await response.clone().text()).not.toContain(owner.account.email);
      await expectRefused(response, status, code);
      expect(await bothOf(first, second)).toEqual(before);
    },
  );
});

describe('the practitioners routes, for the owner of another organisation', () => {
  it.each(actions)(
    'answers POST /api/practitioners/:id/$action not_found for a practitioner of this organisation, changing nothing in either',
    async ({ action, from }) => {
      const clock = testClock(moment);
      const { first, second, otherOwner } = await practice(clock);
      const target = await accountIn(first, from);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('POST', pathOf(action, target.id), otherOwner.cookie);

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it("lists only the practitioners of the caller's own organisation", async () => {
    const clock = testClock(moment);
    const { first, otherOwner } = await practice(clock);
    await accountIn(first, 'invited');
    const routes = await setUp(clock);
    const before = await stateOf(first);

    const response = await routes.call('GET', '/api/practitioners', otherOwner.cookie);

    expect(response.status).toBe(200);
    const { practitioners } = practitionerListResponseSchema.parse(await response.json());
    expect(practitioners.map(({ id }) => id)).toEqual([otherOwner.account.id]);
    expect(await stateOf(first)).toEqual(before);
  });

  it("invites into the caller's own organisation alone, changing nothing in this one", async () => {
    const clock = testClock(moment);
    const { first, second, otherOwner } = await practice(clock);
    const routes = await setUp(clock);
    const before = await stateOf(first);

    const response = await routes.call(
      'POST',
      '/api/practitioners',
      otherOwner.cookie,
      newPractitioner,
    );

    expect(response.status).toBe(201);
    const { id } = practitionerInviteResponseSchema.parse(await response.json());
    expect((await ownerRows('accounts', second)).map((row) => row.id)).toContain(id);
    expect(await stateOf(first)).toEqual(before);
  });
});

describe('the practitioners routes, for the owner whose last code is not fresh', () => {
  const notFresh = [
    ['never entered', null],
    ['15 minutes and one millisecond old', stale],
  ] as const;

  it.each(actions.flatMap((entry) => notFresh.map(([when, at]) => ({ ...entry, when, at }))))(
    'answers POST /api/practitioners/:id/$action second_step_required when the code is $when, changing nothing',
    async ({ action, from, at }) => {
      const clock = testClock(moment);
      const [first, second] = await twoOrganisations();
      const owner = await signInAs(first, 'owner', { clock, secondStepAt: at });
      const target = await accountIn(first, from);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('POST', pathOf(action, target.id), owner.cookie);

      await expectRefused(response, 403, 'second_step_required');
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each(notFresh)(
    'answers POST /api/practitioners second_step_required when the code is %s, storing no account',
    async (_when, at) => {
      const clock = testClock(moment);
      const [first, second] = await twoOrganisations();
      const owner = await signInAs(first, 'owner', { clock, secondStepAt: at });
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call(
        'POST',
        '/api/practitioners',
        owner.cookie,
        newPractitioner,
      );

      await expectRefused(response, 403, 'second_step_required');
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each(notFresh)(
    'answers GET /api/practitioners when the code is %s, and changes no row',
    async (_when, at) => {
      const clock = testClock(moment);
      const [first, second] = await twoOrganisations();
      const owner = await signInAs(first, 'owner', { clock, secondStepAt: at });
      const invited = await accountIn(first, 'invited');
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('GET', '/api/practitioners', owner.cookie);

      expect(response.status).toBe(200);
      const { practitioners } = practitionerListResponseSchema.parse(await response.json());
      expect(practitioners.map(({ id }) => id).sort()).toEqual(
        [owner.account.id, invited.id].sort(),
      );
      expect(await bothOf(first, second)).toEqual(before);
    },
  );
});

describe("the /practitioners/:id routes, on an id that is not one of the organisation's practitioners", () => {
  const targets: readonly (readonly [
    string,
    (world: Awaited<ReturnType<typeof practice>>, from: State) => Promise<string>,
  ])[] = [
    [
      "a client's id",
      async ({ first }, from) => (await accountIn(first, from, { role: 'client' })).id,
    ],
    ['an unknown id', async () => randomUUID()],
    [
      "another organisation's practitioner",
      async ({ second }, from) => (await accountIn(second, from)).id,
    ],
    ['abc, a text that is not an id', async () => 'abc'],
    ["the owner's own id in upper case", async ({ owner }) => owner.account.id.toUpperCase()],
    [
      "a practitioner's id in upper case",
      async ({ first }, from) => (await accountIn(first, from)).id.toUpperCase(),
    ],
  ];

  it.each(actions.flatMap((entry) => targets.map(([what, idOf]) => ({ ...entry, what, idOf }))))(
    'answers POST /api/practitioners/:id/$action not_found for $what, changing nothing',
    async ({ action, from, idOf }) => {
      const clock = testClock(moment);
      const world = await practice(clock);
      const id = await idOf(world, from);
      const routes = await setUp(clock);
      const before = await bothOf(world.first, world.second);

      const response = await routes.call('POST', pathOf(action, id), world.owner.cookie);

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(world.first, world.second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );
});

describe('the /practitioners/:id routes, on an action the target does not allow', () => {
  it.each(actions)(
    "answers POST /api/practitioners/:id/$action conflict for the owner's own id, changing nothing",
    async ({ action }) => {
      const clock = testClock(moment);
      const { first, second, owner } = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('POST', pathOf(action, owner.account.id), owner.cookie);

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each(
    actions.flatMap((entry) =>
      states.filter((state) => state !== entry.from).map((state) => ({ ...entry, state })),
    ),
  )(
    'answers POST /api/practitioners/:id/$action conflict for a practitioner who is $state, changing nothing',
    async ({ action, state }) => {
      const clock = testClock(moment);
      const { first, second, owner } = await practice(clock);
      const target = await accountIn(first, state);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('POST', pathOf(action, target.id), owner.cookie);

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );
});

describe('GET /api/practitioners, for the owner', () => {
  it("answers every practitioner of the organisation in every state, the owner among them, by name, each with its id, name, role label, address, state and owner mark alone — no client, no other organisation's practitioner — and changes no row", async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const invited = await accountIn(first, 'invited', { name: 'Bram Uitgenodigd' });
    const active = await accountIn(first, 'active', {
      name: 'Anna Actief',
      roleLabel: 'technique_analyst',
      password,
    });
    const withdrawn = await accountIn(first, 'withdrawn', { name: 'Wim Ingetrokken' });
    const deactivated = await accountIn(first, 'deactivated', {
      name: 'Dirk Gedeactiveerd',
      roleLabel: 'strength_trainer',
    });
    const client = await accountIn(first, 'active', { role: 'client', name: 'Cas Cliënt' });
    const elsewhere = await accountIn(second, 'active', { name: 'Elders Actief' });
    const routes = await setUp(clock);
    const before = await bothOf(first, second);

    const response = await routes.call('GET', '/api/practitioners', owner.cookie);

    expect(response.status).toBe(200);
    const text = await response.text();
    const body = JSON.parse(text);
    expect(practitionerListResponseSchema.parse(body)).toEqual({
      practitioners: [active, invited, deactivated, owner.account, withdrawn].map((account) => ({
        id: account.id,
        name: account.name,
        roleLabel: account.roleLabel,
        email: account.email,
        state: account.state,
        isOwner: account.isOwner,
      })),
    });
    for (const row of body.practitioners) {
      expect(Object.keys(row).sort()).toEqual([
        'email',
        'id',
        'isOwner',
        'name',
        'roleLabel',
        'state',
      ]);
    }
    for (const value of [client.id, elsewhere.id, owner.session.token]) {
      expect(text).not.toContain(value);
    }
    expect(await bothOf(first, second)).toEqual(before);
  });
});

describe('POST /api/practitioners, for the owner', () => {
  it.each([
    ['en', 'The link works once, for 7 days.'],
    ['nl', 'De link werkt één keer, 7 dagen lang.'],
  ] as const)(
    'makes an invited practitioner with a link of 7 days, sends the invitation in %s after the transaction has committed, naming the lifetime of its link, and answers 201 with the id and emailSent',
    async (language, lifetime) => {
      const clock = testClock(moment);
      const { first, second, owner } = await practice(clock);
      const routes = await setUp(clock);
      const beforeSecond = await stateOf(second);

      const response = await routes.call('POST', '/api/practitioners', owner.cookie, {
        ...newPractitioner,
        language,
      });

      expect(response.status).toBe(201);
      const text = await response.text();
      const body = JSON.parse(text);
      expect(Object.keys(body).sort()).toEqual(['emailSent', 'id']);
      const { id, emailSent } = practitionerInviteResponseSchema.parse(body);
      expect(emailSent).toBe(true);
      expect(await ownerRow('accounts', id)).toMatchObject({
        organisation_id: first.id,
        role: 'practitioner',
        role_label: 'strength_trainer',
        name: 'Noor Nieuw',
        email: 'noor@example.test',
        language,
        state: 'invited',
        is_owner: false,
        password_hash: null,
      });
      const invitations = (await ownerRows('invitations', first)).filter(
        (row) => row.account_id === id,
      );
      expect(invitations).toEqual([
        expect.objectContaining({ expires_at: inAWeek, used_at: null, ended_at: null }),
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
      expect(await stateOf(second)).toEqual(beforeSecond);
    },
  );

  it('answers emailSent false when the email fails, with the account and its invitation stored', async () => {
    const clock = testClock(moment);
    const { first, owner } = await practice(clock);
    const routes = await setUp(clock, 'failing');

    const response = await routes.call('POST', '/api/practitioners', owner.cookie, newPractitioner);

    expect(response.status).toBe(201);
    const { id, emailSent } = practitionerInviteResponseSchema.parse(await response.json());
    expect(emailSent).toBe(false);
    expect(await ownerRow('accounts', id)).toMatchObject({ state: 'invited' });
    const invitations = (await ownerRows('invitations', first)).filter(
      (row) => row.account_id === id,
    );
    expect(invitations).toHaveLength(1);
    expect(routes.sent).toEqual([expect.objectContaining({ committed: true })]);
    expect(tokenHash(tokenOf(routes.sent[0]?.link))).toEqual(invitations[0]?.token_hash);
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['without a letter or digit', '---'],
    ['holding a control character', 'Noor\u0007Nieuw'],
    ['turning the direction of text', 'Noor‮Nieuw'],
    ['of 101 characters', 'n'.repeat(101)],
  ])(
    'answers invalid_input for a name %s, which the invitation service refuses, storing nothing and sending nothing',
    async (_what, name) => {
      const clock = testClock(moment);
      const { first, second, owner } = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(first, second);

      const response = await routes.call('POST', '/api/practitioners', owner.cookie, {
        ...newPractitioner,
        name,
      });

      await expectRefused(response, 400, 'invalid_input');
      expect(await bothOf(first, second)).toEqual(before);
      expect(routes.sent).toEqual([]);
    },
  );

  it.each([
    ['an address the service refuses', { ...newPractitioner, email: 'noor at example' }],
    ['a role label that is none of the three', { ...newPractitioner, roleLabel: 'masseur' }],
    ['no role label', { name: 'Noor Nieuw', email: 'noor@example.test', language: 'en' }],
    ['a language that is neither', { ...newPractitioner, language: 'de' }],
    ['a field beyond the four', { ...newPractitioner, isOwner: true }],
    ['a body that is not JSON', 'not json'],
  ])('answers invalid_input for %s, storing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(first, second);

    const response = await routes.call('POST', '/api/practitioners', owner.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(first, second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it("answers email_unavailable alike for an address that has an account in the owner's organisation and one in another, changing nothing in either", async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    await accountIn(first, 'active', { role: 'client', email: 'hier@example.test' });
    await accountIn(second, 'active', { email: 'elders@example.test' });
    const routes = await setUp(clock);
    const before = await bothOf(first, second);

    const answers = [];
    for (const email of ['hier@example.test', 'elders@example.test']) {
      const response = await routes.call('POST', '/api/practitioners', owner.cookie, {
        ...newPractitioner,
        email,
      });
      answers.push({ status: response.status, body: await response.json() });
    }

    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]?.status).toBe(409);
    expect(answers[0]?.body).toEqual({
      error: { code: 'email_unavailable', message: expect.any(String) },
    });
    expect(await bothOf(first, second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it('reopens a withdrawn practitioner of the organisation invited again at the same address, with the new name, role label and language, and answers with its id', async () => {
    const clock = testClock(moment);
    const { first, owner } = await practice(clock);
    const withdrawn = await accountIn(first, 'withdrawn', {
      email: 'noor@example.test',
      name: 'Noor Oud',
      roleLabel: 'physio',
      language: 'nl',
    });
    const routes = await setUp(clock);

    const response = await routes.call('POST', '/api/practitioners', owner.cookie, newPractitioner);

    expect(response.status).toBe(201);
    expect(practitionerInviteResponseSchema.parse(await response.json())).toEqual({
      id: withdrawn.id,
      emailSent: true,
    });
    expect(await ownerRow('accounts', withdrawn.id)).toMatchObject({
      state: 'invited',
      name: 'Noor Nieuw',
      role_label: 'strength_trainer',
      language: 'en',
    });
    expect(routes.sent).toEqual([
      expect.objectContaining({ to: 'noor@example.test', language: 'en', committed: true }),
    ]);
  });
});

describe('POST /api/practitioners/:id/invitation, for the owner', () => {
  it('ends the earlier links, an expired one too, makes a new one of 7 days, sends it to the stored address after the transaction has committed, and answers emailSent', async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const target = await accountIn(first, 'invited', { name: 'Ina Uitgenodigd', language: 'nl' });
    const expired = await makeInvitation(target, { expiresAt: earlier });
    const routes = await setUp(clock);
    const beforeSecond = await stateOf(second);

    const response = await routes.call('POST', pathOf('invitation', target.id), owner.cookie, {});

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(practitionerInvitationResendResponseSchema.parse(JSON.parse(text))).toEqual({
      emailSent: true,
    });
    const invitations = (await ownerRows('invitations', first)).filter(
      (row) => row.account_id === target.id,
    );
    expect(invitations.filter((row) => row.ended_at === null)).toEqual([
      expect.objectContaining({ expires_at: inAWeek, used_at: null }),
    ]);
    expect(invitations.filter((row) => row.ended_at !== null)).toHaveLength(2);
    expect(await ownerRow('invitations', expired.id)).toMatchObject({ ended_at: moment });
    const open = invitations.find((row) => row.ended_at === null);
    expect(routes.sent).toEqual([
      expect.objectContaining({
        to: target.email,
        toName: 'Ina Uitgenodigd',
        template: 'invitation',
        language: 'nl',
        committed: true,
      }),
    ]);
    const [email] = await readOutbox(routes.outbox);
    const token = tokenOf(email?.link);
    expect(tokenHash(token)).toEqual(open?.token_hash);
    expect(email?.text).toContain('De link werkt één keer, 7 dagen lang.');
    expect(text).not.toContain(token);
    expect(text).not.toContain(target.email);
    expect(await stateOf(second)).toEqual(beforeSecond);
  });

  it('corrects the address, sends the new link to the corrected one, and ends the earlier link', async () => {
    const clock = testClock(moment);
    const { first, owner } = await practice(clock);
    const target = await accountIn(first, 'invited');
    const routes = await setUp(clock);

    const response = await routes.call('POST', pathOf('invitation', target.id), owner.cookie, {
      correctedEmail: 'juist@example.test',
    });

    expect(response.status).toBe(200);
    expect(practitionerInvitationResendResponseSchema.parse(await response.json())).toEqual({
      emailSent: true,
    });
    expect(await ownerRow('accounts', target.id)).toMatchObject({
      email: 'juist@example.test',
      state: 'invited',
    });
    const invitations = (await ownerRows('invitations', first)).filter(
      (row) => row.account_id === target.id,
    );
    expect(invitations.map((row) => row.ended_at).sort()).toEqual([moment, null].sort());
    expect(routes.sent).toEqual([
      expect.objectContaining({ to: 'juist@example.test', committed: true }),
    ]);
  });

  it('answers emailSent false when the email fails, with the new invitation stored and the earlier one ended', async () => {
    const clock = testClock(moment);
    const { first, owner } = await practice(clock);
    const target = await accountIn(first, 'invited');
    const routes = await setUp(clock, 'failing');

    const response = await routes.call('POST', pathOf('invitation', target.id), owner.cookie, {});

    expect(response.status).toBe(200);
    expect(practitionerInvitationResendResponseSchema.parse(await response.json())).toEqual({
      emailSent: false,
    });
    const open = (await ownerRows('invitations', first)).filter(
      (row) => row.account_id === target.id && row.ended_at === null,
    );
    expect(open).toHaveLength(1);
    expect(tokenHash(tokenOf(routes.sent[0]?.link))).toEqual(open[0]?.token_hash);
    expect(routes.sent).toEqual([expect.objectContaining({ committed: true })]);
  });

  it("answers email_unavailable alike for a correction to an address that has an account in the owner's organisation and one in another, changing nothing in either", async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const target = await accountIn(first, 'invited');
    await accountIn(first, 'active', { role: 'client', email: 'hier@example.test' });
    await accountIn(second, 'invited', { email: 'elders@example.test' });
    const routes = await setUp(clock);
    const before = await bothOf(first, second);

    const answers = [];
    for (const correctedEmail of ['hier@example.test', 'elders@example.test']) {
      const response = await routes.call('POST', pathOf('invitation', target.id), owner.cookie, {
        correctedEmail,
      });
      answers.push({ status: response.status, body: await response.json() });
    }

    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]?.status).toBe(409);
    expect(answers[0]?.body).toEqual({
      error: { code: 'email_unavailable', message: expect.any(String) },
    });
    expect(await bothOf(first, second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it('answers invalid_input for a corrected address the service refuses, changing nothing', async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const target = await accountIn(first, 'invited');
    const routes = await setUp(clock);
    const before = await bothOf(first, second);

    const response = await routes.call('POST', pathOf('invitation', target.id), owner.cookie, {
      correctedEmail: 'juist at example',
    });

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(first, second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });

  it.each([
    ['a body that is not JSON', 'not json'],
    ['a field beyond the corrected address', { isOwner: true }],
    [
      'a field beyond the corrected address, beside one',
      { correctedEmail: 'juist@example.test', isOwner: true },
    ],
    ['a corrected address that is not a text', { correctedEmail: 5 }],
    ['a corrected address that is null', { correctedEmail: null }],
  ])('answers invalid_input for %s, changing nothing and sending nothing', async (_what, body) => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const target = await accountIn(first, 'invited');
    const routes = await setUp(clock);
    const before = await bothOf(first, second);

    const response = await routes.call('POST', pathOf('invitation', target.id), owner.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(first, second)).toEqual(before);
    expect(routes.sent).toEqual([]);
  });
});

describe('POST /api/practitioners/:id/withdraw, for the owner', () => {
  it('makes the practitioner withdrawn and ends their open link at the clock’s time, after which the link is refused; answers 204', async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const target = await makeAccount(first, { role: 'practitioner', state: 'invited' });
    const link = await makeInvitation(target, { expiresAt: inAWeek });
    const routes = await setUp(clock);
    const beforeSecond = await stateOf(second);

    const response = await routes.call('POST', pathOf('withdraw', target.id), owner.cookie);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(await ownerRow('accounts', target.id)).toMatchObject({ state: 'withdrawn' });
    expect(await ownerRow('invitations', link.id)).toMatchObject({ ended_at: moment });
    await expectRefused(
      await routes.call('POST', '/api/links/invitation/inspect', undefined, { token: link.token }),
      400,
      'link_invalid',
    );
    expect(await stateOf(second)).toEqual(beforeSecond);
  });
});

describe('POST /api/practitioners/:id/deactivate, for the owner', () => {
  it('makes the practitioner deactivated and ends every session of theirs at once, so that their next request is not_signed_in; their team memberships stay open; answers 204', async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const client = await makeAccount(first, { role: 'client' });
    const target = await signInAs(first, 'practitioner', { clock, memberOf: client });
    const other = await makeSession(target.account, { expiresAt: inAWeek });
    const routes = await setUp(clock);
    expect((await routes.call('GET', '/api/me', target.cookie)).status).toBe(200);
    const memberships = await ownerRows('team_memberships', first);
    const beforeSecond = await stateOf(second);

    const response = await routes.call(
      'POST',
      pathOf('deactivate', target.account.id),
      owner.cookie,
    );

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(await ownerRow('accounts', target.account.id)).toMatchObject({ state: 'deactivated' });
    expect(await ownerRow('sessions', target.session.id)).toMatchObject({ ended_at: moment });
    expect(await ownerRow('sessions', other.id)).toMatchObject({ ended_at: moment });
    await expectRefused(await routes.call('GET', '/api/me', target.cookie), 401, 'not_signed_in');
    expect(await ownerRows('team_memberships', first)).toEqual(memberships);
    expect(memberships).toEqual([expect.objectContaining({ ended_at: null })]);
    expect(await stateOf(second)).toEqual(beforeSecond);
    const ownerMe = await routes.call('GET', '/api/me', owner.cookie);
    expect(meResponseSchema.parse(await ownerMe.json()).id).toBe(owner.account.id);
  });
});

describe('POST /api/practitioners/:id/reactivate, for the owner', () => {
  it('makes the practitioner active again and ends their open reset and setup links at the clock’s time; answers 204', async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const target = await accountIn(first, 'deactivated');
    const reset = await makePasswordReset(target, { createdAt: earlier, expiresAt: inAWeek });
    const setupLink = await makeSecondStepLink(target, { createdAt: earlier, expiresAt: inAWeek });
    const routes = await setUp(clock);
    const beforeSecond = await stateOf(second);

    const response = await routes.call('POST', pathOf('reactivate', target.id), owner.cookie);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(await ownerRow('accounts', target.id)).toMatchObject({ state: 'active' });
    expect(await ownerRow('password_resets', reset.id)).toMatchObject({ ended_at: moment });
    expect(await ownerRow('second_step_links', setupLink.id)).toMatchObject({ ended_at: moment });
    expect(await stateOf(second)).toEqual(beforeSecond);
  });
});

describe('POST /api/practitioners/:id/second-step/reset, for the owner', () => {
  it('clears the second step, removes the recovery codes and ends every session of the practitioner, whose next correct password then sends a setup link; answers 204', async () => {
    const clock = testClock(moment);
    const { first, second, owner } = await practice(clock);
    const target = await signInAs(first, 'practitioner', {
      clock,
      secondStepAt: earlier,
      account: { password, secondStep: confirmedSecondStep },
    });
    const other = await makeSession(target.account, { expiresAt: inAWeek });
    await makeRecoveryCode(target.account);
    const routes = await setUp(clock);
    const beforeSecond = await stateOf(second);

    const response = await routes.call(
      'POST',
      pathOf('second-step/reset', target.account.id),
      owner.cookie,
    );

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(await ownerRow('accounts', target.account.id)).toMatchObject({
      state: 'active',
      second_step_secret: null,
      second_step_confirmed_at: null,
    });
    expect(await ownerRow('sessions', target.session.id)).toMatchObject({ ended_at: moment });
    expect(await ownerRow('sessions', other.id)).toMatchObject({ ended_at: moment });
    expect(
      (await ownerRows('recovery_codes', first)).filter(
        (row) => row.account_id === target.account.id,
      ),
    ).toEqual([]);
    await expectRefused(await routes.call('GET', '/api/me', target.cookie), 401, 'not_signed_in');
    expect(await stateOf(second)).toEqual(beforeSecond);

    clock.advance(minute);
    const signIn = await routes.call('POST', '/api/auth/sign-in', undefined, {
      email: target.account.email,
      password,
    });
    await routes.deps.background.drain();

    expect(signIn.status).toBe(200);
    expect(signInResponseSchema.parse(await signIn.json())).toEqual({ next: 'setup-link-sent' });
    expect(
      (await ownerRows('second_step_links', first)).filter(
        (row) => row.account_id === target.account.id && row.ended_at === null,
      ),
    ).toHaveLength(1);
  });

  it("answers conflict, resetting nothing, when the practitioner is deactivated while the reset waits for their account's row", async () => {
    const clock = testClock(moment);
    const { first, owner } = await practice(clock);
    const target = await signInAs(first, 'practitioner', {
      clock,
      secondStepAt: earlier,
      account: { password, secondStep: confirmedSecondStep },
    });
    await makeRecoveryCode(target.account);
    const routes = await setUp(clock);

    const [response] = await whileAccountRowIsHeld(
      target.account.id,
      [
        async () =>
          routes.call('POST', pathOf('second-step/reset', target.account.id), owner.cookie),
      ],
      (holder) =>
        holder.query("update accounts set state = 'deactivated' where id = $1", [
          target.account.id,
        ]),
    );

    await expectRefused(response, 409, 'conflict');
    expect(await ownerRow('accounts', target.account.id)).toMatchObject({
      state: 'deactivated',
      second_step_confirmed_at: confirmedSecondStep.confirmedAt,
    });
    expect(await ownerRow('sessions', target.session.id)).toMatchObject({ ended_at: null });
    expect(
      (await ownerRows('recovery_codes', first)).filter(
        (row) => row.account_id === target.account.id,
      ),
    ).toHaveLength(1);
  });
});
