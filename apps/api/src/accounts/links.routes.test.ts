import { errorEnvelopeSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import { newToken } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import type { Background, Job, JobKind } from '../background.ts';
import type { Database } from '../db/database.ts';
import type { AccountLookup, Identity, TimedLinkLookup } from '../db/identity.ts';
import { mintOrganisationRef } from '../db/organisation-ref.ts';
import type { HandlerSettings } from '../http/routes.ts';
import type { EmailRequest, Mailer } from '../mail/mailer.ts';

// The password-reset routes as far as they go without a database: what the request route does
// before its job runs, what the job does for an address with no active account, and what the
// completion refuses before it opens a transaction. The rest is in `links.routes.int.test.ts`.

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

const moment = new Date('2026-12-11T09:00:00.000Z');
const earlier = new Date('2026-12-11T08:30:00.000Z');
const inAnHour = new Date('2026-12-11T10:00:00.000Z');
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const password = 'paars-konijn-zingt-41';
const email = 'kim@example.test';

/** A queue that keeps its jobs and runs none until the test runs them. */
function heldQueue() {
  const jobs: { kind: JobKind; job: Job }[] = [];
  const background: Background = {
    run: (kind, job) => {
      jobs.push({ kind, job });
    },
    drain: () => Promise.resolve(),
  };
  return { background, jobs };
}

/** The identity lookups, each answering what the test gives and counting its calls. */
function countingIdentity({
  account = null,
  reset = null,
}: {
  account?: AccountLookup | null;
  reset?: TimedLinkLookup | null;
} = {}) {
  const asked: { what: keyof Identity; key: unknown }[] = [];
  const answer =
    <T>(what: keyof Identity, value: T) =>
    (key: unknown) => {
      asked.push({ what, key });
      return Promise.resolve(value);
    };
  const identity: Identity = {
    accountByEmail: answer('accountByEmail', account),
    sessionByTokenHash: answer('sessionByTokenHash', null),
    invitationByTokenHash: answer('invitationByTokenHash', null),
    passwordResetByTokenHash: answer('passwordResetByTokenHash', reset),
    secondStepLinkByTokenHash: answer('secondStepLinkByTokenHash', null),
  };
  return { identity, asked };
}

/** Builds the app with a held queue, a database and a mailer that count what is asked of them. */
function build(identity: Identity = countingIdentity().identity) {
  const capture = captureLog();
  const queue = heldQueue();
  let transactions = 0;
  // Stands in for the database: these tests reach no data, and count any transaction asked for.
  const db: Database = {
    inOrganisation: () => {
      transactions += 1;
      return Promise.reject(new Error('The stub database runs no transaction.'));
    },
    isReachable: () => Promise.resolve(true),
  };
  const sent: EmailRequest[] = [];
  const mailer: Mailer = {
    send: (request) => {
      sent.push(request);
      return Promise.resolve(true);
    },
  };
  const { app } = buildApp(
    testDependencies({
      config,
      db,
      identity,
      mailer,
      background: queue.background,
      clock: testClock(moment),
      log: capture.log,
    }),
  );
  const post =
    (path: string) =>
    (body: unknown, headers: Record<string, string> = fromOwnApp, query = '') =>
      app.request(`${path}${query}`, {
        method: 'POST',
        headers,
        ...(body === undefined
          ? {}
          : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      });
  return {
    capture,
    jobs: queue.jobs,
    sent,
    transactions: () => transactions,
    request: post('/api/password-resets'),
    complete: post('/api/links/password-reset/complete'),
  };
}

function accountLookup(state: AccountLookup['account']['state']): AccountLookup {
  return {
    organisation: mintOrganisationRef('5f1b1a52-3c1e-4f43-9d64-0c0a8f6d2b11'),
    account: {
      id: '0b9d2f53-7a4c-4d36-8a1e-6a0e6b3f4c21',
      state,
      role: 'client',
      secondStepConfirmed: false,
      name: 'Kim Proef',
      language: 'en',
      email,
      passwordHash: '$argon2id$stand-in',
    },
  };
}

function resetLookup(
  link: Partial<TimedLinkLookup['link']> = {},
  state: TimedLinkLookup['account']['state'] = 'active',
): TimedLinkLookup {
  const { organisation, account } = accountLookup(state);
  const { passwordHash: _hash, ...lookedUp } = account;
  return {
    organisation,
    link: {
      id: '7c3e2b14-1d5f-4e6a-9b8c-2f4d6a8e0c31',
      createdAt: earlier,
      expiresAt: inAnHour,
      usedAt: null,
      endedAt: null,
      ...link,
    },
    account: lookedUp,
  };
}

describe('POST /api/password-resets, before its job runs', () => {
  it('answers 202 with no body and puts one password-reset job on the queue, having looked up, opened and sent nothing', async () => {
    const counting = countingIdentity({ account: accountLookup('active') });
    const routes = build(counting.identity);

    const response = await routes.request({ email });

    expect(response.status).toBe(202);
    expect(await response.text()).toBe('');
    expect(response.headers.get('Content-Type')).toBeNull();
    expect(routes.jobs.map((queued) => queued.kind)).toEqual(['password-reset']);
    expect(counting.asked).toEqual([]);
    expect(routes.transactions()).toBe(0);
    expect(routes.sent).toEqual([]);
  });

  it('answers a known and an unknown address alike: the same status, headers and empty body, one job each', async () => {
    const known = build(countingIdentity({ account: accountLookup('active') }).identity);
    const unknown = build(countingIdentity().identity);

    const answers = [
      await known.request({ email }),
      await unknown.request({ email: 'nobody@example.test' }),
    ];

    const shapes = await Promise.all(
      answers.map(async (response) => ({
        status: response.status,
        headers: [...response.headers.entries()].filter(([name]) => name !== 'x-request-id'),
        body: await response.text(),
      })),
    );
    expect(shapes[0]).toEqual(shapes[1]);
    expect(known.jobs).toHaveLength(1);
    expect(unknown.jobs).toHaveLength(1);
  });

  it.each([
    ['without an address', {}],
    ['with a field too many', { email, password }],
    ['with an address that is not a text', { email: 7 }],
    ['that is not JSON', `email=${email}`],
  ])(
    'answers invalid_input for a body %s, queues nothing, and shows what was sent nowhere',
    async (_what, body) => {
      const routes = build();

      const response = await routes.request(body);

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
      expect(routes.jobs).toEqual([]);
      const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
      expect(shown).not.toContain(email);
      expect(shown).not.toContain(password);
    },
  );

  it('takes the address from the body only: one in the address of the request is not read', async () => {
    const routes = build();

    const response = await routes.request(undefined, fromOwnApp, `?email=${email}`);

    expect(response.status).toBe(400);
    expect(routes.jobs).toEqual([]);
  });

  it('is refused from another site, and queues nothing', async () => {
    const routes = build();

    const response = await routes.request(
      { email },
      { 'Content-Type': 'application/json', Origin: 'https://elsewhere.example' },
    );

    expect(response.status).toBe(403);
    expect(routes.jobs).toEqual([]);
  });
});

describe('POST /api/password-resets, its job for an address with no active account', () => {
  it('looks the address up in its stored form, and for an unknown one opens no transaction and sends nothing', async () => {
    const counting = countingIdentity();
    const routes = build(counting.identity);
    await routes.request({ email: '  KIM@Example.TEST ' });

    await routes.jobs[0]?.job();

    expect(counting.asked).toEqual([{ what: 'accountByEmail', key: email }]);
    expect(routes.transactions()).toBe(0);
    expect(routes.sent).toEqual([]);
  });

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'opens no transaction and sends nothing for an account that is %s',
    async (state) => {
      const routes = build(countingIdentity({ account: accountLookup(state) }).identity);
      await routes.request({ email });

      await routes.jobs[0]?.job();

      expect(routes.transactions()).toBe(0);
      expect(routes.sent).toEqual([]);
    },
  );
});

describe('POST /api/links/password-reset/complete, refused before any transaction', () => {
  it.each([
    ['a token a character short', newToken().slice(1)],
    ['a text that is not a token', 'not-a-token'],
    ['an empty text', ''],
  ])(
    'answers link_invalid for %s without looking it up, whatever the password',
    async (_what, token) => {
      const counting = countingIdentity({ reset: resetLookup() });
      const routes = build(counting.identity);

      const response = await routes.complete({ token, password: 'Password1234' });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
      expect(counting.asked).toEqual([]);
      expect(routes.transactions()).toBe(0);
    },
  );

  it.each([
    ['no link has the token', null],
    ['the link is used', resetLookup({ usedAt: earlier })],
    ['the link is ended', resetLookup({ endedAt: earlier })],
    ['the link expires at this very moment', resetLookup({ expiresAt: moment })],
    ['the link expired before', resetLookup({ expiresAt: earlier })],
    ['its account is invited', resetLookup({}, 'invited')],
    ['its account is withdrawn', resetLookup({}, 'withdrawn')],
    ['its account is deactivated', resetLookup({}, 'deactivated')],
  ])(
    'answers link_invalid when %s, judging the link before the password: a common one too',
    async (_what, reset) => {
      const counting = countingIdentity({ reset });
      const routes = build(counting.identity);
      const token = newToken();

      const response = await routes.complete({ token, password: 'Password1234' });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
      expect(counting.asked).toEqual([
        { what: 'passwordResetByTokenHash', key: expect.any(Buffer) },
      ]);
      expect(routes.transactions()).toBe(0);
    },
  );

  it.each([
    ['on the common-password list', 'Password1234', 'password_too_common'],
    ['not well-formed Unicode: a lone surrogate', `${password}\ud800`, 'invalid_input'],
  ])(
    'refuses a new password %s for a usable link, opening no transaction, and shows it nowhere',
    async (_what, refused, code) => {
      const routes = build(countingIdentity({ reset: resetLookup() }).identity);
      const token = newToken();

      const response = await routes.complete({ token, password: refused });

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe(code);
      expect(routes.transactions()).toBe(0);
      const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
      expect(shown).not.toContain(refused);
      expect(shown).not.toContain(token);
    },
  );

  it.each([
    ['without a password', (token: string) => ({ token })],
    ['without a token', (_token: string) => ({ password })],
    ['with a field too many', (token: string) => ({ token, password, email })],
    ['with a password too short, by the schema', (token: string) => ({ token, password: 'kort' })],
    [
      'with a password longer than 128 characters, by the schema',
      (token: string) => ({ token, password: 'lang-'.repeat(26) }),
    ],
    ['that is not JSON', (token: string) => `token=${token}&password=${password}`],
  ])(
    'answers invalid_input for a body %s before any lookup, and shows what was sent nowhere',
    async (_what, body) => {
      const counting = countingIdentity({ reset: resetLookup() });
      const routes = build(counting.identity);
      const token = newToken();

      const response = await routes.complete(body(token));

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
      expect(counting.asked).toEqual([]);
      const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
      for (const typed of [token, password, email, 'lang-'.repeat(26)]) {
        expect(shown).not.toContain(typed);
      }
    },
  );
});
