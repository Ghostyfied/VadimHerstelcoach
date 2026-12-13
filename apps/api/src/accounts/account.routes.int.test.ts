import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorEnvelopeSchema, meResponseSchema } from '@herstelcoach/shared';
import { verify as argon2Verify } from '@node-rs/argon2';
import type { PoolClient } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { codeFor } from '../../test-support/codes.ts';
import {
  failingLastDatabase,
  inOrganisation,
  organisationSource,
  ownerRows,
  whileAccountRowIsHeld,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import {
  type AccountOptions,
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
import { type SignedInPerson, signInAs } from '../../test-support/sign-in.ts';
import type { OwnerScope } from '../access/authorise.ts';
import { buildApp } from '../app.ts';
import { createIdentity } from '../db/identity.ts';
import type { HandlerSettings, RouteDependencies } from '../http/routes.ts';
import { fileMailer } from '../mail/mailer.ts';
import { newRecoveryCode } from './hashing.ts';
import { verify } from './passwords.ts';
import { reconfirm } from './second-step.service.ts';

// The library's own check, counted: how many password checks a request made.
vi.mock('@node-rs/argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@node-rs/argon2')>();
  return { ...actual, verify: vi.fn(actual.verify) };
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

const moment = new Date('2026-12-11T09:00:00.000Z');
const minute = 60_000;
const step = 30_000;
const stepOf = (time: Date): number => Math.floor(time.getTime() / step);
const earlier = new Date(moment.getTime() - 60 * minute);
const inAnHour = new Date(moment.getTime() + 60 * minute);
const inAWeek = new Date(moment.getTime() + 7 * 24 * 60 * minute);
const password = 'paars-konijn-zingt-41';
const wrongPassword = 'groen-paard-danst-17';
const newPassword = 'blauwe-vogel-fluit-23';
const email = 'kim@example.test';
const name = 'Kim Proef';
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const confirmedSecondStep = {
  // 20 bytes: the library that makes the codes refuses a secret of fewer than 16.
  secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  confirmedAt: new Date('2026-12-01T09:00:00.000Z'),
};
/** A code of the owner's secret, but two steps before the clock: well-formed, and wrong. */
const wrongCode = codeFor(confirmedSecondStep.secret, new Date(moment.getTime() - 2 * step));

const directories: string[] = [];

beforeEach(() => {
  vi.mocked(argon2Verify).mockClear();
});

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/**
 * The app on this worker's database, with the real identity lookups, the file mailer and a real
 * queue; no attempt store, which the account routes are not given.
 */
async function setUp(clock: TestClock, parts: Partial<Pick<RouteDependencies, 'db'>> = {}) {
  const capture = captureLog();
  const outbox = await mkdtemp(join(tmpdir(), 'account-routes-test-'));
  directories.push(outbox);
  const deps = testDependencies({
    config,
    db: workerDatabase(),
    log: capture.log,
    clock,
    identity: createIdentity(workerAppPool()),
    mailer: fileMailer(outbox, capture.log),
    ...parts,
  });
  const { app } = buildApp(deps);
  const send =
    (method: 'PUT' | 'POST', path: string) =>
    async (cookie: string, body: unknown): Promise<Response> =>
      app.request(path, {
        method,
        headers: { ...fromOwnApp, Cookie: cookie },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
  return {
    capture,
    deps,
    outbox,
    me: async (cookie: string): Promise<Response> =>
      app.request('/api/me', { headers: { Cookie: cookie } }),
    language: send('PUT', '/api/me/language'),
    password: send('POST', '/api/me/password'),
    reconfirm: send('POST', '/api/me/reconfirm'),
    /** Asks for a reset link for `address` and waits until the queue has sent its email. */
    requestReset: async (address: string) => {
      const response = await app.request('/api/password-resets', {
        method: 'POST',
        headers: fromOwnApp,
        body: JSON.stringify({ email: address }),
      });
      await deps.background.drain();
      return response;
    },
  };
}

/**
 * A signed-in `person` of the first of two organisations, with the test's password, address and
 * name — the owner and a practitioner also with a confirmed second step, the owner's session
 * holding a code an hour old; the second organisation has an owner signed in of its own, whose
 * rows nothing here may reach.
 */
async function signedIn(clock: TestClock, person: SignedInPerson, fields: AccountOptions = {}) {
  const [first, second] = await twoOrganisations();
  const signed = await signInAs(first, person, {
    clock,
    secondStepAt: person === 'owner' ? earlier : null,
    account: {
      email,
      name,
      language: 'en',
      password,
      ...(person === 'client' ? {} : { secondStep: confirmedSecondStep }),
      ...fields,
    },
  });
  await signInAs(second, 'owner', {
    clock,
    secondStepAt: earlier,
    account: { password, secondStep: confirmedSecondStep },
  });
  return { first, second, account: signed.account, session: signed.session, cookie: signed.cookie };
}

/** Every row of an organisation this file's routes could change, as the owner sees them. */
async function stateOf(organisation: Organisation) {
  return {
    accounts: await ownerRows('accounts', organisation),
    password_resets: await ownerRows('password_resets', organisation),
    recovery_codes: await ownerRows('recovery_codes', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/** The session's count of wrong answers, its end and its second-step time, as the owner sees them. */
async function sessionOf(sessionId: string) {
  const { rows } = await workerOwnerPool().query<{
    failed_checks: number;
    ended_at: Date | null;
    second_step_at: Date | null;
  }>('select failed_checks, ended_at, second_step_at from sessions where id = $1', [sessionId]);
  return rows[0];
}

/** The account's stored password hash and last accepted step, as the owner sees them. */
async function accountOf(accountId: string) {
  const { rows } = await workerOwnerPool().query<{
    password_hash: string | null;
    second_step_last_counter: number | null;
    language: string;
  }>('select password_hash, second_step_last_counter, language from accounts where id = $1', [
    accountId,
  ]);
  return rows[0];
}

/** Sets the session's count of wrong answers directly, as the owner. */
async function setFailedChecks(sessionId: string, count: number): Promise<void> {
  await workerOwnerPool().query('update sessions set failed_checks = $2 where id = $1', [
    sessionId,
    count,
  ]);
}

/** Changes the holder makes to the account, or its sessions, while a request waits for its row. */
const endSessionsOf = (holder: PoolClient, accountId: string) =>
  holder.query('update sessions set ended_at = $2 where account_id = $1', [accountId, earlier]);
const deactivate = (holder: PoolClient, accountId: string) =>
  holder.query("update accounts set state = 'deactivated' where id = $1", [accountId]);
const resetSecondStepOf = (holder: PoolClient, accountId: string) =>
  holder.query(
    'update accounts set second_step_secret = null, second_step_key_id = null, second_step_confirmed_at = null, second_step_last_counter = null where id = $1',
    [accountId],
  );

async function expectRefused(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status);
  expect(await errorCodeOf(response)).toBe(code);
  expect(response.headers.get('Set-Cookie')).toBeNull();
}

describe('GET /api/me', () => {
  it.each([
    ['client', { role: 'client', isOwner: false }],
    ['practitioner', { role: 'practitioner', isOwner: false }],
    ['owner', { role: 'practitioner', isOwner: true }],
  ] as const)(
    "answers a %s's id, name, role, owner mark and language, and nothing else",
    async (person, expected) => {
      const clock = testClock(moment);
      const { account, session, cookie } = await signedIn(clock, person);
      const routes = await setUp(clock);

      const response = await routes.me(cookie);

      expect(response.status).toBe(200);
      const text = await response.text();
      const body = JSON.parse(text);
      expect(Object.keys(body).sort()).toEqual(['id', 'isOwner', 'language', 'name', 'role']);
      expect(meResponseSchema.parse(body)).toEqual({
        id: account.id,
        name,
        language: 'en',
        ...expected,
      });
      for (const value of [account.email, session.token, session.id]) {
        expect(text).not.toContain(value);
      }
    },
  );
});

describe('PUT /api/me/language', () => {
  it.each([
    ['en', 'nl'],
    ['nl', 'en'],
  ] as const)(
    'changes the language from %s to %s for the next answer and the next email, and nothing else',
    async (from, to) => {
      const clock = testClock(moment);
      const { first, second, account, cookie } = await signedIn(clock, 'client', {
        language: from,
      });
      const routes = await setUp(clock);
      const before = { first: await stateOf(first), second: await stateOf(second) };

      const response = await routes.language(cookie, { language: to });

      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(meResponseSchema.parse(await (await routes.me(cookie)).json()).language).toBe(to);
      expect(await stateOf(first)).toEqual({
        ...before.first,
        accounts: [{ ...before.first.accounts[0], language: to }],
      });
      expect(await stateOf(second)).toEqual(before.second);
      expect((await routes.requestReset(account.email)).status).toBe(202);
      expect(await readOutbox(routes.outbox)).toEqual([
        expect.objectContaining({ to: account.email, template: 'password-reset', language: to }),
      ]);
    },
  );
});

describe('POST /api/me/password, with the right current password', () => {
  it("sets the new password, ends the account's other sessions, its open reset links and its open setup links, keeps the caller's session and cookie, and leaves the count as it was", async () => {
    const clock = testClock(moment);
    const { first, second, account, session, cookie } = await signedIn(clock, 'practitioner');
    const other = await makeSession(account, { expiresAt: inAWeek });
    const pending = await makeSession(account, { expiresAt: inAnHour, kind: 'second_step' });
    const reset = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const usedReset = await makePasswordReset(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: earlier,
    });
    const setupLink = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
    });
    const routes = await setUp(clock);
    for (let wrong = 0; wrong < 2; wrong += 1) {
      await expectRefused(
        await routes.password(cookie, { current: wrongPassword, next: newPassword }),
        400,
        'current_password_wrong',
      );
    }
    clock.advance(minute);
    const now = clock.now();
    const beforeSecond = await stateOf(second);

    const response = await routes.password(cookie, { current: password, next: newPassword });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    const stored = (await accountOf(account.id))?.password_hash ?? null;
    expect(await verify(stored, newPassword)).toBe(true);
    expect(await verify(stored, password)).toBe(false);
    expect(await sessionOf(session.id)).toEqual({
      failed_checks: 2,
      ended_at: null,
      second_step_at: null,
    });
    const sessions = await ownerRows('sessions', first);
    expect(sessions.find((row) => row.id === other.id)).toMatchObject({ ended_at: now });
    expect(sessions.find((row) => row.id === pending.id)).toMatchObject({ ended_at: now });
    const resets = await ownerRows('password_resets', first);
    expect(resets.find((row) => row.id === reset.id)).toMatchObject({ ended_at: now });
    expect(resets.find((row) => row.id === usedReset.id)).toMatchObject({
      used_at: earlier,
      ended_at: null,
    });
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: setupLink.id, ended_at: now }),
    ]);
    expect(await stateOf(second)).toEqual(beforeSecond);
    expect((await routes.me(cookie)).status).toBe(200);
    expect((await routes.me(`__Host-session=${other.token}`)).status).toBe(401);
  });

  it('takes a new password equal to the current one: stored as a new hash, and the other sessions ended as for any change', async () => {
    const clock = testClock(moment);
    const { account, cookie } = await signedIn(clock, 'client');
    const other = await makeSession(account, { expiresAt: inAWeek });
    const before = (await accountOf(account.id))?.password_hash;
    const routes = await setUp(clock);

    const response = await routes.password(cookie, { current: password, next: password });

    expect(response.status).toBe(204);
    const stored = (await accountOf(account.id))?.password_hash ?? null;
    expect(stored).not.toBe(before);
    expect(await verify(stored, password)).toBe(true);
    expect(await sessionOf(other.id)).toMatchObject({ ended_at: moment });
  });

  it.each([
    ['on the common-password list', 'password_too_common', 'Password1234'],
    ['not well-formed Unicode: a lone surrogate', 'invalid_input', `${newPassword}\ud800`],
  ])(
    'refuses a new password %s with %s, after the current one is found right, counting nothing and changing nothing',
    async (_what, code, next) => {
      const clock = testClock(moment);
      const { first, account, session, cookie } = await signedIn(clock, 'client');
      await makeSession(account, { expiresAt: inAWeek });
      await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
      await setFailedChecks(session.id, 1);
      const routes = await setUp(clock);
      const before = await stateOf(first);

      const response = await routes.password(cookie, { current: password, next });

      await expectRefused(response, 400, code);
      expect(await stateOf(first)).toEqual(before);
      expect(vi.mocked(argon2Verify)).toHaveBeenCalledTimes(1);
    },
  );
});

