import { errorEnvelopeSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testDependencies } from '../../test-support/dependencies.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import { newToken } from '../access/tokens.ts';
import { buildApp } from '../app.ts';
import type { Database } from '../db/database.ts';
import type { HandlerSettings } from '../http/routes.ts';
import { passwordSlots } from './passwords.ts';

// What the password-reset routes refuse, and what the request route answers, before anything is
// looked up: the cases that need no data. The app is given no identity lookups, no attempt store
// and no mailer — each fails the request that calls it — and a database that runs no
// transaction. Everything that reaches data is in `password-reset.service.int.test.ts`.

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const fromElsewhere = { 'Content-Type': 'application/json', Origin: 'https://elsewhere.example' };
const password = 'paars-konijn-zingt-41';
const email = 'kim@example.test';

// Stands in for the database: these tests reach no data.
const db: Database = {
  inOrganisation: () => Promise.reject(new Error('The stub database runs no transaction.')),
  isReachable: () => Promise.resolve(true),
};

function build() {
  const capture = captureLog();
  const deps = testDependencies({ config, db, log: capture.log });
  const { app } = buildApp(deps);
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
    /** Waits until the queue has run what the request put on it. */
    drain: () => deps.background.drain(),
    request: post('/api/password-resets'),
    complete: post('/api/links/password-reset/complete'),
  };
}

/** The log's entries about the queue's work: a job that failed or was dropped. */
function jobEntries(routes: ReturnType<typeof build>) {
  return routes.capture.entries.filter(
    (entry) => entry.event === 'background job failed' || entry.event === 'background job dropped',
  );
}

describe('POST /api/password-resets, before its job runs', () => {
  it('answers 202 with no body without looking anything up: the lookup is the work of the one password-reset job it queues', async () => {
    const routes = build();

    const response = await routes.request({ email });

    // The app has no identity lookups: a request that asked for one would not be answered 202.
    expect(response.status).toBe(202);
    expect(await response.text()).toBe('');
    expect(response.headers.get('Content-Type')).toBeNull();
    await routes.drain();
    // The job did ask, and failed on it: one job, of the kind for reset requests.
    expect(jobEntries(routes)).toEqual([
      { event: 'background job failed', kind: 'password-reset', error: 'Error' },
    ]);
  });

  it.each([
    ['without an address', {}],
    ['with a field too many', { email, password }],
    ['with an address that is not a text', { email: 7 }],
    ['with an address longer than any stored one', { email: `${'a'.repeat(243)}@example.test` }],
    ['that is not JSON', `email=${email}`],
  ])(
    'answers invalid_input for a body %s, queues nothing, and shows what was sent nowhere',
    async (_what, body) => {
      const routes = build();

      const response = await routes.request(body);

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
      await routes.drain();
      expect(jobEntries(routes)).toEqual([]);
      const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
      for (const typed of [email, password, 'a'.repeat(243)]) {
        expect(shown).not.toContain(typed);
      }
    },
  );

  it('takes the address from the body only: one in the address of the request is not read', async () => {
    const routes = build();

    const response = await routes.request(undefined, fromOwnApp, `?email=${email}`);

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('invalid_input');
    await routes.drain();
    expect(jobEntries(routes)).toEqual([]);
  });

  it('is refused from another site, and queues nothing', async () => {
    const routes = build();

    const response = await routes.request({ email }, fromElsewhere);

    expect(response.status).toBe(403);
    await routes.drain();
    expect(jobEntries(routes)).toEqual([]);
  });
});

describe('POST /api/links/password-reset/complete, refused before any lookup', () => {
  it.each([
    ['a token a character short', newToken().slice(1)],
    ['a text that is not a token', 'not-a-token'],
    ['an empty text', ''],
  ])(
    'answers link_invalid for %s without looking it up, whatever the password',
    async (_what, token) => {
      const routes = build();

      // The app has no identity lookups: a lookup would make this an unexpected error.
      const response = await routes.complete({ token, password: 'Password1234' });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
    },
  );

  it('refuses a text that is not a token before any password is hashed: with every password slot taken, at once', async () => {
    const routes = build();
    let free = (): void => {};
    const taken = new Promise<void>((resolve) => {
      free = resolve;
    });
    const holders = Array.from({ length: 4 }, () => passwordSlots.run(() => taken));
    try {
      // A hash would wait 2 seconds for a slot and then be refused as too many attempts.
      const response = await routes.complete({ token: 'not-a-token', password });

      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('link_invalid');
      expect(passwordSlots.waiting).toBe(0);
    } finally {
      free();
      await Promise.all(holders);
    }
  });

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
      const routes = build();
      const token = newToken();

      const response = await routes.complete(body(token));

      expect(response.status).toBe(400);
      const answer = await response.text();
      expect(errorEnvelopeSchema.parse(JSON.parse(answer)).error.code).toBe('invalid_input');
      const shown = `${answer}\n${JSON.stringify(routes.capture.entries)}`;
      for (const typed of [token, password, email, 'lang-'.repeat(26)]) {
        expect(shown).not.toContain(typed);
      }
    },
  );

  it('takes the token from the body only: one in the address of the request is not read', async () => {
    const routes = build();

    const response = await routes.complete({ password }, fromOwnApp, `?token=${newToken()}`);

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('invalid_input');
  });

  it('is refused from another site, before anything is read', async () => {
    const routes = build();

    const response = await routes.complete({ token: newToken(), password }, fromElsewhere);

    expect(response.status).toBe(403);
  });
});
