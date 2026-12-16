import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  secondStepResponseSchema,
  signInResponseSchema,
} from '@herstelcoach/shared';
import { verify as argon2Verify } from '@node-rs/argon2';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  type AccountOptions,
  makeAccount,
  makeRecoveryCode,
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
import { cookieTokenOf, errorCodeOf } from '../../test-support/responses.ts';
import { pendingInTwoOrganisations, signInAs } from '../../test-support/sign-in.ts';
import { tokenHash } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import { type Background, createBackground } from '../background.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { createIdentity } from '../db/identity.ts';
import { NotSignedInError } from '../errors.ts';
import type { HandlerSettings, RouteDependencies } from '../http/routes.ts';
import type { Log } from '../log.ts';
import { fileMailer } from '../mail/mailer.ts';
import { newRecoveryCode } from './hashing.ts';
import { passwordSlots } from './passwords.ts';
import { encryptSecret } from './second-step-secret.ts';
import { completeSecondStep } from './sign-in.service.ts';

// The library's own check, counted: which stored hash each sign-in checked, and how often.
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
const password = 'paars-konijn-zingt-41';
const wrongPassword = 'groen-paard-danst-17';
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const confirmedSecondStep = {
  // 20 bytes: the library that makes the codes refuses a secret of fewer than 16.
  secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  confirmedAt: new Date('2026-12-01T09:00:00.000Z'),
};

const directories: string[] = [];

beforeEach(() => {
  vi.mocked(argon2Verify).mockClear();
});