describe('POST /api/me/password, with a wrong current password', () => {
  it('answers current_password_wrong and counts one on the session, setting and ending nothing', async () => {
    const clock = testClock(moment);
    const { first, second, account, session, cookie } = await signedIn(clock, 'client');
    await makeSession(account, { expiresAt: inAWeek });
    await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const routes = await setUp(clock);
    const before = { first: await stateOf(first), second: await stateOf(second) };

    const response = await routes.password(cookie, { current: wrongPassword, next: newPassword });

    await expectRefused(response, 400, 'current_password_wrong');
    expect(await stateOf(first)).toEqual({
      ...before.first,
      sessions: before.first.sessions.map((row) =>
        row.id === session.id ? { ...row, failed_checks: 1 } : row,
      ),
    });
    expect(await stateOf(second)).toEqual(before.second);
    expect(vi.mocked(argon2Verify)).toHaveBeenCalledTimes(1);
  });

  it('leaves the session usable after the fourth; the fifth ends it and is answered not_signed_in, as is the next request with its cookie', async () => {
    const clock = testClock(moment);
    const { account, session, cookie } = await signedIn(clock, 'client');
    const routes = await setUp(clock);
    const before = await accountOf(account.id);
    const wrong = { current: wrongPassword, next: newPassword };
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expectRefused(await routes.password(cookie, wrong), 400, 'current_password_wrong');
    }
    expect((await routes.me(cookie)).status).toBe(200);
    clock.advance(minute);

    const fifth = await routes.password(cookie, wrong);

    await expectRefused(fifth, 401, 'not_signed_in');
    expect(await sessionOf(session.id)).toEqual({
      failed_checks: 5,
      ended_at: clock.now(),
      second_step_at: null,
    });
    await expectRefused(await routes.me(cookie), 401, 'not_signed_in');
    await expectRefused(
      await routes.password(cookie, { current: password, next: newPassword }),
      401,
      'not_signed_in',
    );
    expect(vi.mocked(argon2Verify)).toHaveBeenCalledTimes(5);
    expect(await accountOf(account.id)).toEqual(before);
  });

  it('answers not_signed_in, checking nothing, for a session already at five wrong answers that has not ended', async () => {
    const clock = testClock(moment);
    const { first, session, cookie } = await signedIn(clock, 'client');
    await setFailedChecks(session.id, 5);
    const routes = await setUp(clock);
    const before = await stateOf(first);

    const response = await routes.password(cookie, { current: password, next: newPassword });

    await expectRefused(response, 401, 'not_signed_in');
    expect(vi.mocked(argon2Verify)).not.toHaveBeenCalled();
    expect(await stateOf(first)).toEqual(before);
  });

  it('checks one of ten wrong answers sent at once: while one change of the account runs, the other nine are too_many_attempts, unchecked and uncounted', async () => {
    const clock = testClock(moment);
    const { account, session, cookie } = await signedIn(clock, 'client');
    const routes = await setUp(clock);
    const wrong = { current: wrongPassword, next: newPassword };
    let others: Response[] = [];

    // The first has passed the gate and waits for the account's row; the nine are sent then.
    const [first] = await whileAccountRowIsHeld(
      account.id,
      [() => routes.password(cookie, wrong)],
      async () => {
        others = await Promise.all(Array.from({ length: 9 }, () => routes.password(cookie, wrong)));
      },
    );

    expect(await errorCodeOf(first)).toBe('current_password_wrong');
    expect(others.map((response) => response.status)).toEqual(Array<number>(9).fill(429));
    const codes = await Promise.all(others.map((response) => errorCodeOf(response)));
    expect(codes).toEqual(Array<string>(9).fill('too_many_attempts'));
    // Each check is one call of the library's verify: one ran, and one answer was counted.
    expect(vi.mocked(argon2Verify)).toHaveBeenCalledTimes(1);
    expect(await sessionOf(session.id)).toMatchObject({ failed_checks: 1, ended_at: null });
    // The change that ran has ended, so the next one is taken again.
    expect(await errorCodeOf(await routes.password(cookie, wrong))).toBe('current_password_wrong');
  });
});

