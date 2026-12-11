import { errorEnvelopeSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { newToken } from '../access/tokens.ts';
import type { Clock } from '../clock.ts';
import type { Config } from '../config.ts';
import type { Database } from '../db/database.ts';
import { createApp } from './create-app.ts';
import { defineRoutes } from './routes.ts';
import { clearSessionCookie, setSessionCookie } from './session.ts';

const config: Config = {
  appEnv: 'test',
  databaseUrl: 'postgres://herstelcoach_app@127.0.0.1:5432/not_used',
  publicBaseUrl: 'http://localhost:5173',
  port: 3000,
  host: '127.0.0.1',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
  mail: { transport: 'file', outbox: 'not-used' },
};

// Stands in for the database: these tests reach no data.
const db: Database = {
  inOrganisation: () => Promise.reject(new Error('The stub database runs no transaction.')),
  isReachable: () => Promise.resolve(true),
};

const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };
const now = new Date('2026-12-11T09:00:00.000Z');

describe('setSessionCookie', () => {
  function appWriting(expiresAt: Date, clock: Clock = testClock(now)) {
    const token = newToken();
    const routes = defineRoutes().public('POST', '/write', (c, deps) => {
      setSessionCookie(c, { token, expiresAt }, deps.clock);
      return c.body(null, 204);
    });
    const { app } = createApp({
      ...testDependencies({ config, db, log: captureLog().log, clock }),
      routeSets: [routes],
    });
    return { app, token };
  }

  async function cookieWritten(expiresAt: Date): Promise<{ header: string | null; token: string }> {
    const { app, token } = appWriting(expiresAt);
    const response = await app.request('/api/write', { method: 'POST', headers: fromOwnApp });
    expect(response.status).toBe(204);
    return { header: response.headers.get('Set-Cookie'), token };
  }

  it("writes __Host-session, HttpOnly, Secure, SameSite=Lax, Path=/, no Domain, for the session's remaining life", async () => {
    const { header, token } = await cookieWritten(new Date(now.getTime() + 30 * 86_400_000));

    expect(header).toBe(
      `__Host-session=${token}; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
  });

  it.each([
    ['90 days', 90 * 86_400_000, 7_776_000],
    ['10 minutes', 600_000, 600],
    ['a second and a half, rounded down', 1_500, 1],
    ['exactly one second', 1_000, 1],
    ['less than a second', 999, 0],
    ['nothing: the session expires at this instant', 0, 0],
    ['less than nothing: the session has expired', -60_000, 0],
    ['no time at all: an expiry that is not a date', Number.NaN, 0],
  ])(
    'gives a session with %s left a Max-Age of whole seconds, never below 0',
    async (_left, ms, seconds) => {
      const { header } = await cookieWritten(new Date(now.getTime() + ms));

      expect(header).toContain(`; Max-Age=${seconds};`);
    },
  );

  it('counts the remaining life from the injected clock, not the system clock', async () => {
    const clock = testClock(new Date('2031-01-01T00:00:00.000Z'));
    const { app } = appWriting(new Date('2031-01-01T00:10:00.000Z'), clock);

    const response = await app.request('/api/write', { method: 'POST', headers: fromOwnApp });

    expect(response.headers.get('Set-Cookie')).toContain('; Max-Age=600;');
  });
});

describe('clearSessionCookie', () => {
  it('sends __Host-session empty, with Max-Age=0 and the same attributes', async () => {
    const routes = defineRoutes().public('POST', '/clear', (c) => {
      clearSessionCookie(c);
      return c.body(null, 204);
    });
    const { app } = createApp({
      ...testDependencies({ config, db, log: captureLog().log }),
      routeSets: [routes],
    });

    const response = await app.request('/api/clear', { method: 'POST', headers: fromOwnApp });

    expect(response.headers.get('Set-Cookie')).toBe(
      '__Host-session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax',
    );
  });
});

describe('session resolution, before any lookup', () => {
  // The identity lookups of testDependencies fail when called: a request that reaches one is
  // answered as an unexpected error, never as not signed in.
  function appWithFullRoute() {
    const calls: unknown[] = [];
    const routes = defineRoutes().full('GET', '/mine', (c, _deps, actor) => {
      calls.push(actor);
      return c.json({});
    });
    const capture = captureLog();
    const { app } = createApp({
      ...testDependencies({ config, db, log: capture.log }),
      routeSets: [routes],
    });
    return { app, calls, capture };
  }

  async function codeOf(response: Response): Promise<string> {
    return errorEnvelopeSchema.parse(await response.json()).error.code;
  }

  it('answers a request without a cookie not_signed_in, with no lookup', async () => {
    const { app, calls, capture } = appWithFullRoute();

    const response = await app.request('/api/mine');

    expect(response.status).toBe(401);
    expect(await codeOf(response)).toBe('not_signed_in');
    expect(calls).toEqual([]);
    expect(capture.entries.filter((entry) => 'error' in entry)).toEqual([]);
  });

  it.each([
    ['an empty value', '__Host-session='],
    ['42 characters', `__Host-session=${'A'.repeat(42)}`],
    ['44 characters', `__Host-session=${'A'.repeat(44)}`],
    ['a character outside base64url', `__Host-session=${'A'.repeat(42)}+`],
    ['the padding of base64', `__Host-session=${'A'.repeat(42)}=`],
    ['an escaped character that decodes outside base64url', `__Host-session=${'A'.repeat(42)}%2B`],
    ['a token under the name without its prefix', `session=${newToken()}`],
    ['a token under the __Secure- prefix', `__Secure-session=${newToken()}`],
  ])('answers a cookie with %s not_signed_in, with no lookup', async (_what, cookie) => {
    const { app, calls, capture } = appWithFullRoute();

    const response = await app.request('/api/mine', { headers: { Cookie: cookie } });

    expect(response.status).toBe(401);
    expect(await codeOf(response)).toBe('not_signed_in');
    expect(calls).toEqual([]);
    expect(capture.entries.filter((entry) => 'error' in entry)).toEqual([]);
  });

  it('does look up a well-formed token, which these lookups answer by failing', async () => {
    const { app, calls } = appWithFullRoute();

    const response = await app.request('/api/mine', {
      headers: { Cookie: `__Host-session=${newToken()}` },
    });

    expect(response.status).toBe(500);
    expect(await codeOf(response)).toBe('unexpected');
    expect(calls).toEqual([]);
  });
});