afterEach(async () => {
  await closeImpatientAttemptStores();
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function temporaryDirectory(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sign-in-test-'));
  directories.push(dir);
  return dir;
}

type Parts = Partial<Pick<RouteDependencies, 'db' | 'identity' | 'attempts' | 'mailer'>> & {
  readonly background?: (log: Log) => Background;
};

/** The app on this worker's database, with a real attempt store, file mailer and queue. */
async function setUp(clock: TestClock, parts: Parts = {}) {
  const capture = captureLog();
  const outbox = await temporaryDirectory();
  const { background, ...rest } = parts;
  const deps = testDependencies({
    config,
    db: workerDatabase(),
    log: capture.log,
    clock,
    identity: createIdentity(workerAppPool()),
    attempts: createAttemptStore(workerAppPool()),
    mailer: fileMailer(outbox, capture.log),
    ...(background === undefined ? {} : { background: background(capture.log) }),
    ...rest,
  });
  const { app } = buildApp(deps);
  return {
    capture,
    deps,
    outbox,
    signIn: async (body: unknown, cookie?: string, headers: Record<string, string> = fromOwnApp) =>
      app.request('/api/auth/sign-in', {
        method: 'POST',
        headers: { ...headers, ...(cookie === undefined ? {} : { Cookie: cookie }) },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    session: (cookie: string) => app.request('/api/auth/session', { headers: { Cookie: cookie } }),
    secondStep: async (cookie: string, body: unknown, path = '/api/auth/second-step') =>
      app.request(path, {
        method: 'POST',
        headers: { ...fromOwnApp, Cookie: cookie },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
  };
}

async function nextOf(response: Response): Promise<string> {
  return signInResponseSchema.parse(await response.json()).next;
}

/** The failed attempts counted for `email`, in whatever spelling, under the test's key. */
const attemptsOf = (email: string) => attemptsFor(email, config.addressHashKey);

/** Signs in with a wrong password `times` times, the clock a millisecond on after each. */
async function failTimes(
  routes: Awaited<ReturnType<typeof setUp>>,
  clock: TestClock,
  email: string,
  times: number,
) {
  for (let attempt = 0; attempt < times; attempt += 1) {
    const response = await routes.signIn({ email, password: wrongPassword });
    expect(await errorCodeOf(response)).toBe('sign_in_failed');
    clock.advance(1);
  }
}

/** Every session and setup link of an organisation, as the owner sees them. */
async function rowsOf(organisation: Organisation) {
  return {
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/** An active account of the first of two organisations, with the test's password. */
async function personWith(fields: AccountOptions = {}) {
  const [first, second] = await twoOrganisations();
  const account = await makeAccount(first, {
    email: 'kim@example.test',
    name: 'Kim Proef',
    language: 'en',
    password,
    ...fields,
  });
  return { first, second, account };
}

describe('POST /api/auth/sign-in, with a correct password', () => {
  it("gives a client a full session and its cookie, and removes the address's failed attempts", async () => {
    const { first, second, account } = await personWith({ role: 'client' });
    await signInAs(second, 'client', { clock: testClock(moment) });
    const before = await rowsOf(second);
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await failTimes(routes, clock, account.email, 2);
    expect(await attemptsOf(account.email)).toHaveLength(2);

    const response = await routes.signIn({ email: account.email, password });

    expect(response.status).toBe(200);
    expect(await nextOf(response)).toBe('home');
    const token = cookieTokenOf(response);
    expect(response.headers.get('Set-Cookie')).toBe(
      `__Host-session=${token}; Max-Age=7776000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        account_id: account.id,
        kind: 'full',
        token_hash: tokenHash(token),
        expires_at: new Date('2027-03-11T09:00:00.002Z'),
        second_step_at: null,
      }),
    ]);
    expect(await attemptsOf(account.email)).toEqual([]);
    expect(await rowsOf(second)).toEqual(before);
    expect(await (await routes.session(`__Host-session=${token}`)).json()).toEqual({
      kind: 'full',
    });
  });

  it('gives a practitioner with a confirmed second step a second-step session of 10 minutes, and keeps the earlier failures', async () => {
    const { first, account } = await personWith({
      role: 'practitioner',
      secondStep: confirmedSecondStep,
    });
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await failTimes(routes, clock, account.email, 2);
    const failures = await attemptsOf(account.email);

    const response = await routes.signIn({ email: account.email, password });

    expect(response.status).toBe(200);
    expect(await nextOf(response)).toBe('second-step');
    const token = cookieTokenOf(response);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        account_id: account.id,
        kind: 'second_step',
        token_hash: tokenHash(token),
        expires_at: new Date(moment.getTime() + 2 + 10 * minute),
      }),
    ]);
    expect(await attemptsOf(account.email)).toEqual(failures);
  });

  it('gives a practitioner without a confirmed second step no session, stores a link of one hour, and queues its email', async () => {
    const { first, account } = await personWith({ role: 'practitioner' });
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await failTimes(routes, clock, account.email, 2);
    const failures = await attemptsOf(account.email);

    const response = await routes.signIn({ email: account.email, password });
    await routes.deps.background.drain();

    expect(response.status).toBe(200);
    expect(await nextOf(response)).toBe('setup-link-sent');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await ownerRows('sessions', first)).toEqual([]);
    const sentAt = new Date(moment.getTime() + 2);
    const [link, ...more] = await ownerRows('second_step_links', first);
    expect(more).toEqual([]);
    expect(link).toMatchObject({
      account_id: account.id,
      created_at: sentAt,
      expires_at: new Date(sentAt.getTime() + 60 * minute),
      used_at: null,
      ended_at: null,
    });
    const emails = await readOutbox(routes.outbox);
    expect(emails).toEqual([
      expect.objectContaining({
        to: 'kim@example.test',
        toName: 'Kim Proef',
        template: 'second-step-setup',
        language: 'en',
      }),
    ]);
    const [email] = emails;
    const linkMatch = /^http:\/\/localhost:5173\/setup-link#([A-Za-z0-9_-]{43})$/.exec(
      email?.link ?? '',
    );
    expect(tokenHash(linkMatch?.[1] ?? '')).toEqual(link?.token_hash);
    expect(email?.text).toContain(email?.link);
    expect(email?.text).toContain('The link works once, for one hour.');
    expect(await attemptsOf(account.email)).toEqual(failures);
    expect(routes.capture.entries.map((entry) => entry.event)).not.toContain(
      'background job failed',
    );
  });

  it('sends no second link for a sign-in 5 minutes less a millisecond after the first, and one at 5 minutes', async () => {
    const { first, account } = await personWith({ role: 'practitioner' });
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await routes.signIn({ email: account.email, password });

    clock.advance(5 * minute - 1);
    const tooSoon = await routes.signIn({ email: account.email, password });
    await routes.deps.background.drain();

    expect(await nextOf(tooSoon)).toBe('setup-link-sent');
    expect(await ownerRows('second_step_links', first)).toHaveLength(1);
    expect(await readOutbox(routes.outbox)).toHaveLength(1);

    clock.advance(1);
    const again = await routes.signIn({ email: account.email, password });
    await routes.deps.background.drain();

    expect(await nextOf(again)).toBe('setup-link-sent');
    // The second link ends the first: one link at a time can be opened.
    const links = await ownerRows('second_step_links', first);
    expect(links.map((link) => link.ended_at).sort()).toEqual(
      [null, new Date(moment.getTime() + 5 * minute)].sort(),
    );
    expect(await readOutbox(routes.outbox)).toHaveLength(2);
  });

  it('reaches the same account for the address in capitals with spaces around it', async () => {
    const { account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment));

    const response = await routes.signIn({ email: '  KIM@Example.TEST ', password });

    expect(await nextOf(response)).toBe('home');
    expect(account.email).toBe('kim@example.test');
  });

  it.each([
    [
      'deactivated',
      "update accounts set state = 'deactivated' where id = $1",
      { role: 'client' },
      401,
    ],
    [
      'given a confirmed second step',
      "update accounts set second_step_secret = '\\x00', second_step_key_id = 'k', second_step_confirmed_at = '2026-12-11T08:59:00Z' where id = $1",
      { role: 'practitioner' },
      200,
    ],
  ] as const)(
    'judges the account as it stands once its row is locked: an account %s after its password was checked',
    async (_change, statement, fields, status) => {
      const { first, account } = await personWith(fields);
      const routes = await setUp(testClock(moment));
      const elsewhere = await workerOwnerPool().connect();
      let settled = false;
      let response: Response;
      try {
        await elsewhere.query('begin');
        await elsewhere.query('select id from accounts where id = $1 for update', [account.id]);

        const signingIn = routes.signIn({ email: account.email, password }).finally(() => {
          settled = true;
        });
        // The password was checked; the sign-in now waits for the account's row.
        await untilALockIsAwaited(() => settled);
        await elsewhere.query(statement, [account.id]);
        await elsewhere.query('commit');
        response = await signingIn;
      } finally {
        await elsewhere.query('rollback');
        elsewhere.release();
      }

      expect(response.status).toBe(status);
      const sessions = await ownerRows('sessions', first);
      if (status === 401) {
        expect(await errorCodeOf(response)).toBe('sign_in_failed');
        expect(response.headers.get('Set-Cookie')).toBeNull();
        expect(sessions).toEqual([]);
      } else {
        // Confirmed while the sign-in waited: a second-step session, and no setup link.
        expect(await nextOf(response)).toBe('second-step');
        expect(sessions).toEqual([expect.objectContaining({ kind: 'second_step' })]);
        expect(await ownerRows('second_step_links', first)).toEqual([]);
      }
    },
  );

  it('answers sign_in_failed and makes no session when the password changes after it was checked and before the account is locked', async () => {
    const { first, account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment));
    const elsewhere = await workerOwnerPool().connect();
    let settled = false;
    try {
      await elsewhere.query('begin');
      await elsewhere.query('select id from accounts where id = $1 for update', [account.id]);

      const signingIn = routes.signIn({ email: account.email, password }).finally(() => {
        settled = true;
      });
      // The password was checked; the sign-in now waits for the account's row.
      await untilALockIsAwaited(() => settled);
      await elsewhere.query(
        "update accounts set password_hash = '$argon2id$changed' where id = $1",
        [account.id],
      );
      await elsewhere.query('commit');

      const response = await signingIn;
      expect(response.status).toBe(401);
      expect(await errorCodeOf(response)).toBe('sign_in_failed');
      expect(response.headers.get('Set-Cookie')).toBeNull();
    } finally {
      await elsewhere.query('rollback');
      elsewhere.release();
    }
    expect(await ownerRows('sessions', first)).toEqual([]);
  });
});

describe("POST /api/auth/sign-in, and the session the request's cookie names", () => {
  it("ends that session — another account's, in another organisation — in its own organisation, and gives the new one", async () => {
    const { first, second, account } = await personWith({ role: 'client' });
    const clock = testClock(moment);
    const earlier = await signInAs(second, 'practitioner', { clock });
    clock.advance(minute);
    const routes = await setUp(clock);

    const response = await routes.signIn({ email: account.email, password }, earlier.cookie);

    expect(await nextOf(response)).toBe('home');
    expect(await ownerRows('sessions', second)).toEqual([
      expect.objectContaining({
        id: earlier.session.id,
        ended_at: new Date(moment.getTime() + minute),
      }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({ token_hash: tokenHash(cookieTokenOf(response)), ended_at: null }),
    ]);
  });

  it.each([
    ['a wrong password', { email: 'kim@example.test', password: wrongPassword }],
    ['an unknown address', { email: 'nobody@example.test', password }],
  ])('ends nothing for %s', async (_what, body) => {
    const { second } = await personWith({ role: 'client' });
    const clock = testClock(moment);
    const earlier = await signInAs(second, 'client', { clock });
    const routes = await setUp(clock);

    const response = await routes.signIn(body, earlier.cookie);

    expect(await errorCodeOf(response)).toBe('sign_in_failed');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await ownerRows('sessions', second)).toEqual([
      expect.objectContaining({ id: earlier.session.id, ended_at: null }),
    ]);
  });

  it('answers a general error, sets no cookie, makes no session and leaves the old one when ending it fails', async () => {
    const { first, second, account } = await personWith({ role: 'client' });
    const clock = testClock(moment);
    const earlier = await signInAs(second, 'client', { clock });
    const routes = await setUp(clock, { db: impatientDatabase() });
    // Another transaction holds the old session's account, so ending that session gives up.
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('select id from accounts where id = $1 for update', [earlier.account.id]);

      const response = await routes.signIn({ email: account.email, password }, earlier.cookie);

      expect(response.status).toBe(500);
      expect(await errorCodeOf(response)).toBe('unexpected');
      expect(response.headers.get('Set-Cookie')).toBeNull();
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(await ownerRows('sessions', first)).toEqual([]);
    expect((await routes.session(earlier.cookie)).status).toBe(200);
    expect(routes.capture.entries).toContainEqual(
      expect.objectContaining({ error: 'DrizzleQueryError', code: '55P03' }),
    );
  });

  it('sets no cookie and keeps no session when something fails after the session was made', async () => {
    const { first, account } = await personWith({ role: 'client' });
    // The real database, failing a statement inside the transaction after the session's insert.
    const failingLast = failingLastDatabase();
    const routes = await setUp(testClock(moment), { db: failingLast });

    const response = await routes.signIn({ email: account.email, password });

    expect(response.status).toBe(500);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await ownerRows('sessions', first)).toEqual([]);
  });
});

describe('POST /api/auth/sign-in, answered the same way', () => {
  const cases = [
    ['an unknown address', {}, 'nobody@example.test', password],
    ['an address that is not a possible one', {}, 'not an address at all', password],
    ['an invited account', { state: 'invited' }, 'kim@example.test', password],
    ['a withdrawn account', { state: 'withdrawn' }, 'kim@example.test', password],
    ['a deactivated account', { state: 'deactivated' }, 'kim@example.test', password],
  ] as const;

  /** What a client sees of an answer: status, body and every header but the request id. */
  async function seen(response: Response) {
    const headers = [...response.headers].filter(([name]) => name !== 'x-request-id');
    return { status: response.status, body: await response.text(), headers };
  }

  it.each(cases)(
    'answers %s as a wrong password, counts one attempt against the address typed, and checks the dummy hash',
    async (_what, fields, email, given) => {
      const { first, account } = await personWith({ role: 'practitioner', ...fields });
      await makeAccount(first, { email: 'other@example.test', password });
      const routes = await setUp(testClock(moment));
      const wrong = await routes.signIn({ email: 'other@example.test', password: wrongPassword });
      vi.mocked(argon2Verify).mockClear();

      const response = await routes.signIn({ email, password: given });

      expect(await seen(response)).toEqual(await seen(wrong));
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(await attemptsOf(email)).toHaveLength(1);
      const checked = vi.mocked(argon2Verify).mock.calls;
      expect(checked).toHaveLength(1);
      expect(checked[0]?.[0]).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      expect(checked[0]?.[0]).not.toBe(account.passwordHash);
    },
  );

  it('checks the stored hash once for a wrong password', async () => {
    const { account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment));

    const response = await routes.signIn({ email: account.email, password: wrongPassword });

    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('sign_in_failed');
    expect(vi.mocked(argon2Verify).mock.calls.map((call) => call[0])).toEqual([
      account.passwordHash,
    ]);
  });
});

describe('POST /api/auth/sign-in, and the limit of five failed attempts in 15 minutes', () => {
  it.each([
    ['a known address', true],
    ['an unknown address', false],
  ])(
    'refuses the sixth attempt for %s as too_many_attempts, before any lookup or check, and records nothing for it',
    async (_what, known) => {
      if (known) {
        await personWith({ role: 'client' });
      }
      const clock = testClock(moment);
      const routes = await setUp(clock);
      const lookups = vi.spyOn(routes.deps.identity, 'accountByEmail');
      // Five failures in several spellings of one address, all counted as one.
      await failTimes(routes, clock, 'kim@example.test', 3);
      await failTimes(routes, clock, 'KIM@example.test', 1);
      await failTimes(routes, clock, ' kim@Example.test ', 1);
      expect(await attemptsOf('kim@example.test')).toHaveLength(5);
      lookups.mockClear();
      vi.mocked(argon2Verify).mockClear();

      const sixth = await routes.signIn({ email: 'kim@example.test', password });

      expect(sixth.status).toBe(429);
      expect(await errorCodeOf(sixth)).toBe('too_many_attempts');
      expect(lookups).not.toHaveBeenCalled();
      expect(argon2Verify).not.toHaveBeenCalled();
      expect(await attemptsOf('kim@example.test')).toHaveLength(5);
    },
  );

  it('counts an attempt until it is 15 minutes old: refused 15 minutes less a millisecond after the first, answered at 15 minutes', async () => {
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await failTimes(routes, clock, 'kim@example.test', 5);

    clock.advance(15 * minute - 1 - 5);
    expect(
      await errorCodeOf(
        await routes.signIn({ email: 'kim@example.test', password: wrongPassword }),
      ),
    ).toBe('too_many_attempts');

    clock.advance(1);
    expect(
      await errorCodeOf(
        await routes.signIn({ email: 'kim@example.test', password: wrongPassword }),
      ),
    ).toBe('sign_in_failed');
  });
});

describe('POST /api/auth/sign-in, and the password slots', () => {
  it('answers four sign-ins sent at once: each checks its password inside the one slot it holds', async () => {
    const { account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment));

    const responses = await Promise.all([
      routes.signIn({ email: account.email, password }),
      routes.signIn({ email: account.email, password: wrongPassword }),
      routes.signIn({ email: 'nobody@example.test', password }),
      routes.signIn({ email: account.email, password }),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 401, 401, 200]);
    expect(passwordSlots.inUse).toBe(0);
  });

  it('answers too_many_attempts and records nothing when no slot frees within 2 seconds', async () => {
    const { account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment));
    const lookups = vi.spyOn(routes.deps.identity, 'accountByEmail');
    let free = (): void => {};
    const held = new Promise<void>((resolve) => {
      free = resolve;
    });
    const holders = Array.from({ length: 4 }, () => passwordSlots.run(() => held));
    try {
      const response = await routes.signIn({ email: account.email, password });

      expect(response.status).toBe(429);
      expect(await errorCodeOf(response)).toBe('too_many_attempts');
      expect(await attemptsOf(account.email)).toEqual([]);
      expect(lookups).not.toHaveBeenCalled();
    } finally {
      free();
      await Promise.all(holders);
    }
  });
});

describe('POST /api/auth/sign-in, when the attempt store fails', () => {
  /** Holds the attempts table until the returned function is called. */
  async function holdAttemptsTable(): Promise<() => Promise<void>> {
    const holder = await workerOwnerPool().connect();
    await holder.query('begin');
    await holder.query('lock table sign_in_attempts in access exclusive mode');
    return async () => {
      await holder.query('rollback');
      holder.release();
    };
  }

  it('refuses the sign-in as a general error when recording the attempt fails: no lookup, no check, no session', async () => {
    const { first, account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment), { attempts: impatientAttemptStore() });
    const lookups = vi.spyOn(routes.deps.identity, 'accountByEmail');
    const release = await holdAttemptsTable();
    try {
      const response = await routes.signIn({ email: account.email, password });

      expect(response.status).toBe(500);
      expect(await errorCodeOf(response)).toBe('unexpected');
      expect(response.headers.get('Set-Cookie')).toBeNull();
    } finally {
      await release();
    }
    expect(lookups).not.toHaveBeenCalled();
    expect(argon2Verify).not.toHaveBeenCalled();
    expect(await ownerRows('sessions', first)).toEqual([]);
    expect(routes.capture.entries).toContainEqual(
      expect.objectContaining({ error: 'DatabaseError', code: '55P03' }),
    );
  });

  it("logs a failed removal of the attempt's own row by class and code, and still signs the client in", async () => {
    const { account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment), { attempts: impatientAttemptStore() });
    let release = async (): Promise<void> => {};
    // The password check takes the attempts table for the test before it checks; the removal of
    // the attempt's row, which comes next, then gives up waiting for it.
    const realCheck = vi.mocked(argon2Verify).getMockImplementation();
    vi.mocked(argon2Verify).mockImplementationOnce(async (...args) => {
      release = await holdAttemptsTable();
      return realCheck === undefined ? false : realCheck(...args);
    });
    let response: Response;
    try {
      response = await routes.signIn({ email: account.email, password });
    } finally {
      await release();
    }

    expect(await nextOf(response)).toBe('home');
    cookieTokenOf(response);
    expect(routes.capture.entries).toContainEqual({
      event: 'sign-in attempt not forgotten',
      error: 'DatabaseError',
      code: '55P03',
    });
    expect(await attemptsOf(account.email)).toHaveLength(1);
  });

  it("logs a failed clearing of a client's address by class and code, and still signs the client in", async () => {
    const { account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment), { attempts: impatientAttemptStore() });
    const elsewhere = await workerOwnerPool().connect();
    let release = async (): Promise<void> => {};
    let settled = false;
    try {
      await elsewhere.query('begin');
      await elsewhere.query('select id from accounts where id = $1 for update', [account.id]);
      const signingIn = routes
        .signIn({ email: account.email, password: wrongPassword })
        .then(() => routes.signIn({ email: account.email, password }))
        .finally(() => {
          settled = true;
        });
      // The session waits for the account's row; the attempts table is taken before it may go on.
      await untilALockIsAwaited(() => settled);
      release = await holdAttemptsTable();
      await elsewhere.query('commit');

      const response = await signingIn;
      expect(await nextOf(response)).toBe('home');
      cookieTokenOf(response);
    } finally {
      await release();
      await elsewhere.query('rollback');
      elsewhere.release();
    }
    expect(routes.capture.entries).toContainEqual({
      event: 'sign-in attempts not cleared',
      error: 'DatabaseError',
      code: '55P03',
    });
    expect(await attemptsOf(account.email)).toHaveLength(1);
  });
});

describe('POST /api/auth/sign-in, on the request', () => {
  it.each([
    ['without a password', { email: 'kim@example.test' }],
    ['with a field too many', { email: 'kim@example.test', password, remember: true }],
    [
      'with a password longer than 128 characters',
      { email: 'kim@example.test', password: 'a'.repeat(129) },
    ],
    ['with an address that is not a text', { email: 7, password }],
    ['with a body that is not JSON', 'email=kim@example.test'],
  ])('answers invalid_input %s, before any slot or attempt', async (_what, body) => {
    await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment));

    const response = await routes.signIn(body);

    expect(response.status).toBe(400);
    const answer = await response.text();
    expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
    expect(await attemptsOf('kim@example.test')).toEqual([]);
    expect(argon2Verify).not.toHaveBeenCalled();
    // Nothing that was typed comes back or is logged.
    const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
    for (const typed of ['kim@example.test', password, 'a'.repeat(129)]) {
      expect(shown).not.toContain(typed);
    }
  });

  it('takes the address and password from the body only', async () => {
    await personWith({ role: 'client' });
    const { app } = buildApp(
      testDependencies({ config, db: workerDatabase(), log: captureLog().log }),
    );

    const response = await app.request(
      `/api/auth/sign-in?email=kim%40example.test&password=${password}`,
      { method: 'POST', headers: fromOwnApp },
    );

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('invalid_input');
  });

  it('is refused from another site, and records nothing', async () => {
    const { account } = await personWith({ role: 'client' });
    const routes = await setUp(testClock(moment));

    const response = await routes.signIn({ email: account.email, password }, undefined, {
      'Content-Type': 'application/json',
      Origin: 'https://elsewhere.example',
    });

    expect(response.status).toBe(403);
    expect(await attemptsOf(account.email)).toEqual([]);
  });

  it('writes no address, password, name or token to the log, and the queue reports no failure', async () => {
    const [first] = await twoOrganisations();
    await makeAccount(first, { role: 'client', email: 'robin@example.test', password });
    await makeAccount(first, {
      role: 'practitioner',
      email: 'kim@example.test',
      name: 'Kim Proef',
      password,
    });
    const clock = testClock(moment);
    const routes = await setUp(clock);

    const responses = [
      await routes.signIn({ email: 'robin@example.test', password: wrongPassword }),
      await routes.signIn({ email: 'robin@example.test', password }),
      await routes.signIn({ email: 'kim@example.test', password }),
      await routes.signIn({ email: 'nobody@example.test', password }),
    ];
    await routes.deps.background.drain();

    const [link] = await ownerRows('second_step_links', first);
    const emailed = (await readOutbox(routes.outbox))[0]?.link ?? '';
    expect(tokenHash(emailed.split('#')[1] ?? '')).toEqual(link?.token_hash);
    const logged = JSON.stringify(routes.capture.entries);
    for (const value of [
      'robin@example.test',
      'kim@example.test',
      'nobody@example.test',
      'Kim Proef',
      password,
      wrongPassword,
      cookieTokenOf(responses[1] as Response),
      emailed.split('#')[1] ?? 'no link was sent',
    ]) {
      expect(logged).not.toContain(value);
    }
    const events = routes.capture.entries.map((entry) => entry.event);
    expect(events).not.toContain('background job failed');
    expect(events).not.toContain('background job dropped');
  });
});

describe('POST /api/auth/sign-in, when the setup link email is not sent', () => {
  it('keeps the link stored when the send fails, and the mailer logs it by class', async () => {
    const { first, account } = await personWith({ role: 'practitioner' });
    const notADirectory = join(await temporaryDirectory(), 'a-file');
    await writeFile(notADirectory, '');
    const capture = captureLog();
    const routes = await setUp(testClock(moment), {
      mailer: fileMailer(join(notADirectory, 'outbox'), capture.log),
    });

    const response = await routes.signIn({ email: account.email, password });
    await routes.deps.background.drain();

    expect(await nextOf(response)).toBe('setup-link-sent');
    expect(await ownerRows('second_step_links', first)).toHaveLength(1);
    expect(capture.entries).toEqual([
      { event: 'email not sent', template: 'second-step-setup', error: 'Error', code: 'ENOTDIR' },
    ]);
    expect(routes.capture.entries.map((entry) => entry.event)).not.toContain(
      'background job failed',
    );
  });

  it('drops the email of a full queue and logs it by kind; the link is stored, and a sign-in 5 minutes on sends a new one', async () => {
    const { first, account } = await personWith({ role: 'practitioner' });
    const clock = testClock(moment);
    const full = await setUp(clock, {
      background: (log) => createBackground({ concurrency: 0, maxQueued: 0, log }),
    });

    const response = await full.signIn({ email: account.email, password });

    expect(await nextOf(response)).toBe('setup-link-sent');
    expect(full.capture.entries).toContainEqual({
      event: 'background job dropped',
      kind: 'second-step-setup-link',
    });
    expect(await ownerRows('second_step_links', first)).toHaveLength(1);
    expect(await readOutbox(full.outbox)).toEqual([]);

    clock.advance(5 * minute);
    const routes = await setUp(clock);
    await routes.signIn({ email: account.email, password });
    await routes.deps.background.drain();

    expect(await readOutbox(routes.outbox)).toHaveLength(1);
  });
});

const step = 30_000;
const stepOf = (time: Date): number => Math.floor(time.getTime() / step);

/** The account's last accepted step, as the owner sees it. */
async function lastStepOf(accountId: string): Promise<number | null> {
  const { rows } = await workerOwnerPool().query<{ step: number | null }>(
    'select second_step_last_counter as step from accounts where id = $1',
    [accountId],
  );
  return rows[0]?.step ?? null;
}

/**
 * A practitioner with a confirmed second step (`confirmedSecondStep.secret`) and a second-step
 * session, in the first of two organisations; the second has one of its own.
 */
function atSecondStep(clock: TestClock, fields: AccountOptions = {}) {
  return pendingInTwoOrganisations(
    clock,
    'second_step',
    { email: 'kim@example.test', name: 'Kim Proef', secondStep: confirmedSecondStep, ...fields },
    { secondStep: confirmedSecondStep },
  );
}

/** Every session and recovery code of an organisation, and its accounts, as the owner sees them. */
async function stateOf(organisation: Organisation) {
  return {
    accounts: await ownerRows('accounts', organisation),
    recovery_codes: await ownerRows('recovery_codes', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

describe('POST /api/auth/second-step, with a right code', () => {
  it("turns a current authenticator code into a full session recording the code's time, ends the second-step session, clears the address's attempts, and sets the cookie", async () => {
    const clock = testClock(moment);
    const { first, second, signedIn, account } = await atSecondStep(clock);
    const routes = await setUp(clock);
    await failTimes(routes, clock, account.email, 2);
    const before = await stateOf(second);
    const now = clock.now();

    const response = await routes.secondStep(signedIn.cookie, {
      code: codeFor(confirmedSecondStep.secret, now),
    });

    expect(response.status).toBe(200);
    expect(secondStepResponseSchema.parse(await response.json())).toEqual({ next: 'home' });
    const token = cookieTokenOf(response);
    expect(response.headers.get('Set-Cookie')).toBe(
      `__Host-session=${token}; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
    const sessions = await ownerRows('sessions', first);
    expect(sessions).toHaveLength(2);
    expect(sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: signedIn.session.id, kind: 'second_step', ended_at: now }),
        expect.objectContaining({
          account_id: account.id,
          kind: 'full',
          token_hash: tokenHash(token),
          expires_at: new Date(now.getTime() + 30 * 24 * 60 * minute),
          ended_at: null,
          second_step_at: now,
        }),
      ]),
    );
    expect(await lastStepOf(account.id)).toBe(stepOf(now));
    expect(await attemptsOf(account.email)).toEqual([]);
    expect(await stateOf(second)).toEqual(before);
    expect(await (await routes.session(`__Host-session=${token}`)).json()).toEqual({
      kind: 'full',
    });
    expect((await routes.session(signedIn.cookie)).status).toBe(401);
  });

  it.each([
    ['the step before', -step],
    ['the step after', step],
  ])('accepts a code of %s', async (_which, offset) => {
    const clock = testClock(moment);
    const { signedIn, account } = await atSecondStep(clock);
    const routes = await setUp(clock);
    const codeTime = new Date(moment.getTime() + offset);

    const response = await routes.secondStep(signedIn.cookie, {
      code: codeFor(confirmedSecondStep.secret, codeTime),
    });

    expect(response.status).toBe(200);
    expect(await lastStepOf(account.id)).toBe(stepOf(codeTime));
  });

  it('accepts a code typed with a space between its groups', async () => {
    const clock = testClock(moment);
    const { signedIn } = await atSecondStep(clock);
    const routes = await setUp(clock);
    const code = codeFor(confirmedSecondStep.secret, moment);

    const response = await routes.secondStep(signedIn.cookie, {
      code: `${code.slice(0, 3)} ${code.slice(3)}`,
    });

    expect(response.status).toBe(200);
  });

  it("turns an unused recovery code, typed in lower case with the screen's separators, into a full session with no time, and uses it", async () => {
    const clock = testClock(moment);
    const { first, signedIn, account } = await atSecondStep(clock);
    const recovery = await makeRecoveryCode(account, { code: 'ABCDEFGHJKMNPQRS' });
    const routes = await setUp(clock);

    const response = await routes.secondStep(signedIn.cookie, { code: 'abcd-efgh jkmn-pqrs' });

    expect(response.status).toBe(200);
    const token = cookieTokenOf(response);
    expect(await ownerRows('sessions', first)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: signedIn.session.id, ended_at: moment }),
        expect.objectContaining({
          kind: 'full',
          token_hash: tokenHash(token),
          second_step_at: null,
        }),
      ]),
    );
    expect(await ownerRows('recovery_codes', first)).toEqual([
      expect.objectContaining({ id: recovery.id, used_at: moment }),
    ]);
    expect(await lastStepOf(account.id)).toBeNull();
    expect(await attemptsOf(account.email)).toEqual([]);
  });
});

describe('POST /api/auth/second-step, a code accepted once', () => {
  it.each([
    ['an authenticator code', 'authenticator'],
    ['a recovery code', 'recovery'],
  ] as const)(
    'refuses %s sent a second time, from another second-step session, as code_not_accepted, and counts it',
    async (_what, kind) => {
      const clock = testClock(moment);
      const { first, signedIn, account } = await atSecondStep(clock);
      const recovery = await makeRecoveryCode(account);
      const code =
        kind === 'authenticator' ? codeFor(confirmedSecondStep.secret, moment) : recovery.code;
      const again = await makeSession(account, {
        kind: 'second_step',
        expiresAt: new Date(moment.getTime() + 10 * minute),
      });
      const routes = await setUp(clock);
      expect((await routes.secondStep(signedIn.cookie, { code })).status).toBe(200);
      const after = await stateOf(first);

      const response = await routes.secondStep(`__Host-session=${again.token}`, { code });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('code_not_accepted');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(await stateOf(first)).toEqual(after);
      expect(await attemptsOf(account.email)).toHaveLength(1);
    },
  );

  it('accepts a code sent by two requests at once for one of them: one full session, the other code_not_accepted', async () => {
    const clock = testClock(moment);
    const { first, signedIn, account } = await atSecondStep(clock);
    const again = await makeSession(account, {
      kind: 'second_step',
      expiresAt: new Date(moment.getTime() + 10 * minute),
    });
    const routes = await setUp(clock);
    const code = codeFor(confirmedSecondStep.secret, moment);

    // Both have recorded their attempt and wait for the account's row before either goes on.
    const responses = await whileAccountRowIsHeld(account.id, [
      () => routes.secondStep(signedIn.cookie, { code }),
      () => routes.secondStep(`__Host-session=${again.token}`, { code }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
    const refused = responses.find((response) => response.status === 400);
    expect(await errorCodeOf(refused as Response)).toBe('code_not_accepted');
    const full = (await ownerRows('sessions', first)).filter((row) => row.kind === 'full');
    expect(full).toHaveLength(1);
    expect(await lastStepOf(account.id)).toBe(stepOf(moment));
  });
});

describe('POST /api/auth/second-step, with a wrong code', () => {
  it.each([
    [
      'a code two steps before',
      codeFor(confirmedSecondStep.secret, new Date(moment.getTime() - 2 * step)),
    ],
    [
      'a code two steps after',
      codeFor(confirmedSecondStep.secret, new Date(moment.getTime() + 2 * step)),
    ],
    ['a recovery code the account does not have', newRecoveryCode()],
    ['a text that is neither kind of code', '12345'],
    ['a text longer than any code', '1'.repeat(65)],
  ])(
    'answers %s with code_not_accepted, counts one attempt, and changes nothing',
    async (_what, code) => {
      const clock = testClock(moment);
      const { first, signedIn, account } = await atSecondStep(clock);
      await makeRecoveryCode(account);
      const routes = await setUp(clock);
      const before = await stateOf(first);

      const response = await routes.secondStep(signedIn.cookie, { code });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('code_not_accepted');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(await stateOf(first)).toEqual(before);
      expect(await attemptsOf(account.email)).toHaveLength(1);
      expect((await routes.session(signedIn.cookie)).status).toBe(200);
    },
  );

  it('logs a clock that is behind the last accepted step as one fixed line, and refuses the code', async () => {
    const clock = testClock(moment);
    const { signedIn } = await atSecondStep(clock, {
      secondStep: { ...confirmedSecondStep, lastStep: stepOf(moment) + 2 },
    });
    const routes = await setUp(clock);

    const response = await routes.secondStep(signedIn.cookie, {
      code: codeFor(confirmedSecondStep.secret, moment),
    });

    expect(await errorCodeOf(response)).toBe('code_not_accepted');
    expect(routes.capture.entries).toContainEqual({ event: 'second-step clock behind' });
  });

  it.each([
    [
      'a secret encrypted for another account',
      () => encryptSecret(confirmedSecondStep.secret, config.secondStepKey.key, randomUUID()),
      LOCAL_SECOND_STEP_KEY_ID,
      { event: 'second-step code not checked', error: 'Error' },
    ],
    [
      'a key id no key has',
      () => encryptSecret(confirmedSecondStep.secret, config.secondStepKey.key, randomUUID()),
      'retired-1',
      { event: 'second-step key not found' },
    ],
  ])(
    'refuses a right code against %s, and logs one fixed line',
    async (_what, stored, keyId, line) => {
      const clock = testClock(moment);
      const { signedIn, account } = await atSecondStep(clock, {
        secondStep: undefined,
        secondStepSecret: stored(),
        secondStepKeyId: keyId,
        secondStepConfirmedAt: confirmedSecondStep.confirmedAt,
      });
      const routes = await setUp(clock);

      const response = await routes.secondStep(signedIn.cookie, {
        code: codeFor(confirmedSecondStep.secret, moment),
      });

      expect(await errorCodeOf(response)).toBe('code_not_accepted');
      expect(routes.capture.entries).toContainEqual(line);
      expect(await attemptsOf(account.email)).toHaveLength(1);
    },
  );
});

describe('POST /api/auth/second-step, and the limit of five failed attempts in 15 minutes', () => {
  it.each([
    ['five wrong codes', 0, 5],
    ['three wrong passwords and two wrong codes', 3, 2],
  ])(
    'refuses the sixth attempt after %s as too_many_attempts, a right code too, checking and recording nothing',
    async (_what, passwords, codes) => {
      const clock = testClock(moment);
      const { first, signedIn, account } = await atSecondStep(clock);
      const routes = await setUp(clock);
      await failTimes(routes, clock, account.email, passwords);
      for (let attempt = 0; attempt < codes; attempt += 1) {
        const wrong = await routes.secondStep(signedIn.cookie, { code: '12345' });
        expect(await errorCodeOf(wrong)).toBe('code_not_accepted');
      }
      expect(await attemptsOf(account.email)).toHaveLength(5);
      const before = await stateOf(first);

      const sixth = await routes.secondStep(signedIn.cookie, {
        code: codeFor(confirmedSecondStep.secret, clock.now()),
      });

      expect(sixth.status).toBe(429);
      const answer = errorEnvelopeSchema.parse(await sixth.json()).error;
      expect(answer).toEqual({
        code: 'too_many_attempts',
        message: 'Too many attempts. Try again later.',
      });
      expect(await stateOf(first)).toEqual(before);
      expect(await attemptsOf(account.email)).toHaveLength(5);
    },
  );

  it("counts against the session's own address, whatever another address the request names", async () => {
    const clock = testClock(moment);
    const { signedIn, account } = await atSecondStep(clock);
    const routes = await setUp(clock);

    const response = await routes.secondStep(
      signedIn.cookie,
      { code: '12345' },
      '/api/auth/second-step?email=robin%40example.test',
    );

    expect(await errorCodeOf(response)).toBe('code_not_accepted');
    expect(await attemptsOf(account.email)).toHaveLength(1);
    expect(await attemptsOf('robin@example.test')).toEqual([]);
  });

  it("takes no password slot: with every slot held, a code is checked, and a burst for one address leaves another address's code answered", async () => {
    const clock = testClock(moment);
    const { signedIn } = await atSecondStep(clock);
    const [elsewhere] = await twoOrganisations();
    const other = await signInAs(elsewhere, 'practitioner', {
      clock,
      kind: 'second_step',
      account: { email: 'robin@example.test', secondStep: confirmedSecondStep },
    });
    const routes = await setUp(clock);
    let free = (): void => {};
    const held = new Promise<void>((resolve) => {
      free = resolve;
    });
    const holders = Array.from({ length: 4 }, () => passwordSlots.run(() => held));
    try {
      const burst = Array.from({ length: 6 }, () =>
        routes.secondStep(signedIn.cookie, { code: '12345' }),
      );
      const answered = routes.secondStep(other.cookie, {
        code: codeFor(confirmedSecondStep.secret, moment),
      });

      const statuses = (await Promise.all(burst)).map((response) => response.status).sort();
      expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
      expect((await answered).status).toBe(200);
    } finally {
      free();
      await Promise.all(holders);
    }
  });
});

describe('POST /api/auth/second-step, when the account or the session changes meanwhile', () => {
  it.each([
    ['the account is deactivated', "update accounts set state = 'deactivated' where id = $1"],
    [
      'its second step is reset',
      'update accounts set second_step_secret = null, second_step_key_id = null, second_step_confirmed_at = null, second_step_last_counter = null where id = $1',
    ],
    [
      'the second-step session ends',
      "update sessions set ended_at = '2026-12-11T09:00:00Z' where account_id = $1",
    ],
  ])(
    "answers not_signed_in, accepting no code and making no session, when %s while the request waits for the account's row",
    async (_what, statement) => {
      const clock = testClock(moment);
      const { first, signedIn, account } = await atSecondStep(clock);
      const routes = await setUp(clock);
      const code = codeFor(confirmedSecondStep.secret, moment);

      // The attempt is recorded; the request waits for the account's row while it changes.
      const [response] = await whileAccountRowIsHeld(
        account.id,
        [() => routes.secondStep(signedIn.cookie, { code })],
        (holder) => holder.query(statement, [account.id]),
      );

      expect(response.status).toBe(401);
      expect(await errorCodeOf(response)).toBe('not_signed_in');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      const sessions = await ownerRows('sessions', first);
      expect(sessions.filter((row) => row.kind === 'full')).toEqual([]);
      expect(sessions).toEqual([expect.objectContaining({ id: signedIn.session.id })]);
      expect(await lastStepOf(account.id)).toBeNull();
      expect(await attemptsOf(account.email)).toHaveLength(1);
    },
  );

  it('answers a general error, checking no code, when recording the attempt fails', async () => {
    const clock = testClock(moment);
    const { first, signedIn, account } = await atSecondStep(clock);
    const recovery = await makeRecoveryCode(account);
    const routes = await setUp(clock, { attempts: impatientAttemptStore() });
    const before = await stateOf(first);
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('lock table sign_in_attempts in access exclusive mode');

      const response = await routes.secondStep(signedIn.cookie, { code: recovery.code });

      expect(response.status).toBe(500);
      expect(await errorCodeOf(response)).toBe('unexpected');
      expect(response.headers.get('Set-Cookie')).toBeNull();
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(await stateOf(first)).toEqual(before);
    expect(routes.capture.entries).toContainEqual(
      expect.objectContaining({ error: 'DatabaseError', code: '55P03' }),
    );
  });

  it('sets no cookie and keeps nothing when something fails after the full session was made', async () => {
    const clock = testClock(moment);
    const { first, signedIn } = await atSecondStep(clock);
    const routes = await setUp(clock, { db: failingLastDatabase() });
    const before = await stateOf(first);

    const response = await routes.secondStep(signedIn.cookie, {
      code: codeFor(confirmedSecondStep.secret, moment),
    });

    expect(response.status).toBe(500);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await stateOf(first)).toEqual(before);
  });

  it('logs a failed clearing of the address by class and code, and still signs the practitioner in', async () => {
    const clock = testClock(moment);
    const { signedIn, account } = await atSecondStep(clock);
    const routes = await setUp(clock, { attempts: impatientAttemptStore() });
    await failTimes(routes, clock, account.email, 1);
    const elsewhere = await workerOwnerPool().connect();
    let release = async (): Promise<void> => {};
    let settled = false;
    let response: Response;
    try {
      await elsewhere.query('begin');
      await elsewhere.query('select id from accounts where id = $1 for update', [account.id]);
      const sending = routes
        .secondStep(signedIn.cookie, { code: codeFor(confirmedSecondStep.secret, clock.now()) })
        .finally(() => {
          settled = true;
        });
      // The request waits for the account's row; the attempts table is taken before it may go on.
      await untilALockIsAwaited(() => settled);
      const holder = await workerOwnerPool().connect();
      await holder.query('begin');
      await holder.query('lock table sign_in_attempts in access exclusive mode');
      release = async () => {
        await holder.query('rollback');
        holder.release();
      };
      await elsewhere.query('commit');
      response = await sending;
    } finally {
      await release();
      await elsewhere.query('rollback');
      elsewhere.release();
    }

    expect(response.status).toBe(200);
    cookieTokenOf(response);
    expect(routes.capture.entries).toContainEqual({
      event: 'sign-in attempt not forgotten',
      error: 'DatabaseError',
      code: '55P03',
    });
    expect(routes.capture.entries).toContainEqual({
      event: 'sign-in attempts not cleared',
      error: 'DatabaseError',
      code: '55P03',
    });
    expect(await attemptsOf(account.email)).toHaveLength(2);
  });
});

describe('POST /api/auth/second-step, on the request', () => {
  it.each([
    ['without a code', {}],
    ['with a code that is not a text', { code: 246810 }],
    ['with a field too many', { code: '246810', remember: true }],
    ['with a body that is not JSON', 'code=246810'],
  ])('answers invalid_input %s, before any attempt', async (_what, body) => {
    const clock = testClock(moment);
    const { first, signedIn, account } = await atSecondStep(clock);
    const routes = await setUp(clock);
    const before = await stateOf(first);

    const response = await routes.secondStep(signedIn.cookie, body);

    expect(response.status).toBe(400);
    const answer = await response.text();
    expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
    expect(await attemptsOf(account.email)).toEqual([]);
    expect(await stateOf(first)).toEqual(before);
    // Nothing that was typed comes back or is logged.
    expect(`${answer}\n${JSON.stringify(routes.capture.entries)}`).not.toContain('246810');
  });

  it('takes the code from the body only', async () => {
    const clock = testClock(moment);
    const { signedIn, account } = await atSecondStep(clock);
    const routes = await setUp(clock);
    const code = codeFor(confirmedSecondStep.secret, moment);

    const response = await routes.secondStep(
      signedIn.cookie,
      '',
      `/api/auth/second-step?code=${code}`,
    );

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('invalid_input');
    expect(await lastStepOf(account.id)).toBeNull();
  });

  it('writes no code, recovery code, secret or address to the log', async () => {
    const clock = testClock(moment);
    const { signedIn, account } = await atSecondStep(clock);
    const recovery = await makeRecoveryCode(account);
    const again = await makeSession(account, {
      kind: 'second_step',
      expiresAt: new Date(moment.getTime() + 10 * minute),
    });
    const routes = await setUp(clock);
    const code = codeFor(confirmedSecondStep.secret, moment);
    const wrongRecovery = newRecoveryCode();

    await routes.secondStep(signedIn.cookie, { code: wrongRecovery });
    await routes.secondStep(signedIn.cookie, { code });
    await routes.secondStep(`__Host-session=${again.token}`, { code: recovery.code });

    const logged = JSON.stringify(routes.capture.entries);
    for (const value of [
      code,
      recovery.code,
      wrongRecovery,
      confirmedSecondStep.secret,
      account.email,
      account.name,
    ]) {
      expect(logged).not.toContain(value);
    }
  });
});

describe('completeSecondStep, handed a session that is not a second-step session', () => {
  it('answers not_signed_in before anything is counted or checked, a right code too', async () => {
    const clock = testClock(moment);
    const [first] = await twoOrganisations();
    const signedIn = await signInAs(first, 'practitioner', {
      clock,
      kind: 'setup',
      account: { secondStep: confirmedSecondStep },
    });
    const before = await stateOf(first);

    const refused = completeSecondStep(
      {
        db: workerDatabase(),
        attempts: createAttemptStore(workerAppPool()),
        addressHashKey: config.addressHashKey,
        secondStepKey: config.secondStepKey,
        log: captureLog().log,
      },
      {
        ...organisationSource(first),
        account: { id: signedIn.account.id, email: signedIn.account.email },
        session: {
          id: signedIn.session.id,
          kind: 'setup',
          expiresAt: signedIn.session.expiresAt,
        },
      },
      codeFor(confirmedSecondStep.secret, moment),
      clock,
    );

    await expect(refused).rejects.toBeInstanceOf(NotSignedInError);
    expect(await attemptsOf(signedIn.account.email)).toEqual([]);
    expect(await stateOf(first)).toEqual(before);
  });
});