describe('POST /api/me/password, when the session or the account changes meanwhile', () => {
  it.each([
    ['the session ends', endSessionsOf],
    ['the account is deactivated', deactivate],
  ])(
    "answers not_signed_in, checking nothing, when %s while the request waits for the account's row",
    async (_what, change) => {
      const clock = testClock(moment);
      const { account, session, cookie } = await signedIn(clock, 'client');
      const routes = await setUp(clock);
      const before = await accountOf(account.id);

      const [response] = await whileAccountRowIsHeld(
        account.id,
        [() => routes.password(cookie, { current: password, next: newPassword })],
        (holder) => change(holder, account.id),
      );

      await expectRefused(response, 401, 'not_signed_in');
      expect(vi.mocked(argon2Verify)).not.toHaveBeenCalled();
      expect((await accountOf(account.id))?.password_hash).toBe(before?.password_hash);
      expect((await sessionOf(session.id))?.failed_checks).toBe(0);
    },
  );

  it('answers a general error and keeps nothing when something fails after the password was set', async () => {
    const clock = testClock(moment);
    const { first, account, cookie } = await signedIn(clock, 'client');
    await makeSession(account, { expiresAt: inAWeek });
    await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const routes = await setUp(clock, { db: failingLastDatabase() });
    const before = await stateOf(first);

    const response = await routes.password(cookie, { current: password, next: newPassword });

    await expectRefused(response, 500, 'unexpected');
    expect(await stateOf(first)).toEqual(before);
  });
});

