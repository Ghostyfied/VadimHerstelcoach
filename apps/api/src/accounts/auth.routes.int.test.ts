import { errorEnvelopeSchema, sessionResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  ownerRows,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import { makeAccount, makeSession, twoOrganisations } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { buildApp } from '../app.ts';
import type { Config } from '../config.ts';
import { createIdentity } from '../db/identity.ts';
import type { Log } from '../log.ts';

const config: Config = {
  appEnv: 'test',
  databaseUrl: 'postgres://not-used',
  publicBaseUrl: 'http://localhost:5173',
  port: 3000,
  host: 'localhost',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
  mail: { transport: 'file', outbox: 'not-used' },
};

const start = new Date('2026-12-11T09:00:00.000Z');
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const clearedCookie = '__Host-session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax';

function build(clock: TestClock, log: Log = captureLog().log) {
  const { app } = buildApp(
    testDependencies({
      config,
      db: workerDatabase(),
      identity: createIdentity(workerAppPool()),
      clock,
      log,
    }),
  );
  return {
    session: (cookie?: string) =>
      app.request('/api/auth/session', { headers: cookie === undefined ? {} : { Cookie: cookie } }),
    signOut: (cookie?: string, headers: Record<string, string> = fromOwnApp) =>
      app.request('/api/auth/sign-out', {
        method: 'POST',
        headers: { ...headers, ...(cookie === undefined ? {} : { Cookie: cookie }) },
      }),
  };
}

async function codeOf(response: Response): Promise<string> {
  return errorEnvelopeSchema.parse(await response.json()).error.code;
}

async function endedAtOf(sessionId: string): Promise<Date | null> {
  const { rows } = await workerOwnerPool().query<{ ended_at: Date | null }>(
    'select ended_at from sessions where id = $1',
    [sessionId],
  );
  return rows[0]?.ended_at ?? null;
}

describe('GET /api/auth/session', () => {
  it.each([
    ['client', 'full', 'full'],
    ['practitioner', 'full', 'full'],
    ['owner', 'full', 'full'],
    ['practitioner', 'second_step', 'second-step'],
    ['practitioner', 'setup', 'setup'],
  ] as const)(
    'answers a %s with a %s session with the kind %s and nothing else',
    async (person, kind, answer) => {
      const [organisation] = await twoOrganisations();
      const clock = testClock(start);
      const signedIn = await signInAs(organisation, person, { clock, kind });

      const response = await build(clock).session(signedIn.cookie);

      expect(response.status).toBe(200);
      const text = await response.text();
      expect(sessionResponseSchema.parse(JSON.parse(text))).toEqual({ kind: answer });
      expect(text).not.toContain(signedIn.session.token);
    },
  );

  it('answers not_signed_in without a session, and for a session that has ended or expired', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const account = await makeAccount(organisation);
    const ended = await makeSession(account, { expiresAt: new Date('2027-01-01'), endedAt: start });
    const expired = await makeSession(account, { expiresAt: start });
    const routes = build(clock);

    for (const cookie of [
      undefined,
      `__Host-session=${ended.token}`,
      `__Host-session=${expired.token}`,
    ]) {
      const response = await routes.session(cookie);
      expect(response.status).toBe(401);
      expect(await codeOf(response)).toBe('not_signed_in');
    }
  });
});

describe('POST /api/auth/sign-out', () => {
  it.each([
    ['client', 'full'],
    ['owner', 'full'],
    ['practitioner', 'second_step'],
    ['practitioner', 'setup'],
  ] as const)(
    "ends the session of a %s with a %s session at the clock's time, and clears the cookie",
    async (person, kind) => {
      const [organisation] = await twoOrganisations();
      const clock = testClock(start);
      const signedIn = await signInAs(organisation, person, { clock, kind });
      clock.advance(5_000);
      const routes = build(clock);

      const response = await routes.signOut(signedIn.cookie);

      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
      expect(response.headers.get('Set-Cookie')).toBe(clearedCookie);
      expect(await endedAtOf(signedIn.session.id)).toEqual(new Date(start.getTime() + 5_000));
      expect((await routes.session(signedIn.cookie)).status).toBe(401);
    },
  );

  it("ends only the session it is sent from: the account's other sessions and a second organisation's stay", async () => {
    const [organisation, other] = await twoOrganisations();
    const clock = testClock(start);
    const signedIn = await signInAs(organisation, 'practitioner', { clock });
    const otherSession = await makeSession(signedIn.account, { expiresAt: new Date('2027-01-01') });
    const elsewhere = await signInAs(other, 'practitioner', { clock });
    const before = {
      other: await ownerRows('sessions', other),
      accounts: await ownerRows('accounts', organisation),
    };

    const response = await build(clock).signOut(signedIn.cookie);

    expect(response.status).toBe(204);
    expect(await endedAtOf(signedIn.session.id)).toEqual(start);
    expect(await endedAtOf(otherSession.id)).toBeNull();
    expect(await ownerRows('sessions', other)).toEqual(before.other);
    expect(await ownerRows('accounts', organisation)).toEqual(before.accounts);
    expect((await build(clock).session(elsewhere.cookie)).status).toBe(200);
  });

  it('answers not_signed_in without a usable session, and sends no cookie', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const account = await makeAccount(organisation);
    const ended = await makeSession(account, { expiresAt: new Date('2027-01-01'), endedAt: start });
    const routes = build(clock);

    for (const cookie of [undefined, `__Host-session=${ended.token}`]) {
      const response = await routes.signOut(cookie);
      expect(response.status).toBe(401);
      expect(await codeOf(response)).toBe('not_signed_in');
      expect(response.headers.get('Set-Cookie')).toBeNull();
    }
    expect(await endedAtOf(ended.id)).toEqual(start);
  });

  it.each([
    ['without the JSON content type', { Origin: config.publicBaseUrl }],
    [
      'from another site',
      { 'Content-Type': 'application/json', Origin: 'https://elsewhere.example' },
    ],
  ])('is refused %s, and the session stays', async (_how, headers) => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const signedIn = await signInAs(organisation, 'client', { clock });

    const response = await build(clock).signOut(signedIn.cookie, headers);

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe('not_allowed');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await endedAtOf(signedIn.session.id)).toBeNull();
  });

  it('writes neither the token nor its route parameters to the log', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const capture = captureLog();
    const signedIn = await signInAs(organisation, 'practitioner', { clock });
    const routes = build(clock, capture.log);

    await routes.session(signedIn.cookie);
    await routes.signOut(signedIn.cookie);

    expect(capture.entries).toEqual([
      expect.objectContaining({ method: 'GET', route: '/api/auth/session', status: 200 }),
      expect.objectContaining({ method: 'POST', route: '/api/auth/sign-out', status: 204 }),
    ]);
    expect(JSON.stringify(capture.entries)).not.toContain(signedIn.session.token);
  });
});
