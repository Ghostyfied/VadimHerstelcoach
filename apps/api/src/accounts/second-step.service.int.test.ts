import {
  errorEnvelopeSchema,
  setupConfirmResponseSchema,
  setupStartResponseSchema,
} from '@herstelcoach/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  attemptsFor,
  closeImpatientAttemptStores,
  impatientAttemptStore,
} from '../../test-support/attempts.ts';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { codeFor } from '../../test-support/codes.ts';
import {
  failingLastDatabase,
  impatientDatabase,
  inHostContext,
  inOrganisation,
  organisationSource,
  ownerRows,
  untilALockIsAwaited,
  whileAccountRowIsHeld,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import {
  type Account,
  type AccountOptions,
  makeAccount,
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
import { cookieTokenOf, errorCodeOf } from '../../test-support/responses.ts';
import { pendingInTwoOrganisations, signInAs } from '../../test-support/sign-in.ts';
import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { createIdentity } from '../db/identity.ts';
import { LinkInvalidError, NotFoundError, NotSignedInError, SignInFailedError } from '../errors.ts';
import type { HandlerSettings, RouteDependencies } from '../http/routes.ts';
import { addressHash, recoveryCodeHash } from './hashing.ts';
import {
  confirmSetup,
  openSetupLink,
  resetSecondStep,
  sendSetupLink,
  startSetup,
} from './second-step.service.ts';
import { decryptSecret } from './second-step-secret.ts';
import { signIn } from './sign-in.service.ts';

const moment = new Date('2026-12-11T09:00:00.000Z');
const earlier = new Date('2026-12-11T08:30:00.000Z');
const anHour = 60 * 60_000;
const fiveMinutes = 5 * 60_000;
const inAnHour = new Date(moment.getTime() + anHour);
const confirmedSecondStep = {
  // 20 bytes: the library that makes the codes refuses a secret of fewer than 16.
  secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  confirmedAt: new Date('2026-12-01T09:00:00.000Z'),
};

const deps = () => ({ db: workerDatabase(), identity: createIdentity(workerAppPool()) });

afterEach(closeImpatientAttemptStores);

/** Every account, setup link and session of an organisation, every column, as the owner sees them. */
async function rowsOf(organisation: Organisation): Promise<Record<string, unknown[]>> {
  return {
    accounts: await ownerRows('accounts', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/** `sendSetupLink` for `account`, in its organisation's context. */
function send(organisation: Organisation, account: Account, clock: TestClock) {
  return inOrganisation(organisation, (ctx) =>
    sendSetupLink(ctx, { ...organisationSource(organisation), account: { id: account.id } }, clock),
  );
}

/** An active practitioner without a second step, in the first of two organisations. */
async function practitionerWithout(fields: AccountOptions = {}) {
  const [first, second] = await twoOrganisations();
  const account = await makeAccount(first, { role: 'practitioner', ...fields });
  // The second organisation's practitioner and open link, which nothing here may reach.
  const other = await makeAccount(second, { role: 'practitioner' });
  await makeSecondStepLink(other, { createdAt: moment, expiresAt: inAnHour });
  return { first, second, account };
}

describe('sendSetupLink', () => {
  it("makes a link that lasts one hour from the clock's time, stores only its hash, and returns its token", async () => {
    const { first, second, account } = await practitionerWithout();
    const before = await rowsOf(second);

    const sent = await send(first, account, testClock(moment));

    expect(sent).toEqual({ token: expect.any(String) });
    expect(isTokenText(sent?.token ?? '')).toBe(true);
    expect(await ownerRows('second_step_links', first)).toEqual([
      {
        id: expect.any(String),
        organisation_id: first.id,
        account_id: account.id,
        token_hash: tokenHash(sent?.token ?? ''),
        created_at: moment,
        expires_at: inAnHour,
        used_at: null,
        ended_at: null,
      },
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('makes none while the last link was made less than 5 minutes before, and at 5 minutes makes one that ends the earlier link', async () => {
    const { first, account } = await practitionerWithout();
    const clock = testClock(moment);
    const firstLink = await send(first, account, clock);
    const afterFirst = await rowsOf(first);

    clock.advance(fiveMinutes - 1);
    const tooSoon = await send(first, account, clock);
    expect(tooSoon).toBeNull();
    expect(await rowsOf(first)).toEqual(afterFirst);

    clock.advance(1);
    const second = await send(first, account, clock);
    expect(second).not.toBeNull();
    const links = await ownerRows('second_step_links', first);
    expect(links).toHaveLength(2);
    expect(links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          token_hash: tokenHash(firstLink?.token ?? ''),
          used_at: null,
          ended_at: new Date(moment.getTime() + fiveMinutes),
        }),
        expect.objectContaining({
          token_hash: tokenHash(second?.token ?? ''),
          created_at: new Date(moment.getTime() + fiveMinutes),
          used_at: null,
          ended_at: null,
        }),
      ]),
    );
  });

  it("makes one link for two sends at once: the second waits for the account's row and then finds the first", async () => {
    const { first, account } = await practitionerWithout();

    const sent = await Promise.all([
      send(first, account, testClock(moment)),
      send(first, account, testClock(moment)),
    ]);

    expect(sent.filter((link) => link !== null)).toHaveLength(1);
    expect(await ownerRows('second_step_links', first)).toHaveLength(1);
  });

  it.each([
    ['a client', { role: 'client' }],
    ['a practitioner with a confirmed second step', { secondStep: confirmedSecondStep }],
    ['a deactivated practitioner', { state: 'deactivated' }],
    ['an invited practitioner', { state: 'invited' }],
  ] as const)('refuses %s with sign_in_failed and makes no link', async (_who, fields) => {
    const { first, account } = await practitionerWithout(fields);
    const before = await rowsOf(first);

    await expect(send(first, account, testClock(moment))).rejects.toBeInstanceOf(SignInFailedError);
    expect(await rowsOf(first)).toEqual(before);
  });
});

/** A practitioner without a second step and an open setup link, valid until `expiresAt`. */
async function withLink(
  fields: AccountOptions = {},
  link: Partial<Parameters<typeof makeSecondStepLink>[1]> = {},
) {
  const made = await practitionerWithout(fields);
  const setupLink = await makeSecondStepLink(made.account, {
    createdAt: earlier,
    expiresAt: inAnHour,
    ...link,
  });
  return { ...made, link: setupLink };
}

describe('openSetupLink', () => {
  it("uses the link, ends the account's other open links, and gives a setup session of 30 minutes, leaving the other organisation as it was", async () => {
    const { first, second, account, link } = await withLink();
    const other = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    const used = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: earlier,
    });
    const before = await rowsOf(second);

    const session = await openSetupLink(deps(), link.token, testClock(moment));

    expect(session).toEqual({
      id: expect.any(String),
      token: expect.any(String),
      expiresAt: new Date('2026-12-11T09:30:00.000Z'),
    });
    const links = Object.fromEntries(
      (await ownerRows('second_step_links', first)).map((row) => [
        row.id,
        { used: row.used_at, ended: row.ended_at },
      ]),
    );
    expect(links).toEqual({
      [link.id]: { used: moment, ended: null },
      [other.id]: { used: null, ended: moment },
      [used.id]: { used: earlier, ended: null },
    });
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        id: session.id,
        account_id: account.id,
        kind: 'setup',
        token_hash: tokenHash(session.token),
        ended_at: null,
      }),
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('opens a link one millisecond before its hour is over', async () => {
    const { link } = await withLink({}, { expiresAt: inAnHour });

    const session = await openSetupLink(
      deps(),
      link.token,
      testClock(new Date(inAnHour.getTime() - 1)),
    );

    expect(isTokenText(session.token)).toBe(true);
  });

  it('answers link_invalid for a link at its hour, and changes nothing', async () => {
    const { first, link } = await withLink({}, { expiresAt: inAnHour });
    const before = await rowsOf(first);

    await expect(openSetupLink(deps(), link.token, testClock(inAnHour))).rejects.toBeInstanceOf(
      LinkInvalidError,
    );
    expect(await rowsOf(first)).toEqual(before);
  });

  it.each([
    ['used', {}, { usedAt: earlier }],
    ['ended', {}, { endedAt: earlier }],
    ['expired', {}, { expiresAt: earlier }],
    ['of a practitioner with a confirmed second step', { secondStep: confirmedSecondStep }, {}],
    ['of a deactivated practitioner', { state: 'deactivated' }, {}],
    ['of a withdrawn practitioner', { state: 'withdrawn' }, {}],
    ['of an invited practitioner', { state: 'invited' }, {}],
    ['of a client', { role: 'client' }, {}],
  ] as const)(
    'answers link_invalid for a link %s, and changes nothing',
    async (_kind, fields, link) => {
      const { first, link: setupLink } = await withLink(fields, link);
      const before = await rowsOf(first);

      await expect(
        openSetupLink(deps(), setupLink.token, testClock(moment)),
      ).rejects.toBeInstanceOf(LinkInvalidError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it.each([
    ['a token no link has', newToken()],
    ['a token a character short', newToken().slice(1)],
    ['a text that is no token', 'not a token'],
  ])('answers link_invalid for %s', async (_kind, token) => {
    await expect(openSetupLink(deps(), token, testClock(moment))).rejects.toBeInstanceOf(
      LinkInvalidError,
    );
  });

  it('succeeds once when the same link is opened twice at once', async () => {
    const { first, link } = await withLink();

    const outcomes = await Promise.allSettled([
      openSetupLink(deps(), link.token, testClock(moment)),
      openSetupLink(deps(), link.token, testClock(moment)),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const [refusal] = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refusal?.reason).toBeInstanceOf(LinkInvalidError);
    expect(await ownerRows('sessions', first)).toHaveLength(1);
  });

  it("answers link_invalid, using nothing, when the account is deactivated while the open waits for the account's row", async () => {
    const { first, account, link } = await withLink();
    const elsewhere = await workerOwnerPool().connect();
    let settled = false;
    try {
      await elsewhere.query('begin');
      await elsewhere.query('select id from accounts where id = $1 for update', [account.id]);

      const opening = openSetupLink(deps(), link.token, testClock(moment))
        .catch((error: unknown) => error)
        .finally(() => {
          settled = true;
        });
      // The open has found the link usable; now it waits for the account's row.
      await untilALockIsAwaited(() => settled);
      await elsewhere.query("update accounts set state = 'deactivated' where id = $1", [
        account.id,
      ]);
      await elsewhere.query('commit');

      expect(await opening).toBeInstanceOf(LinkInvalidError);
    } finally {
      await elsewhere.query('rollback');
      elsewhere.release();
    }
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: null, ended_at: null }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([]);
  });

  it('changes nothing when its last step fails: the link, the other links and the session are one transaction', async () => {
    const { first, account, link } = await withLink();
    await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    const before = await rowsOf(first);
    const impatient = impatientDatabase();
    // Another transaction holds the sessions table, so that the session — the last step — waits.
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('lock table sessions in share row exclusive mode');

      const failed = openSetupLink(
        { db: impatient, identity: createIdentity(workerAppPool()) },
        link.token,
        testClock(moment),
      );

      await expect(failed).rejects.toMatchObject({ cause: { code: '55P03' } });
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(await rowsOf(first)).toEqual(before);
  });
});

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
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const step = 30_000;
const thirtyDays = 30 * 24 * anHour;
const password = 'paars-konijn-zingt-41';

/** The app on this worker's database, with a real attempt store, and the setup routes. */
function setUp(clock: TestClock, parts: Partial<Pick<RouteDependencies, 'db' | 'attempts'>> = {}) {
  const capture = captureLog();
  const { app } = buildApp(
    testDependencies({
      config,
      db: workerDatabase(),
      log: capture.log,
      clock,
      identity: createIdentity(workerAppPool()),
      attempts: createAttemptStore(workerAppPool()),
      ...parts,
    }),
  );
  const post = async (path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method: 'POST',
      headers: { ...fromOwnApp, Cookie: cookie },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  return {
    capture,
    start: (cookie: string) => post('/api/auth/setup/start', cookie),
    confirm: (cookie: string, body: unknown, path = '/api/auth/setup/confirm') =>
      post(path, cookie, body),
    secondStep: (cookie: string, body: unknown) => post('/api/auth/second-step', cookie, body),
    session: async (cookie: string) =>
      app.request('/api/auth/session', { headers: { Cookie: cookie } }),
  };
}

/** The account's row as the owner sees it. */
async function accountRow(organisation: Organisation, accountId: string) {
  return (await ownerRows('accounts', organisation)).find((row) => row.id === accountId);
}

/** The failed attempts counted for an address, under the test's key. */
const attemptsOf = (email: string) => attemptsFor(email, config.addressHashKey);

/** Every row of the organisation that is not the account's own, as the owner sees them. */
async function rowsBesides(organisation: Organisation, accountId: string) {
  const [accounts, codes, links, sessions] = await Promise.all([
    ownerRows('accounts', organisation),
    ownerRows('recovery_codes', organisation),
    ownerRows('second_step_links', organisation),
    ownerRows('sessions', organisation),
  ]);
  return {
    accounts: accounts.filter((row) => row.id !== accountId),
    recovery_codes: codes.filter((row) => row.account_id !== accountId),
    second_step_links: links.filter((row) => row.account_id !== accountId),
    sessions: sessions.filter((row) => row.account_id !== accountId),
  };
}

/** Every row an organisation holds of the tables these services change, as the owner sees them. */
async function everythingOf(organisation: Organisation): Promise<Record<string, unknown[]>> {
  return {
    accounts: await ownerRows('accounts', organisation),
    recovery_codes: await ownerRows('recovery_codes', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/**
 * A practitioner without a second step and a setup session, in the first of two organisations;
 * the second has the same of its own.
 */
function inSetup(clock: TestClock, fields: AccountOptions = {}) {
  return pendingInTwoOrganisations(clock, 'setup', {
    email: 'kim@example.test',
    name: 'Kim Proef',
    ...fields,
  });
}

/** `inSetup`, with the setup started: the key the start answered. */
async function started(clock: TestClock, fields: AccountOptions = {}) {
  const made = await inSetup(clock, fields);
  const routes = setUp(clock);
  const response = await routes.start(made.signedIn.cookie);
  expect(response.status).toBe(200);
  const { key } = setupStartResponseSchema.parse(await response.json());
  return { ...made, routes, key };
}

describe('POST /api/auth/setup/start', () => {
  it("answers the otpauth address and the key text of a new secret, stored encrypted under the key with the account's id bound in, and leaves the other organisation as it was", async () => {
    const clock = testClock(moment);
    const { first, second, signedIn, account } = await inSetup(clock);
    const before = await everythingOf(second);

    const response = await setUp(clock).start(signedIn.cookie);

    expect(response.status).toBe(200);
    const { uri, key } = setupStartResponseSchema.parse(await response.json());
    expect(key).toMatch(/^[A-Z2-7]{32}$/);
    expect(uri).toBe(
      `otpauth://totp/Herstelcoach:kim%40example.test?secret=${key}&issuer=Herstelcoach`,
    );
    const row = await accountRow(first, account.id);
    const stored = row?.second_step_secret as Buffer;
    expect(stored.includes(key)).toBe(false);
    expect(decryptSecret(stored, config.secondStepKey.key, account.id)).toBe(key);
    expect(row).toMatchObject({
      second_step_key_id: LOCAL_SECOND_STEP_KEY_ID,
      second_step_confirmed_at: null,
      second_step_last_counter: null,
    });
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await everythingOf(second)).toEqual(before);
  });

  it('puts a new secret in place of an unconfirmed one, and clears the step accepted for the old one', async () => {
    const clock = testClock(moment);
    const { first, signedIn, account } = await inSetup(clock, {
      secondStepSecret: Buffer.alloc(60, 7),
      secondStepKeyId: LOCAL_SECOND_STEP_KEY_ID,
      secondStepLastCounter: 12,
    });

    const response = await setUp(clock).start(signedIn.cookie);

    const { key } = setupStartResponseSchema.parse(await response.json());
    const row = await accountRow(first, account.id);
    expect(
      decryptSecret(row?.second_step_secret as Buffer, config.secondStepKey.key, account.id),
    ).toBe(key);
    expect(row).toMatchObject({ second_step_last_counter: null, second_step_confirmed_at: null });
  });

  it('answers not_signed_in, storing nothing, for a setup session of an account whose second step is confirmed', async () => {
    const clock = testClock(moment);
    const { first, signedIn } = await inSetup(clock, { secondStep: confirmedSecondStep });
    const before = await everythingOf(first);

    const response = await setUp(clock).start(signedIn.cookie);

    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('not_signed_in');
    expect(await everythingOf(first)).toEqual(before);
  });

  it.each([
    ['the account is deactivated', "update accounts set state = 'deactivated' where id = $1"],
    [
      'the setup session ends',
      "update sessions set ended_at = '2026-12-11T09:00:00Z' where account_id = $1",
    ],
  ])(
    "answers not_signed_in, storing nothing, when %s while the request waits for the account's row",
    async (_what, statement) => {
      const clock = testClock(moment);
      const { first, signedIn, account } = await inSetup(clock);
      const routes = setUp(clock);

      const [response] = await whileAccountRowIsHeld(
        account.id,
        [() => routes.start(signedIn.cookie)],
        (holder) => holder.query(statement, [account.id]),
      );

      expect(response.status).toBe(401);
      expect(await errorCodeOf(response)).toBe('not_signed_in');
      expect(await accountRow(first, account.id)).toMatchObject({
        second_step_secret: null,
        second_step_key_id: null,
      });
    },
  );

  it('writes neither the key nor the address to the log', async () => {
    const clock = testClock(moment);
    const { signedIn, account } = await inSetup(clock);
    const routes = setUp(clock);

    const { key, uri } = setupStartResponseSchema.parse(
      await (await routes.start(signedIn.cookie)).json(),
    );

    const logged = JSON.stringify(routes.capture.entries);
    for (const value of [key, uri, account.email]) {
      expect(logged).not.toContain(value);
    }
  });
});

describe('POST /api/auth/setup/confirm', () => {
  it("confirms with a right code: ten new recovery codes in the answer, stored as hashes; the code's step stored; the setup sessions and links ended; a full session with the code's time and its cookie; the address cleared", async () => {
    const clock = testClock(moment);
    const { first, second, signedIn, account, routes, key } = await started(clock);
    const otherSetup = await makeSession(account, {
      kind: 'setup',
      expiresAt: new Date(moment.getTime() + anHour),
    });
    const sibling = await signInAs(first, 'practitioner', { clock, kind: 'setup' });
    const link = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    const earlierCode = await makeRecoveryCode(account);
    const attempts = createAttemptStore(workerAppPool());
    await attempts.recordFirst(addressHash(account.email, config.addressHashKey), moment);
    const before = await everythingOf(second);

    const response = await routes.confirm(signedIn.cookie, { code: codeFor(key, moment) });

    expect(response.status).toBe(200);
    const { recoveryCodes } = setupConfirmResponseSchema.parse(await response.json());
    expect(recoveryCodes).toHaveLength(10);
    for (const code of recoveryCodes) {
      expect(code).toMatch(/^[A-Z2-7]{16}$/);
    }
    expect(new Set(recoveryCodes).size).toBe(10);
    const token = cookieTokenOf(response);
    expect(response.headers.get('Set-Cookie')).toBe(
      `__Host-session=${token}; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    expect(await accountRow(first, account.id)).toMatchObject({
      second_step_confirmed_at: moment,
      second_step_last_counter: Math.floor(moment.getTime() / step),
    });
    const codes = await ownerRows('recovery_codes', first);
    expect(codes.map((row) => row.id)).not.toContain(earlierCode.id);
    expect(codes.map((row) => (row.code_hash as Buffer).toString('hex')).sort()).toEqual(
      recoveryCodes.map((code) => recoveryCodeHash(code).toString('hex')).sort(),
    );
    expect(codes.every((row) => row.account_id === account.id && row.used_at === null)).toBe(true);
    const sessions = Object.fromEntries(
      (await ownerRows('sessions', first)).map((row) => [row.id, row]),
    );
    expect(sessions[signedIn.session.id]).toMatchObject({ ended_at: moment });
    expect(sessions[otherSetup.id]).toMatchObject({ ended_at: moment });
    expect(sessions[sibling.session.id]).toMatchObject({ ended_at: null });
    expect(Object.values(sessions)).toContainEqual(
      expect.objectContaining({
        account_id: account.id,
        kind: 'full',
        token_hash: tokenHash(token),
        expires_at: new Date(moment.getTime() + thirtyDays),
        second_step_at: moment,
        ended_at: null,
      }),
    );
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: null, ended_at: moment }),
    ]);
    expect(await attemptsOf(account.email)).toEqual([]);
    expect(await everythingOf(second)).toEqual(before);
    expect(await (await routes.session(`__Host-session=${token}`)).json()).toEqual({
      kind: 'full',
    });
  });

  it('refuses the code that confirmed the setup at the next second step, since its step is stored', async () => {
    const clock = testClock(moment);
    const { signedIn, account, routes, key } = await started(clock);
    const code = codeFor(key, moment);
    expect((await routes.confirm(signedIn.cookie, { code })).status).toBe(200);
    const pending = await makeSession(account, {
      kind: 'second_step',
      expiresAt: new Date(moment.getTime() + anHour),
    });

    const response = await routes.secondStep(`__Host-session=${pending.token}`, { code });

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('code_not_accepted');
  });

  it('answers code_not_accepted for a wrong code, changes nothing, counts no attempt, and leaves the setup session usable', async () => {
    const clock = testClock(moment);
    const { first, signedIn, account, routes, key } = await started(clock);
    const before = await everythingOf(first);

    const response = await routes.confirm(signedIn.cookie, {
      code: codeFor(key, new Date(moment.getTime() + 2 * step)),
    });

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('code_not_accepted');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await everythingOf(first)).toEqual(before);
    expect(await attemptsOf(account.email)).toEqual([]);
    expect(await (await routes.session(signedIn.cookie)).json()).toEqual({ kind: 'setup' });
  });

  it('answers code_not_accepted, changing nothing, when no setup was started', async () => {
    const clock = testClock(moment);
    const { first, signedIn } = await inSetup(clock);
    const before = await everythingOf(first);

    const response = await setUp(clock).confirm(signedIn.cookie, { code: '123456' });

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('code_not_accepted');
    expect(await everythingOf(first)).toEqual(before);
  });

  it('confirms once for two confirmations sent at once: the second finds the second step confirmed', async () => {
    const clock = testClock(moment);
    const { first, signedIn, account, routes, key } = await started(clock);
    const code = codeFor(key, moment);

    // Both are past the gate and wait for the account's row before either goes on.
    const responses = await whileAccountRowIsHeld(account.id, [
      () => routes.confirm(signedIn.cookie, { code }),
      () => routes.confirm(signedIn.cookie, { code }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 401]);
    const refused = responses.find((response) => response.status === 401);
    expect(await errorCodeOf(refused as Response)).toBe('not_signed_in');
    const sessions = await ownerRows('sessions', first);
    expect(sessions.filter((row) => row.kind === 'full')).toHaveLength(1);
    expect(await ownerRows('recovery_codes', first)).toHaveLength(10);
  });

  it.each([
    [
      'the setup session ends',
      "update sessions set ended_at = '2026-12-11T09:00:00Z' where account_id = $1",
      null,
    ],
    ['the account is deactivated', "update accounts set state = 'deactivated' where id = $1", null],
    [
      'its second step is confirmed from elsewhere',
      "update accounts set second_step_confirmed_at = '2026-12-11T09:00:00Z' where id = $1",
      moment,
    ],
  ])(
    "answers not_signed_in, confirming nothing and making no recovery code or session, when %s while the request waits for the account's row",
    async (_what, statement, confirmedAt) => {
      const clock = testClock(moment);
      const { first, signedIn, account, routes, key } = await started(clock);
      const code = codeFor(key, moment);

      const [response] = await whileAccountRowIsHeld(
        account.id,
        [() => routes.confirm(signedIn.cookie, { code })],
        (holder) => holder.query(statement, [account.id]),
      );

      expect(response.status).toBe(401);
      expect(await errorCodeOf(response)).toBe('not_signed_in');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      // Neither the confirmation nor the code's step is there: what the request did was undone.
      expect(await accountRow(first, account.id)).toMatchObject({
        second_step_confirmed_at: confirmedAt,
        second_step_last_counter: null,
      });
      expect(await ownerRows('recovery_codes', first)).toEqual([]);
      const sessions = await ownerRows('sessions', first);
      expect(sessions.filter((row) => row.kind === 'full')).toEqual([]);
    },
  );

  it('logs a failed clearing of the address by class and code, and still confirms and sets the cookie', async () => {
    const clock = testClock(moment);
    const { first, signedIn, account, key } = await started(clock);
    const routes = setUp(clock, { attempts: impatientAttemptStore() });
    // Another transaction holds the attempts table, which the confirmation itself never touches.
    const holder = await workerOwnerPool().connect();
    let response: Response;
    try {
      await holder.query('begin');
      await holder.query('lock table sign_in_attempts in access exclusive mode');
      response = await routes.confirm(signedIn.cookie, { code: codeFor(key, moment) });
    } finally {
      await holder.query('rollback');
      holder.release();
    }

    expect(response.status).toBe(200);
    expect(setupConfirmResponseSchema.parse(await response.json()).recoveryCodes).toHaveLength(10);
    cookieTokenOf(response);
    expect(routes.capture.entries).toContainEqual({
      event: 'sign-in attempts not cleared',
      error: 'DatabaseError',
      code: '55P03',
    });
    expect(await accountRow(first, account.id)).toMatchObject({
      second_step_confirmed_at: moment,
    });
  });

  it('sets no cookie and keeps nothing when something fails after the full session was made', async () => {
    const clock = testClock(moment);
    const { first, signedIn, key } = await started(clock);
    const before = await everythingOf(first);

    const response = await setUp(clock, { db: failingLastDatabase() }).confirm(signedIn.cookie, {
      code: codeFor(key, moment),
    });

    expect(response.status).toBe(500);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await everythingOf(first)).toEqual(before);
  });

  it.each([
    ['without a code', {}],
    ['with a code that is not a text', { code: 246810 }],
    ['with a field too many', { code: '246810', remember: true }],
    ['with a body that is not JSON', 'code=246810'],
  ])('answers invalid_input %s, and changes nothing', async (_what, body) => {
    const clock = testClock(moment);
    const { first, signedIn, routes } = await started(clock);
    const before = await everythingOf(first);

    const response = await routes.confirm(signedIn.cookie, body);

    expect(response.status).toBe(400);
    const answer = await response.text();
    expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
    expect(await everythingOf(first)).toEqual(before);
    expect(`${answer}\n${JSON.stringify(routes.capture.entries)}`).not.toContain('246810');
  });

  it('takes the code from the body only', async () => {
    const clock = testClock(moment);
    const { first, signedIn, routes, key } = await started(clock);
    const before = await everythingOf(first);

    const response = await routes.confirm(
      signedIn.cookie,
      '',
      `/api/auth/setup/confirm?code=${codeFor(key, moment)}`,
    );

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('invalid_input');
    expect(await everythingOf(first)).toEqual(before);
  });

  it('writes no code, recovery code, secret or address to the log', async () => {
    const clock = testClock(moment);
    const { signedIn, account, routes, key } = await started(clock);
    const wrong = codeFor(key, new Date(moment.getTime() + 2 * step));
    const right = codeFor(key, moment);

    await routes.confirm(signedIn.cookie, { code: wrong });
    const { recoveryCodes } = setupConfirmResponseSchema.parse(
      await (await routes.confirm(signedIn.cookie, { code: right })).json(),
    );

    const logged = JSON.stringify(routes.capture.entries);
    for (const value of [key, wrong, right, account.email, account.name, ...recoveryCodes]) {
      expect(logged).not.toContain(value);
    }
  });
});

/** A practitioner with a confirmed second step, recovery codes, sessions and an open setup link. */
async function withEverything(organisation: Organisation) {
  const account = await makeAccount(organisation, {
    role: 'practitioner',
    password,
    secondStep: { ...confirmedSecondStep, lastStep: 41 },
  });
  await makeRecoveryCode(account);
  await makeRecoveryCode(account, { usedAt: earlier });
  const full = await makeSession(account, { expiresAt: inAnHour });
  const pending = await makeSession(account, { kind: 'second_step', expiresAt: inAnHour });
  const done = await makeSession(account, { expiresAt: inAnHour, endedAt: earlier });
  const link = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
  return { account, sessions: { full, pending, done }, link };
}

/** What `resetSecondStep` must leave of the account `withEverything` made. */
async function expectReset(
  organisation: Organisation,
  made: Awaited<ReturnType<typeof withEverything>>,
) {
  expect(await accountRow(organisation, made.account.id)).toMatchObject({
    second_step_secret: null,
    second_step_key_id: null,
    second_step_confirmed_at: null,
    second_step_last_counter: null,
  });
  const codes = await ownerRows('recovery_codes', organisation);
  expect(codes.filter((row) => row.account_id === made.account.id)).toEqual([]);
  const ends = Object.fromEntries(
    (await ownerRows('sessions', organisation)).map((row) => [row.id, row.ended_at]),
  );
  expect(ends).toMatchObject({
    [made.sessions.full.id]: moment,
    [made.sessions.pending.id]: moment,
    [made.sessions.done.id]: earlier,
  });
  expect(await ownerRows('second_step_links', organisation)).toContainEqual(
    expect.objectContaining({ id: made.link.id, used_at: null, ended_at: moment }),
  );
}

describe('resetSecondStep', () => {
  it("leaves no secret, no recovery code, no open session and no open setup link under the organisation context, and changes no other account's and no other organisation's rows", async () => {
    const [first, second] = await twoOrganisations();
    const made = await withEverything(first);
    await withEverything(first);
    await withEverything(second);
    const otherAccount = await everythingOf(second);
    const before = (await ownerRows('accounts', first)).filter((row) => row.id !== made.account.id);

    await inOrganisation(first, (ctx) => resetSecondStep(ctx, made.account.id, testClock(moment)));

    await expectReset(first, made);
    expect(
      (await ownerRows('accounts', first)).filter((row) => row.id !== made.account.id),
    ).toEqual(before);
    expect((await ownerRows('recovery_codes', first)).length).toBe(2);
    expect(await everythingOf(second)).toEqual(otherAccount);
  });

  it("does the same under a host context, bounded by the account's id, and changes nothing of another account of its organisation or of the other organisation", async () => {
    const [first, second] = await twoOrganisations();
    const made = await withEverything(first);
    await withEverything(first);
    await withEverything(second);
    const before = await everythingOf(second);
    const siblings = await rowsBesides(first, made.account.id);

    await inHostContext((ctx) => resetSecondStep(ctx, made.account.id, testClock(moment)));

    await expectReset(first, made);
    expect(await rowsBesides(first, made.account.id)).toEqual(siblings);
    expect(await everythingOf(second)).toEqual(before);
  });

  it('sends a setup link, and makes no session, at the next correct password', async () => {
    const [first] = await twoOrganisations();
    const made = await withEverything(first);
    const clock = testClock(moment);
    await inOrganisation(first, (ctx) => resetSecondStep(ctx, made.account.id, clock));

    const outcome = await signIn(
      {
        db: workerDatabase(),
        identity: createIdentity(workerAppPool()),
        attempts: createAttemptStore(workerAppPool()),
        addressHashKey: config.addressHashKey,
        log: captureLog().log,
      },
      { email: made.account.email, password },
      null,
      clock,
    );

    expect(outcome).toEqual({
      next: 'setup-link-sent',
      email: expect.objectContaining({ to: made.account.email }),
    });
    const open = (await ownerRows('sessions', first)).filter((row) => row.ended_at === null);
    expect(open).toEqual([]);
  });

  it("answers not_found for an account the context cannot read, and changes nothing of the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const other = await withEverything(second);
    const before = await everythingOf(second);

    await expect(
      inOrganisation(first, (ctx) => resetSecondStep(ctx, other.account.id, testClock(moment))),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await everythingOf(second)).toEqual(before);
  });
});

describe('startSetup and confirmSetup, handed a session that is not a setup session', () => {
  it('answer not_signed_in and store nothing', async () => {
    const clock = testClock(moment);
    const [first] = await twoOrganisations();
    const signedIn = await signInAs(first, 'practitioner', { clock, kind: 'second_step' });
    const pending = {
      ...organisationSource(first),
      account: { id: signedIn.account.id, email: signedIn.account.email },
      session: {
        id: signedIn.session.id,
        kind: 'second_step' as const,
        expiresAt: signedIn.session.expiresAt,
      },
    };
    const before = await everythingOf(first);

    await expect(
      inOrganisation(first, (ctx) => startSetup(ctx, pending, config.secondStepKey)),
    ).rejects.toBeInstanceOf(NotSignedInError);
    await expect(
      inOrganisation(first, (ctx) =>
        confirmSetup(
          ctx,
          pending,
          '123456',
          { secondStepKey: config.secondStepKey, log: captureLog().log },
          clock,
        ),
      ),
    ).rejects.toBeInstanceOf(NotSignedInError);
    expect(await everythingOf(first)).toEqual(before);
  });
});