describe('POST /api/me/reconfirm, for the owner', () => {
  it("takes a correct code after wrong ones: sets the session's second-step time and its count to zero, and stores the code's step", async () => {
    const clock = testClock(moment);
    const { first, second, account, session, cookie } = await signedIn(clock, 'owner');
    const routes = await setUp(clock);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expectRefused(
        await routes.reconfirm(cookie, { code: wrongCode }),
        400,
        'code_not_accepted',
      );
    }
    const beforeSecond = await stateOf(second);

    const response = await routes.reconfirm(cookie, {
      code: codeFor(confirmedSecondStep.secret, moment),
    });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await sessionOf(session.id)).toEqual({
      failed_checks: 0,
      ended_at: null,
      second_step_at: moment,
    });
    expect((await accountOf(account.id))?.second_step_last_counter).toBe(stepOf(moment));
    expect(await stateOf(second)).toEqual(beforeSecond);
    expect((await ownerRows('sessions', first)).filter((row) => row.ended_at !== null)).toEqual([]);
  });

  it('refuses the same code sent a second time, and counts it', async () => {
    const clock = testClock(moment);
    const { session, cookie } = await signedIn(clock, 'owner');
    const routes = await setUp(clock);
    const code = codeFor(confirmedSecondStep.secret, moment);
    expect((await routes.reconfirm(cookie, { code })).status).toBe(204);
    clock.advance(1_000);

    const again = await routes.reconfirm(cookie, { code });

    await expectRefused(again, 400, 'code_not_accepted');
    expect(await sessionOf(session.id)).toEqual({
      failed_checks: 1,
      ended_at: null,
      second_step_at: moment,
    });
  });

  it('refuses a code already used at sign-in, and counts it', async () => {
    const clock = testClock(moment);
    const { account, session, cookie } = await signedIn(clock, 'owner', {
      secondStep: { ...confirmedSecondStep, lastStep: stepOf(moment) },
    });
    const routes = await setUp(clock);

    const response = await routes.reconfirm(cookie, {
      code: codeFor(confirmedSecondStep.secret, moment),
    });

    await expectRefused(response, 400, 'code_not_accepted');
    expect(await sessionOf(session.id)).toEqual({
      failed_checks: 1,
      ended_at: null,
      second_step_at: earlier,
    });
    expect((await accountOf(account.id))?.second_step_last_counter).toBe(stepOf(moment));
  });

  it('refuses a recovery code of the account, counts it, and leaves it unused', async () => {
    const clock = testClock(moment);
    const { first, account, session, cookie } = await signedIn(clock, 'owner');
    const recovery = await makeRecoveryCode(account);
    const routes = await setUp(clock);

    const response = await routes.reconfirm(cookie, { code: recovery.code });

    await expectRefused(response, 400, 'code_not_accepted');
    expect(await ownerRows('recovery_codes', first)).toEqual([
      expect.objectContaining({ id: recovery.id, used_at: null }),
    ]);
    expect(await sessionOf(session.id)).toMatchObject({
      failed_checks: 1,
      second_step_at: earlier,
    });
  });

  it.each([
    ['a code two steps before', wrongCode],
    [
      'a code two steps after',
      codeFor(confirmedSecondStep.secret, new Date(moment.getTime() + 2 * step)),
    ],
    ['a recovery code the account does not have', newRecoveryCode()],
    ['a text that is neither kind of code', '12345'],
    ['a text longer than any code', '1'.repeat(65)],
  ])(
    'answers %s with code_not_accepted, counts one, and changes nothing else',
    async (_what, code) => {
      const clock = testClock(moment);
      const { first, session, cookie } = await signedIn(clock, 'owner');
      const routes = await setUp(clock);
      const before = await stateOf(first);

      const response = await routes.reconfirm(cookie, { code });

      await expectRefused(response, 400, 'code_not_accepted');
      expect(await stateOf(first)).toEqual({
        ...before,
        sessions: before.sessions.map((row) =>
          row.id === session.id ? { ...row, failed_checks: 1 } : row,
        ),
      });
    },
  );

  it('leaves the session usable after the fourth wrong code; the fifth ends it and is answered not_signed_in, as is the next request with its cookie', async () => {
    const clock = testClock(moment);
    const { session, cookie } = await signedIn(clock, 'owner');
    const routes = await setUp(clock);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expectRefused(
        await routes.reconfirm(cookie, { code: wrongCode }),
        400,
        'code_not_accepted',
      );
    }
    expect((await routes.me(cookie)).status).toBe(200);
    clock.advance(minute);

    const fifth = await routes.reconfirm(cookie, { code: wrongCode });

    await expectRefused(fifth, 401, 'not_signed_in');
    expect(await sessionOf(session.id)).toEqual({
      failed_checks: 5,
      ended_at: clock.now(),
      second_step_at: earlier,
    });
    await expectRefused(await routes.me(cookie), 401, 'not_signed_in');
  });

  it('answers a right code not_signed_in, checking nothing, for a session already at five wrong answers that has not ended', async () => {
    const clock = testClock(moment);
    const { first, session, cookie } = await signedIn(clock, 'owner');
    await setFailedChecks(session.id, 5);
    const routes = await setUp(clock);
    const before = await stateOf(first);

    const response = await routes.reconfirm(cookie, {
      code: codeFor(confirmedSecondStep.secret, moment),
    });

    await expectRefused(response, 401, 'not_signed_in');
    expect(await stateOf(first)).toEqual(before);
  });

  it('checks five of ten wrong codes sent at once, one after the other, and answers the other five not_signed_in unchecked', async () => {
    const clock = testClock(moment);
    const { account, session, cookie } = await signedIn(clock, 'owner');
    const routes = await setUp(clock);

    // All ten have passed the gate with the session open, and wait for the account's row. Ten is
    // also the size of the application's pool: each waiting request holds one connection and no
    // second one. A request path that came to hold two would fail here on the pool's 2-second wait.
    const responses = await whileAccountRowIsHeld(
      account.id,
      Array.from({ length: 10 }, () => () => routes.reconfirm(cookie, { code: wrongCode })),
    );

    const codes = await Promise.all(responses.map((response) => errorCodeOf(response)));
    expect(codes.sort()).toEqual([
      ...Array<string>(4).fill('code_not_accepted'),
      ...Array<string>(6).fill('not_signed_in'),
    ]);
    // Every code checked is counted once, under the session's lock: the count is how many ran.
    expect(await sessionOf(session.id)).toMatchObject({ failed_checks: 5, ended_at: moment });
  });

  it.each([
    ['the session ends', endSessionsOf],
    ["the owner's second step is reset", resetSecondStepOf],
  ])(
    "answers a right code not_signed_in, accepting nothing and counting nothing, when %s while the request waits for the account's row",
    async (_what, change) => {
      const clock = testClock(moment);
      const { session, cookie, account } = await signedIn(clock, 'owner');
      const routes = await setUp(clock);

      const [response] = await whileAccountRowIsHeld(
        account.id,
        [() => routes.reconfirm(cookie, { code: codeFor(confirmedSecondStep.secret, moment) })],
        (holder) => change(holder, account.id),
      );

      await expectRefused(response, 401, 'not_signed_in');
      expect(await sessionOf(session.id)).toMatchObject({
        failed_checks: 0,
        second_step_at: earlier,
      });
      expect((await accountOf(account.id))?.second_step_last_counter).toBeNull();
    },
  );

  it('answers a general error and keeps nothing when something fails after the code was accepted', async () => {
    const clock = testClock(moment);
    const { first, cookie } = await signedIn(clock, 'owner');
    const routes = await setUp(clock, { db: failingLastDatabase() });
    const before = await stateOf(first);

    const response = await routes.reconfirm(cookie, {
      code: codeFor(confirmedSecondStep.secret, moment),
    });

    await expectRefused(response, 500, 'unexpected');
    expect(await stateOf(first)).toEqual(before);
  });
});

