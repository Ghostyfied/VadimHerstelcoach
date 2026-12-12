import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorEnvelopeSchema, signInResponseSchema } from '@herstelcoach/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  attemptsFor,
  closeImpatientAttemptStores,
  impatientAttemptStore,
} from '../../test-support/attempts.ts';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  failingLastDatabase,
  ownerRows,
  whileAccountRowIsHeld,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import {
  type AccountOptions,
  makeAccount,
  makePasswordReset,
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
import { newToken, tokenHash } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import { type Background, createBackground, type Job, type JobKind } from '../background.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { createIdentity } from '../db/identity.ts';
import type { HandlerSettings, RouteDependencies } from '../http/routes.ts';
import type { Log } from '../log.ts';
import { fileMailer, type OutboxEmail } from '../mail/mailer.ts';
import { buildEmail } from '../mail/templates.ts';
import { addressHash } from './hashing.ts';
import { passwordSlots, verify } from './passwords.ts';

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  // The key the factories encrypt a second-step secret with, for the sign-in after a reset.
  secondStepKey: {
    id: LOCAL_SECOND_STEP_KEY_ID,
    key: Buffer.from(LOCAL_SECOND_STEP_KEY, 'base64'),
  },
  addressHashKey: Buffer.alloc(32, 2),
};

const moment = new Date('2026-12-11T09:00:00.000Z');
const minute = 60_000;
const hour = 60 * minute;
const earlier = new Date(moment.getTime() - 30 * minute);
const inAnHour = new Date(moment.getTime() + hour);
const oldPassword = 'groen-paard-danst-17';
const password = 'paars-konijn-zingt-41';
const otherPassword = 'blauwe-vogel-fluit-23';
const email = 'kim@example.test';
const name = 'Kim Proef';
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const confirmedSecondStep = {
  // 20 bytes: the library that makes the codes refuses a secret of fewer than 16.
  secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  confirmedAt: new Date('2026-12-01T09:00:00.000Z'),
  lastStep: 41,
};
const resetLink = /^http:\/\/localhost:5173\/reset-password#([A-Za-z0-9_-]{43})$/;

const directories: string[] = [];

afterEach(async () => {
  await closeImpatientAttemptStores();
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function temporaryDirectory(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'password-reset-test-'));
  directories.push(dir);
  return dir;
}

type Parts = Partial<Pick<RouteDependencies, 'db' | 'identity' | 'attempts' | 'mailer'>> & {
  readonly background?: (log: Log) => Background;
};