describe('POST /api/me/reconfirm, for a caller who is not the owner', () => {
  it.each(['client', 'practitioner'] as const)(
    'answers a %s not_allowed before the body is read, checking and counting nothing, a right code too',
    async (person) => {
      const clock = testClock(moment);
      const { first, cookie } = await signedIn(clock, person);
      const routes = await setUp(clock);
      const before = await stateOf(first);

      const right = await routes.reconfirm(cookie, {
        code: codeFor(confirmedSecondStep.secret, moment),
      });
      const malformed = await routes.reconfirm(cookie, 'not json');

      await expectRefused(right, 403, 'not_allowed');
      await expectRefused(malformed, 403, 'not_allowed');
      expect(await stateOf(first)).toEqual(before);
    },
  );

  it('refuses, as a fault of the calling code, an owner scope that authorise did not give, before anything is read', async () => {
    const clock = testClock(moment);
    const { first, account, session } = await signedIn(clock, 'owner');
    const before = await stateOf(first);
    const copy = {
      ...organisationSource(first),
      account: { id: account.id },
    } as unknown as OwnerScope;

    const refused = inOrganisation(first, (ctx) =>
      reconfirm(
        ctx,
        copy,
        session.id,
        codeFor(confirmedSecondStep.secret, moment),
        { secondStepKey: config.secondStepKey, log: captureLog().log },
        clock,
      ),
    );

    await expect(refused).rejects.toThrow('Not an owner scope.');
    expect(await stateOf(first)).toEqual(before);
  });
});

describe('the one count of wrong answers the two routes share', () => {
  it('ends the session at the fifth: three wrong passwords and two wrong codes', async () => {
    const clock = testClock(moment);
    const { session, cookie } = await signedIn(clock, 'owner');
    const routes = await setUp(clock);
    const wrong = { current: wrongPassword, next: newPassword };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expectRefused(await routes.password(cookie, wrong), 400, 'current_password_wrong');
    }
    await expectRefused(
      await routes.reconfirm(cookie, { code: wrongCode }),
      400,
      'code_not_accepted',
    );

    const fifth = await routes.reconfirm(cookie, { code: wrongCode });

    await expectRefused(fifth, 401, 'not_signed_in');
    expect(await sessionOf(session.id)).toMatchObject({ failed_checks: 5, ended_at: moment });
    await expectRefused(await routes.me(cookie), 401, 'not_signed_in');
  });

  it('is left as it is by a right password and set to zero by a right code', async () => {
    const clock = testClock(moment);
    const { session, cookie } = await signedIn(clock, 'owner');
    const routes = await setUp(clock);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expectRefused(
        await routes.reconfirm(cookie, { code: wrongCode }),
        400,
        'code_not_accepted',
      );
    }

    const changed = await routes.password(cookie, { current: password, next: newPassword });
    const afterPassword = await sessionOf(session.id);
    const reconfirmed = await routes.reconfirm(cookie, {
      code: codeFor(confirmedSecondStep.secret, moment),
    });

    expect([changed.status, reconfirmed.status]).toEqual([204, 204]);
    expect(afterPassword?.failed_checks).toBe(2);
    expect((await sessionOf(session.id))?.failed_checks).toBe(0);
  });
});