/**
 * The app on this worker's database, with real identity lookups, a real attempt store, the file
 * mailer and a real queue of the server's size, unless the test names its own parts.
 */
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
  const post =
    (path: string) =>
    async (body: unknown, headers: Record<string, string> = fromOwnApp): Promise<Response> =>
      app.request(path, {
        method: 'POST',
        headers,
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
  const request = post('/api/password-resets');
  return {
    capture,
    deps,
    outbox,
    request,
    /** Sends the request and waits for the queue to have done its work. */
    requestAndDrain: async (body: unknown) => {
      const response = await request(body);
      await deps.background.drain();
      return response;
    },
    complete: post('/api/links/password-reset/complete'),
    signIn: post('/api/auth/sign-in'),
  };
}

type Routes = Awaited<ReturnType<typeof setUp>>;

/**
 * The server's queue, holding back every job it is given until `release` hands them on: what lets
 * a test read the state between the answer and the job.
 */
function heldQueue(log: Log) {
  const real = createBackground({ concurrency: 2, maxQueued: 50, log });
  const held: { kind: JobKind; job: Job }[] = [];
  const background: Background = {
    run: (kind, job) => {
      held.push({ kind, job });
    },
    drain: () => real.drain(),
  };
  return {
    background,
    held,
    release: () => {
      for (const { kind, job } of held.splice(0)) {
        real.run(kind, job);
      }
    },
  };
}

/** The token a reset email carries after `#`. */
function tokenOf(emailed: OutboxEmail | undefined): string {
  const token = resetLink.exec(emailed?.link ?? '')?.[1];
  if (token === undefined) {
    throw new Error('The email carries no reset link.');
  }
  return token;
}

/** Every account, reset link, setup link and session of an organisation, as the owner sees them. */
async function rowsOf(organisation: Organisation) {
  return {
    accounts: await ownerRows('accounts', organisation),
    password_resets: await ownerRows('password_resets', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/**
 * An active account of the first of two organisations with the test's old password, a client
 * unless told otherwise; the second organisation has an active account with an open reset link,
 * an open session and an open setup link of its own, which nothing here may reach.
 */
async function person(fields: AccountOptions = {}) {
  const [first, second] = await twoOrganisations();
  const account = await makeAccount(first, {
    email,
    name,
    language: 'en',
    password: oldPassword,
    ...fields,
  });
  const stranger = await makeAccount(second, { role: 'practitioner', password: oldPassword });
  await makePasswordReset(stranger, { createdAt: earlier, expiresAt: inAnHour });
  await makeSecondStepLink(stranger, { createdAt: earlier, expiresAt: inAnHour });
  await makeSession(stranger, { expiresAt: inAnHour });
  return { first, second, account };
}

/** Five failed attempts for `address` at the test's moment, through the real store: a block. */
async function block(address: string): Promise<void> {
  const store = createAttemptStore(workerAppPool());
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await store.recordFirst(addressHash(address, config.addressHashKey), moment);
  }
  // The sixth is refused, and not counted: the address is blocked.
  expect(
    (await store.recordFirst(addressHash(address, config.addressHashKey), moment)).allowed,
  ).toBe(false);
}

const attemptsOf = (address: string) => attemptsFor(address, config.addressHashKey);

/** The stored password hash of an account, as the owner reads it. */
async function storedHashOf(organisation: Organisation, accountId: string): Promise<string> {
  const row = (await ownerRows('accounts', organisation)).find((one) => one.id === accountId);
  return String(row?.password_hash);
}

const eventsOf = (routes: Routes) => routes.capture.entries.map((entry) => entry.event);

describe('POST /api/password-resets, for an active account', () => {
  it.each([
    ['en', 'The link works once, for one hour.'],
    ['nl', 'De link werkt één keer, een uur lang.'],
  ] as const)(
    'answers 202 with no body; its job stores a link of one hour as its hash and emails it, in %s, to the stored address with the token after #; the other organisation stays as it was',
    async (language, lifetime) => {
      const { first, second, account } = await person({ language });
      const before = await rowsOf(second);
      const routes = await setUp(testClock(moment));

      const response = await routes.requestAndDrain({ email: '  KIM@Example.TEST ' });

      expect(response.status).toBe(202);
      expect(await response.text()).toBe('');
      const [link, ...more] = await ownerRows('password_resets', first);
      expect(more).toEqual([]);
      expect(link).toMatchObject({
        account_id: account.id,
        created_at: moment,
        expires_at: inAnHour,
        used_at: null,
        ended_at: null,
      });
      const emails = await readOutbox(routes.outbox);
      expect(emails).toHaveLength(1);
      const [emailed] = emails;
      const token = tokenOf(emailed);
      expect(tokenHash(token)).toEqual(link?.token_hash);
      // The email holds its fixed text, the stored name and the link, and nothing else.
      expect(emailed).toEqual({
        to: email,
        toName: name,
        template: 'password-reset',
        language,
        link: `http://localhost:5173/reset-password#${token}`,
        ...buildEmail('password-reset', language, {
          name,
          link: `http://localhost:5173/reset-password#${token}`,
        }),
      });
      expect(emailed?.text).toContain(lifetime);
      expect(await rowsOf(second)).toEqual(before);
      expect(eventsOf(routes)).not.toContain('background job failed');
    },
  );

  it('answers before its job runs: with the job held, nothing is stored or sent until it runs', async () => {
    const { first } = await person();
    const queue = { current: undefined as ReturnType<typeof heldQueue> | undefined };
    const routes = await setUp(testClock(moment), {
      background: (log) => {
        queue.current = heldQueue(log);
        return queue.current.background;
      },
    });

    const response = await routes.request({ email });

    expect(response.status).toBe(202);
    expect(queue.current?.held.map((job) => job.kind)).toEqual(['password-reset']);
    expect(await ownerRows('password_resets', first)).toEqual([]);
    expect(await readOutbox(routes.outbox)).toEqual([]);

    queue.current?.release();
    await routes.deps.background.drain();

    expect(await ownerRows('password_resets', first)).toHaveLength(1);
    expect(await readOutbox(routes.outbox)).toHaveLength(1);
  });

  it('sends no second link for a request 5 minutes less a millisecond after the first, and one at 5 minutes, which leaves the first working', async () => {
    const { first, account } = await person();
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await routes.requestAndDrain({ email });

    clock.advance(5 * minute - 1);
    expect((await routes.requestAndDrain({ email })).status).toBe(202);

    expect(await ownerRows('password_resets', first)).toHaveLength(1);
    expect(await readOutbox(routes.outbox)).toHaveLength(1);

    clock.advance(1);
    expect((await routes.requestAndDrain({ email })).status).toBe(202);

    const links = await ownerRows('password_resets', first);
    expect(links).toHaveLength(2);
    expect(links.map((link) => link.ended_at)).toEqual([null, null]);
    const [firstEmail, secondEmail] = await readOutbox(routes.outbox);
    expect(secondEmail).toBeDefined();

    // The first link still works, and using it ends the second.
    const completed = await routes.complete({ token: tokenOf(firstEmail), password });
    expect(completed.status).toBe(204);
    const ends = Object.fromEntries(
      (await ownerRows('password_resets', first)).map((link) => [
        tokenHash(tokenOf(firstEmail)).equals(link.token_hash as Buffer) ? 'first' : 'second',
        { used: link.used_at, ended: link.ended_at },
      ]),
    );
    const now = new Date(moment.getTime() + 5 * minute);
    expect(ends).toEqual({
      first: { used: now, ended: null },
      second: { used: null, ended: now },
    });
    expect(await verify(await storedHashOf(first, account.id), password)).toBe(true);
  });

  it('counts a link made in the last 5 minutes whatever its state: one used and ended a minute ago keeps a request from sending', async () => {
    const { first, account } = await person();
    await makePasswordReset(account, {
      createdAt: new Date(moment.getTime() - minute),
      expiresAt: new Date(moment.getTime() + 59 * minute),
      usedAt: new Date(moment.getTime() - minute),
      endedAt: new Date(moment.getTime() - minute),
    });
    const routes = await setUp(testClock(moment));

    expect((await routes.requestAndDrain({ email })).status).toBe(202);

    expect(await ownerRows('password_resets', first)).toHaveLength(1);
    expect(await readOutbox(routes.outbox)).toEqual([]);
  });

  it("makes one link and sends one email for two requests at once: both jobs wait for the account's row", async () => {
    const { first, account } = await person();
    const routes = await setUp(testClock(moment));

    const responses = await whileAccountRowIsHeld(account.id, [
      () => routes.requestAndDrain({ email }),
      () => routes.requestAndDrain({ email }),
    ]);

    expect(responses.map((response) => response.status)).toEqual([202, 202]);
    expect(await ownerRows('password_resets', first)).toHaveLength(1);
    expect(await readOutbox(routes.outbox)).toHaveLength(1);
    expect(eventsOf(routes)).not.toContain('background job failed');
  });

  it('is not held back by a block on the address, and records no attempt', async () => {
    const { first } = await person();
    await block(email);
    const attemptsBefore = await attemptsOf(email);
    const routes = await setUp(testClock(moment));

    expect((await routes.requestAndDrain({ email })).status).toBe(202);

    expect(await ownerRows('password_resets', first)).toHaveLength(1);
    expect(await readOutbox(routes.outbox)).toHaveLength(1);
    expect(await attemptsOf(email)).toEqual(attemptsBefore);
  });
});

describe('POST /api/password-resets, for an address with no active account', () => {
  it('answers an unknown address as it answers a known one, and its job stores and sends nothing', async () => {
    const { first, second } = await person();
    const before = { first: await rowsOf(first), second: await rowsOf(second) };
    const routes = await setUp(testClock(moment));

    const shapeOf = async (response: Response) => ({
      status: response.status,
      headers: [...response.headers.entries()].filter(([header]) => header !== 'x-request-id'),
      body: await response.text(),
    });

    const unknown = await shapeOf(await routes.requestAndDrain({ email: 'nobody@example.test' }));

    expect(unknown).toMatchObject({ status: 202, body: '' });
    expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    expect(await readOutbox(routes.outbox)).toEqual([]);
    expect(eventsOf(routes)).not.toContain('background job failed');

    const known = await shapeOf(await routes.requestAndDrain({ email }));
    expect(known).toEqual(unknown);
    expect(await readOutbox(routes.outbox)).toHaveLength(1);
  });

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'answers 202 for an account that is %s, and its job stores and sends nothing',
    async (state) => {
      const { first } = await person({ state });
      const before = await rowsOf(first);
      const routes = await setUp(testClock(moment));

      const response = await routes.requestAndDrain({ email });

      expect(response.status).toBe(202);
      expect(await rowsOf(first)).toEqual(before);
      expect(await readOutbox(routes.outbox)).toEqual([]);
      expect(eventsOf(routes)).not.toContain('background job failed');
    },
  );

  it("makes nothing when the account is deactivated while the job waits for the account's row", async () => {
    const { first, account } = await person();
    const routes = await setUp(testClock(moment));

    await whileAccountRowIsHeld(account.id, [() => routes.requestAndDrain({ email })], (holder) =>
      holder.query("update accounts set state = 'deactivated' where id = $1", [account.id]),
    );

    expect(await ownerRows('password_resets', first)).toEqual([]);
    expect(await readOutbox(routes.outbox)).toEqual([]);
  });
});

describe('POST /api/password-resets, when the work cannot be done', () => {
  it('keeps the link stored when the send fails, and the mailer logs it by class', async () => {
    const { first } = await person();
    const notADirectory = join(await temporaryDirectory(), 'a-file');
    await writeFile(notADirectory, '');
    const mailerLog = captureLog();
    const routes = await setUp(testClock(moment), {
      mailer: fileMailer(join(notADirectory, 'outbox'), mailerLog.log),
    });

    expect((await routes.requestAndDrain({ email })).status).toBe(202);

    expect(await ownerRows('password_resets', first)).toHaveLength(1);
    expect(mailerLog.entries).toEqual([
      { event: 'email not sent', template: 'password-reset', error: 'Error', code: 'ENOTDIR' },
    ]);
    expect(eventsOf(routes)).not.toContain('background job failed');
  });

  it('drops the job of a full queue, logged by its kind, and still answers 202', async () => {
    const { first } = await person();
    const routes = await setUp(testClock(moment), {
      background: (log) => createBackground({ concurrency: 0, maxQueued: 0, log }),
    });

    const response = await routes.request({ email });

    expect(response.status).toBe(202);
    expect(routes.capture.entries).toContainEqual({
      event: 'background job dropped',
      kind: 'password-reset',
    });
    expect(await ownerRows('password_resets', first)).toEqual([]);
    expect(await readOutbox(routes.outbox)).toEqual([]);
  });

  it('answers 202 when the job fails, which the queue logs by its kind and class alone; the link is not kept and nothing is sent', async () => {
    const { first } = await person();
    // The real database, failing a statement inside the job's transaction after the link's insert.
    const routes = await setUp(testClock(moment), { db: failingLastDatabase() });

    const response = await routes.requestAndDrain({ email });

    expect(response.status).toBe(202);
    const failed = routes.capture.entries.filter(
      (entry) => entry.event === 'background job failed',
    );
    expect(failed).toEqual([
      { event: 'background job failed', kind: 'password-reset', error: expect.any(String) },
    ]);
    expect(JSON.stringify(routes.capture.entries)).not.toContain(email);
    expect(await ownerRows('password_resets', first)).toEqual([]);
    expect(await readOutbox(routes.outbox)).toEqual([]);
  });
});

describe('POST /api/links/password-reset/complete', () => {
  it("sets the password, uses the link, ends the account's other reset links, open setup links and sessions, clears the blocked address, sets no cookie, leaves the second step and the other organisation as they were", async () => {
    const { first, second, account } = await person({
      role: 'practitioner',
      secondStep: confirmedSecondStep,
    });
    const link = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const otherLink = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const usedEarlier = await makePasswordReset(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: earlier,
    });
    const setupLink = await makeSecondStepLink(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
    });
    const full = await makeSession(account, { expiresAt: inAnHour });
    const pending = await makeSession(account, { kind: 'second_step', expiresAt: inAnHour });
    await block(email);
    const accountBefore = (await ownerRows('accounts', first))[0];
    const before = await rowsOf(second);
    const routes = await setUp(testClock(moment));

    const response = await routes.complete({ token: link.token, password });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    const resets = Object.fromEntries(
      (await ownerRows('password_resets', first)).map((row) => [
        row.id,
        { used: row.used_at, ended: row.ended_at },
      ]),
    );
    expect(resets).toEqual({
      [link.id]: { used: moment, ended: null },
      [otherLink.id]: { used: null, ended: moment },
      [usedEarlier.id]: { used: earlier, ended: null },
    });
    expect(await ownerRows('second_step_links', first)).toEqual([
      expect.objectContaining({ id: setupLink.id, used_at: null, ended_at: moment }),
    ]);
    const ended = Object.fromEntries(
      (await ownerRows('sessions', first)).map((row) => [row.id, row.ended_at]),
    );
    expect(ended).toEqual({ [full.id]: moment, [pending.id]: moment });
    // The stored hash is of the password that was typed, and of nothing else the request held.
    const stored = await storedHashOf(first, account.id);
    expect(await verify(stored, password)).toBe(true);
    expect(await verify(stored, oldPassword)).toBe(false);
    expect(await verify(stored, link.token)).toBe(false);
    // Everything else of the account is as it was: its state and its second step among it.
    expect((await ownerRows('accounts', first))[0]).toEqual({
      ...accountBefore,
      password_hash: stored,
    });
    expect(await attemptsOf(email)).toEqual([]);
    expect(await rowsOf(second)).toEqual(before);

    // The practitioner signs in with the new password, and is still asked for the second step.
    const signedIn = await routes.signIn({ email, password });
    expect(signInResponseSchema.parse(await signedIn.json())).toEqual({ next: 'second-step' });
  });

  it('works for a link made by a request until a millisecond before its hour is over', async () => {
    const { first, account } = await person();
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await routes.requestAndDrain({ email });
    const [emailed] = await readOutbox(routes.outbox);

    clock.advance(hour - 1);
    const response = await routes.complete({ token: tokenOf(emailed), password });

    expect(response.status).toBe(204);
    expect(await verify(await storedHashOf(first, account.id), password)).toBe(true);
  });

  it('answers link_invalid for a link made by a request once its hour is over, and changes nothing', async () => {
    const { first } = await person();
    const clock = testClock(moment);
    const routes = await setUp(clock);
    await routes.requestAndDrain({ email });
    const [emailed] = await readOutbox(routes.outbox);
    const before = await rowsOf(first);

    clock.advance(hour);
    const response = await routes.complete({ token: tokenOf(emailed), password });

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('link_invalid');
    expect(await rowsOf(first)).toEqual(before);
  });

  it('uses a link once: sent again, it is link_invalid and the password stays the first one', async () => {
    const { first, account } = await person();
    const link = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const routes = await setUp(testClock(moment));

    expect((await routes.complete({ token: link.token, password })).status).toBe(204);
    const again = await routes.complete({ token: link.token, password: otherPassword });

    expect(again.status).toBe(400);
    expect(await errorCodeOf(again)).toBe('link_invalid');
    expect(await verify(await storedHashOf(first, account.id), password)).toBe(true);
  });

  it('uses a link sent by two completions at once for one of them: one 204, the other link_invalid, and the password of the one that was answered 204', async () => {
    const { first, account } = await person();
    const link = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const routes = await setUp(testClock(moment));
    const passwords = [password, otherPassword];

    // Both have judged the link and hashed their password, and wait for the account's row.
    const responses = await whileAccountRowIsHeld(account.id, [
      () => routes.complete({ token: link.token, password }),
      () => routes.complete({ token: link.token, password: otherPassword }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([204, 400]);
    const refused = responses.find((response) => response.status === 400);
    expect(await errorCodeOf(refused as Response)).toBe('link_invalid');
    const won = passwords[responses.findIndex((response) => response.status === 204)];
    expect(await verify(await storedHashOf(first, account.id), won ?? '')).toBe(true);
    expect(await ownerRows('password_resets', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: moment }),
    ]);
  });

  it.each([
    ['used', {}, { usedAt: earlier }],
    ['ended', {}, { endedAt: earlier }],
    ['expired at this very moment', {}, { expiresAt: moment }],
    ['of an account that is invited', { state: 'invited' }, {}],
    ['of an account that is withdrawn', { state: 'withdrawn' }, {}],
    ['of an account that is deactivated', { state: 'deactivated' }, {}],
  ] as const)(
    'answers link_invalid for a link %s, whatever the password — a common one here — and changes nothing',
    async (_what, fields, times) => {
      const { first, second, account } = await person(fields);
      const link = await makePasswordReset(account, {
        createdAt: earlier,
        expiresAt: inAnHour,
        ...times,
      });
      const before = { first: await rowsOf(first), second: await rowsOf(second) };
      const routes = await setUp(testClock(moment));

      // The link is judged before the password: a verdict on the password would be another code.
      const response = await routes.complete({ token: link.token, password: 'Password1234' });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it.each([
    ['one the rules accept', password],
    ['a common one', 'Password1234'],
    ['one that is not well-formed Unicode', `${password}\ud800`],
  ])(
    'answers link_invalid for a token no link has, with a password that is %s, and changes nothing',
    async (_what, typed) => {
      const { first, second, account } = await person();
      await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
      const before = { first: await rowsOf(first), second: await rowsOf(second) };
      const routes = await setUp(testClock(moment));

      const response = await routes.complete({ token: newToken(), password: typed });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it('judges the link before any password is hashed: with every password slot taken, a token no link has and a used link are link_invalid at once; a usable link waits for a slot, is too_many_attempts, and still works afterwards', async () => {
    const { account } = await person();
    const used = await makePasswordReset(account, {
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: earlier,
    });
    const usable = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const routes = await setUp(testClock(moment));
    let free = (): void => {};
    const taken = new Promise<void>((resolve) => {
      free = resolve;
    });
    const holders = Array.from({ length: 4 }, () => passwordSlots.run(() => taken));
    try {
      // A hash would wait 2 seconds for a slot; neither of these reaches one.
      for (const token of [newToken(), used.token]) {
        const refused = await routes.complete({ token, password });
        expect(refused.status).toBe(400);
        expect(await errorCodeOf(refused)).toBe('link_invalid');
      }
      expect(passwordSlots.waiting).toBe(0);

      // The usable link's password is hashed: it waits for a slot and gets none.
      const waited = await routes.complete({ token: usable.token, password });
      expect(waited.status).toBe(429);
      expect(await errorCodeOf(waited)).toBe('too_many_attempts');
    } finally {
      free();
      await Promise.all(holders);
    }
    expect((await routes.complete({ token: usable.token, password })).status).toBe(204);
  });

  it("answers link_invalid and changes nothing when the account is deactivated while the completion waits for the account's row", async () => {
    const { first, account } = await person();
    const link = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const session = await makeSession(account, { expiresAt: inAnHour });
    const routes = await setUp(testClock(moment));

    const [response] = await whileAccountRowIsHeld(
      account.id,
      [() => routes.complete({ token: link.token, password })],
      (holder) =>
        holder.query("update accounts set state = 'deactivated' where id = $1", [account.id]),
    );

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('link_invalid');
    expect(await ownerRows('password_resets', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: null, ended_at: null }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({ id: session.id, ended_at: null }),
    ]);
    expect(await verify(await storedHashOf(first, account.id), oldPassword)).toBe(true);
  });

  it.each([
    ['too short, by the schema', 'kort-wachtw', 'invalid_input'],
    ['longer than 128 characters, by the schema', 'lang-'.repeat(26), 'invalid_input'],
    ['not well-formed Unicode: a lone surrogate', `${password}\ud800`, 'invalid_input'],
    ['on the common-password list', 'Password1234', 'password_too_common'],
  ])(
    'refuses a new password %s, changes nothing, and logs nothing of it; the link stays usable',
    async (_what, refused, code) => {
      const { first, account } = await person();
      const link = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
      const before = await rowsOf(first);
      const routes = await setUp(testClock(moment));

      const response = await routes.complete({ token: link.token, password: refused });

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe(code);
      for (const typed of [refused, link.token]) {
        expect(answer).not.toContain(typed);
        expect(JSON.stringify(routes.capture.entries)).not.toContain(typed);
      }
      expect(await rowsOf(first)).toEqual(before);
      expect((await routes.complete({ token: link.token, password })).status).toBe(204);
    },
  );

  it('keeps nothing when something fails after the work in the transaction: the link unused, the password, the sessions and the attempts as they were', async () => {
    const { first, account } = await person();
    const link = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    await makeSession(account, { expiresAt: inAnHour });
    await block(email);
    const before = await rowsOf(first);
    const attemptsBefore = await attemptsOf(email);

    // The real database, failing a statement inside the transaction after the sessions are ended.
    const routes = await setUp(testClock(moment), { db: failingLastDatabase() });
    const response = await routes.complete({ token: link.token, password });

    expect(response.status).toBe(500);
    expect(await rowsOf(first)).toEqual(before);
    expect(await attemptsOf(email)).toEqual(attemptsBefore);
  });

  it('logs a failed clearing of the address by class and code, and the reset stands', async () => {
    const { first, account } = await person();
    const link = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const routes = await setUp(testClock(moment), { attempts: impatientAttemptStore() });
    // Another transaction holds the attempts table, which the reset itself never touches.
    const holder = await workerOwnerPool().connect();
    let response: Response;
    try {
      await holder.query('begin');
      await holder.query('lock table sign_in_attempts in access exclusive mode');
      response = await routes.complete({ token: link.token, password });
    } finally {
      await holder.query('rollback');
      holder.release();
    }

    expect(response.status).toBe(204);
    expect(routes.capture.entries).toContainEqual({
      event: 'sign-in attempts not cleared',
      error: 'DatabaseError',
      code: '55P03',
    });
    expect(await verify(await storedHashOf(first, account.id), password)).toBe(true);
    expect(await ownerRows('password_resets', first)).toEqual([
      expect.objectContaining({ id: link.id, used_at: moment }),
    ]);
  });
});

describe('both password-reset routes', () => {
  it('write no address, name, password or token to the log: a request for a known and an unknown address, a refused completion and a completion', async () => {
    const { first } = await person();
    const routes = await setUp(testClock(moment));

    expect((await routes.requestAndDrain({ email })).status).toBe(202);
    expect((await routes.requestAndDrain({ email: 'nobody@example.test' })).status).toBe(202);
    const [emailed] = await readOutbox(routes.outbox);
    const token = tokenOf(emailed);
    const [link] = await ownerRows('password_resets', first);
    expect(tokenHash(token)).toEqual(link?.token_hash);
    expect((await routes.complete({ token, password: 'Password1234' })).status).toBe(400);
    expect((await routes.complete({ token, password })).status).toBe(204);

    const logged = JSON.stringify(routes.capture.entries);
    for (const value of [
      email,
      'nobody@example.test',
      name,
      password,
      'Password1234',
      oldPassword,
      token,
    ]) {
      expect(logged).not.toContain(value);
    }
    expect(eventsOf(routes)).not.toContain('background job failed');
    expect(eventsOf(routes)).not.toContain('background job dropped');
    expect(routes.capture.entries).toEqual([
      expect.objectContaining({ method: 'POST', route: '/api/password-resets', status: 202 }),
      expect.objectContaining({ method: 'POST', route: '/api/password-resets', status: 202 }),
      expect.objectContaining({
        method: 'POST',
        route: '/api/links/password-reset/complete',
        status: 400,
      }),
      expect.objectContaining({
        method: 'POST',
        route: '/api/links/password-reset/complete',
        status: 204,
      }),
    ]);
  });
});