describe('the account routes, on the request', () => {
  it.each([
    [
      'PUT /api/me/language with an unknown language',
      'language',
      { language: 'klingon-tlh' },
      'klingon-tlh',
    ],
    [
      'PUT /api/me/language with a field too many',
      'language',
      { language: 'nl', name: 'Kim-Typed' },
      'Kim-Typed',
    ],
    [
      'POST /api/me/password with a new password of 11 characters',
      'password',
      { current: password, next: 'kort-wacht1' },
      'kort-wacht1',
    ],
    [
      'POST /api/me/password with a new password of 129 characters',
      'password',
      { current: password, next: `x${'lang-wachtwoord-'.repeat(8)}` },
      'lang-wachtwoord-',
    ],
    [
      'POST /api/me/password with a field too many',
      'password',
      { current: password, next: newPassword, confirm: 'herhaal-mij-nu' },
      'herhaal-mij-nu',
    ],
    ['POST /api/me/password without a new password', 'password', { current: password }, password],
    [
      'POST /api/me/reconfirm with a code that is not a text',
      'reconfirm',
      { code: 246810 },
      '246810',
    ],
    [
      'POST /api/me/reconfirm with a field too many',
      'reconfirm',
      { code: '246810', remember: 'onthoud-mij' },
      'onthoud-mij',
    ],
    ['POST /api/me/reconfirm with a body that is not JSON', 'reconfirm', 'code=135791', '135791'],
  ] as const)(
    'answers %s invalid_input, changing and counting nothing, and neither repeats nor logs what was typed',
    async (_what, route, body, typed) => {
      const clock = testClock(moment);
      const { first, cookie } = await signedIn(clock, 'owner');
      const routes = await setUp(clock);
      const before = await stateOf(first);

      const response = await routes[route](cookie, body);

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
      expect(await stateOf(first)).toEqual(before);
      expect(`${answer}\n${JSON.stringify(routes.capture.entries)}`).not.toContain(typed);
    },
  );

  it('writes no password, code, secret, address or name to the log, after wrong and right answers on both routes', async () => {
    const clock = testClock(moment);
    const { account, cookie } = await signedIn(clock, 'owner');
    const recovery = await makeRecoveryCode(account);
    const routes = await setUp(clock);
    const rightCode = codeFor(confirmedSecondStep.secret, moment);

    await routes.password(cookie, { current: wrongPassword, next: newPassword });
    await routes.password(cookie, { current: password, next: newPassword });
    await routes.reconfirm(cookie, { code: wrongCode });
    await routes.reconfirm(cookie, { code: recovery.code });
    await routes.reconfirm(cookie, { code: rightCode });

    const logged = JSON.stringify(routes.capture.entries);
    for (const value of [
      password,
      wrongPassword,
      newPassword,
      wrongCode,
      rightCode,
      recovery.code,
      confirmedSecondStep.secret,
      account.email,
      account.name,
    ]) {
      expect(logged).not.toContain(value);
    }
  });
});
