import { errorEnvelopeSchema } from '@herstelcoach/shared';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  organisationSource,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import { makeAccount, makeSession, twoOrganisations } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { unusedPortUrl } from '../../test-support/test-servers.ts';
import { isActor } from '../access/actor.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import { createSession } from '../accounts/sessions.service.ts';
import type { Config } from '../config.ts';
import { createIdentity } from '../db/identity.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { createAppPool } from '../db/pool.ts';
import type { Log } from '../log.ts';
import { createApp } from './create-app.ts';
import { defineRoutes, type HttpMethod, type RouteSet } from './routes.ts';
import { setSessionCookie } from './session.ts';

const config: Config = {
  appEnv: 'test',
  databaseUrl: 'postgres://not-used',
  publicBaseUrl: 'http://localhost:5173',
  port: 3000,
  host: 'localhost',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
  mail: { transport: 'file', outbox: 'not-used' },
  video: { dir: '/not-used', ffmpegPath: '/not-used', ffprobePath: '/not-used' },
};

const start = new Date('2026-12-11T09:00:00.000Z');
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };

const pools: Pool[] = [];

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

type Received = { route: string; deps: string[]; frozen: boolean; session: unknown };

/**
 * A route of each kind, each answering 200 and recording what its handler was given: the names
 * of its dependencies and the session it received.
 */
function recordingRoutes(received: Received[]): RouteSet {
  const record = (route: string, deps: { config: object }, session?: unknown) => {
    received.push({
      route,
      deps: Object.keys(deps).sort(),
      frozen: Object.isFrozen(deps) && Object.isFrozen(deps.config),
      session,
    });
  };
  return defineRoutes()
    .public('GET', '/public', (c, deps) => {
      record('public', deps);
      return c.json({});
    })
    .full('GET', '/full', (c, deps, actor) => {
      record('full', deps, actor);
      return c.json({});
    })
    .secondStep('POST', '/second-step', (c, deps, pending) => {
      record('secondStep', deps, pending);
      return c.json({});
    })
    .setup('POST', '/setup', (c, deps, pending) => {
      record('setup', deps, pending);
      return c.json({});
    })
    .anySession('GET', '/any', (c, deps, session) => {
      record('anySession', deps, session);
      return c.json({});
    });
}

const gated: readonly { kind: string; method: HttpMethod; path: string }[] = [
  { kind: 'full', method: 'GET', path: '/api/full' },
  { kind: 'secondStep', method: 'POST', path: '/api/second-step' },
  { kind: 'setup', method: 'POST', path: '/api/setup' },
  { kind: 'anySession', method: 'GET', path: '/api/any' },
];

function build(clock: TestClock, log: Log = captureLog().log) {
  const received: Received[] = [];
  const { app } = createApp({
    ...testDependencies({
      config,
      db: workerDatabase(),
      identity: createIdentity(workerAppPool()),
      clock,
      log,
    }),
    routeSets: [recordingRoutes(received)],
  });
  const call = (method: HttpMethod, path: string, cookie?: string) =>
    app.request(path, {
      method,
      headers: {
        ...(method === 'GET' ? {} : fromOwnApp),
        ...(cookie === undefined ? {} : { Cookie: cookie }),
      },
    });
  return { app, received, call };
}

async function codeOf(response: Response): Promise<string> {
  return errorEnvelopeSchema.parse(await response.json()).error.code;
}

const signedInDeps = ['background', 'clock', 'config', 'db', 'log', 'mailer'];

describe('session resolution — what a route of each kind receives', () => {
  it('gives a full route an Actor of the session, and dependencies without identity and attempts', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const secondStepAt = new Date('2026-12-11T08:55:00.000Z');
    const owner = await signInAs(organisation, 'owner', {
      clock,
      secondStepAt,
      account: { name: 'Noor Eigenaar', language: 'en' },
    });
    const { received, call } = build(clock);

    const response = await call('GET', '/api/full', owner.cookie);

    expect(response.status).toBe(200);
    expect(received).toHaveLength(1);
    const [{ deps, session: actor }] = received as [Received];
    expect(deps).toEqual(signedInDeps);
    expect(isActor(actor)).toBe(true);
    const { organisation: ref, ...rest } = actor as { organisation: unknown };
    expect(organisationIdOf(ref)).toBe(organisation.id);
    expect(rest).toEqual({
      account: {
        id: owner.account.id,
        role: 'practitioner',
        isOwner: true,
        name: 'Noor Eigenaar',
        language: 'en',
      },
      session: { id: owner.session.id, secondStepAt },
    });
  });

  it.each([
    ['second_step', 'secondStep', '/api/second-step', '2026-12-11T09:10:00.000Z'],
    ['setup', 'setup', '/api/setup', '2026-12-11T09:30:00.000Z'],
  ] as const)(
    'gives a %s session to its own route as a pending session, with attempts but no identity',
    async (kind, route, path, expiry) => {
      const [organisation] = await twoOrganisations();
      const clock = testClock(start);
      const signedIn = await signInAs(organisation, 'practitioner', { clock, kind });
      const { received, call } = build(clock);

      const response = await call('POST', path, signedIn.cookie);

      expect(response.status).toBe(200);
      const [{ route: reached, deps, session: pending }] = received as [Received];
      expect(reached).toBe(route);
      expect(deps).toEqual([...signedInDeps, 'attempts'].sort());
      expect(isActor(pending)).toBe(false);
      const { organisation: ref, ...rest } = pending as { organisation: unknown };
      expect(organisationIdOf(ref)).toBe(organisation.id);
      expect(rest).toEqual({
        account: { id: signedIn.account.id, email: signedIn.account.email },
        session: { id: signedIn.session.id, kind, expiresAt: new Date(expiry) },
      });
    },
  );

  it('gives an any-session route the Actor of a full session and the pending session of the others', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const { received, call } = build(clock);

    for (const kind of ['full', 'second_step', 'setup'] as const) {
      const signedIn = await signInAs(organisation, 'practitioner', { clock, kind });
      expect((await call('GET', '/api/any', signedIn.cookie)).status).toBe(200);
    }

    expect(received.map(({ deps }) => deps)).toEqual([signedInDeps, signedInDeps, signedInDeps]);
    expect(received.map(({ session }) => isActor(session))).toEqual([true, false, false]);
    expect(
      received.map(({ session }) => (session as { session: { kind?: string } }).session.kind),
    ).toEqual([undefined, 'second_step', 'setup']);
  });

  it('gives a public route every dependency and no session, whatever cookie comes with it', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const signedIn = await signInAs(organisation, 'client', { clock });
    const { received, call } = build(clock);

    expect((await call('GET', '/api/public')).status).toBe(200);
    expect((await call('GET', '/api/public', signedIn.cookie)).status).toBe(200);

    const everything = {
      route: 'public',
      deps: [...signedInDeps, 'attempts', 'identity'].sort(),
      frozen: true,
      session: undefined,
    };
    expect(received).toEqual([everything, everything]);
  });

  it('hands every kind of route dependencies and settings that a handler cannot change', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const { received, call } = build(clock);
    const cookieOf = async (kind: 'full' | 'second_step' | 'setup') =>
      (await signInAs(organisation, 'practitioner', { clock, kind })).cookie;

    await call('GET', '/api/public');
    await call('GET', '/api/full', await cookieOf('full'));
    await call('POST', '/api/second-step', await cookieOf('second_step'));
    await call('POST', '/api/setup', await cookieOf('setup'));
    await call('GET', '/api/any', await cookieOf('full'));

    expect(received.map(({ route, frozen }) => [route, frozen])).toEqual([
      ['public', true],
      ['full', true],
      ['secondStep', true],
      ['setup', true],
      ['anySession', true],
    ]);
  });
});

describe('session resolution — the gate', () => {
  const accepts: Record<string, readonly string[]> = {
    none: [],
    full: ['full', 'anySession'],
    second_step: ['secondStep', 'anySession'],
    setup: ['setup', 'anySession'],
  };

  it.each(['none', 'full', 'second_step', 'setup'] as const)(
    'with %s: lets through only the routes registered for it, and answers the others not_signed_in before their handler runs',
    async (held) => {
      const [organisation] = await twoOrganisations();
      const clock = testClock(start);
      const { received, call } = build(clock);

      for (const route of gated) {
        const cookie =
          held === 'none'
            ? undefined
            : (await signInAs(organisation, 'practitioner', { clock, kind: held })).cookie;
        const response = await call(route.method, route.path, cookie);
        if (accepts[held]?.includes(route.kind)) {
          expect(response.status, route.kind).toBe(200);
        } else {
          expect(response.status, route.kind).toBe(401);
          expect(await codeOf(response), route.kind).toBe('not_signed_in');
        }
      }

      expect(received.map(({ route }) => route)).toEqual(accepts[held]);
    },
  );

  it('answers a HEAD request to a route that needs a session as it answers the GET: not signed in', async () => {
    const { app, received } = build(testClock(start));

    const response = await app.request('/api/full', { method: 'HEAD' });

    expect(response.status).toBe(401);
    expect(received).toEqual([]);
  });
});

describe('session resolution — a session that cannot be used', () => {
  async function fullRouteAnswer(cookie: string, clock: TestClock): Promise<number> {
    const { call } = build(clock);
    return (await call('GET', '/api/full', cookie)).status;
  }

  it('signs in up to one millisecond before the expiry, and not at the expiry itself', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const signedIn = await signInAs(organisation, 'client', { clock });
    const expiresAt = signedIn.session.expiresAt.getTime();

    clock.advance(expiresAt - start.getTime() - 1);
    expect(await fullRouteAnswer(signedIn.cookie, clock)).toBe(200);
    clock.advance(1);
    expect(await fullRouteAnswer(signedIn.cookie, clock)).toBe(401);
  });

  it('refuses an ended session, and accepts one of the same account that has not ended', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const account = await makeAccount(organisation, { role: 'client' });
    const expiresAt = new Date('2027-01-01T00:00:00.000Z');
    const open = await makeSession(account, { expiresAt });
    const ended = await makeSession(account, { expiresAt, endedAt: new Date(start.getTime() - 1) });

    expect(await fullRouteAnswer(`__Host-session=${open.token}`, clock)).toBe(200);
    expect(await fullRouteAnswer(`__Host-session=${ended.token}`, clock)).toBe(401);
  });

  it('refuses the session of an account once it is deactivated, and accepts it while the account is active', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const signedIn = await signInAs(organisation, 'practitioner', { clock });
    expect(await fullRouteAnswer(signedIn.cookie, clock)).toBe(200);

    await workerOwnerPool().query("update accounts set state = 'deactivated' where id = $1", [
      signedIn.account.id,
    ]);

    expect(await fullRouteAnswer(signedIn.cookie, clock)).toBe(401);
  });

  it('refuses a well-formed token that names no session', async () => {
    const clock = testClock(start);

    expect(await fullRouteAnswer(`__Host-session=${newToken()}`, clock)).toBe(401);
  });

  it('sends no cookie back with a refusal', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const account = await makeAccount(organisation);
    const ended = await makeSession(account, { expiresAt: new Date('2027-01-01'), endedAt: start });
    const { call } = build(clock);

    const response = await call('GET', '/api/full', `__Host-session=${ended.token}`);

    expect(response.status).toBe(401);
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });
});

describe('session resolution — what it takes from the cookie', () => {
  it('resolves each session to its own organisation, for two organisations', async () => {
    const [first, second] = await twoOrganisations();
    const clock = testClock(start);
    const inFirst = await signInAs(first, 'practitioner', { clock });
    const inSecond = await signInAs(second, 'practitioner', { clock });
    const { received, call } = build(clock);

    await call('GET', '/api/full', inFirst.cookie);
    await call('GET', '/api/full', inSecond.cookie);

    const sessions = received.map(
      ({ session }) =>
        session as {
          organisation: unknown;
          account: { id: string };
        },
    );
    expect(sessions.map(({ organisation }) => organisationIdOf(organisation))).toEqual([
      first.id,
      second.id,
    ]);
    expect(sessions.map(({ account }) => account.id)).toEqual([
      inFirst.account.id,
      inSecond.account.id,
    ]);
  });

  it('takes the session from __Host-session among other cookies, one of them named session', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const signedIn = await signInAs(organisation, 'client', { clock });
    const { received, call } = build(clock);

    const response = await call(
      'GET',
      '/api/full',
      `session=${newToken()}; language=nl; ${signedIn.cookie}; other=1`,
    );

    expect(response.status).toBe(200);
    expect(
      received.map(({ session }) => (session as { account: { id: string } }).account.id),
    ).toEqual([signedIn.account.id]);
  });

  it('reads back the cookie setSessionCookie writes for a session createSession made', async () => {
    const [organisation] = await twoOrganisations();
    const account = await makeAccount(organisation, { role: 'client' });
    const holder = { ...organisationSource(organisation), account: { id: account.id } };
    const writing = defineRoutes().public('POST', '/write', async (c, { db, clock }) => {
      const made = await db.inOrganisation(holder, (ctx) =>
        createSession(ctx, holder, 'full', {}, clock),
      );
      setSessionCookie(c, made, clock);
      return c.body(null, 204);
    });
    const received: Received[] = [];
    const { app } = createApp({
      ...testDependencies({
        config,
        db: workerDatabase(),
        identity: createIdentity(workerAppPool()),
        clock: testClock(start),
        log: captureLog().log,
      }),
      routeSets: [writing, recordingRoutes(received)],
    });

    const written = await app.request('/api/write', { method: 'POST', headers: fromOwnApp });
    // What a browser sends back: the name and value, without the attributes.
    const [pair = ''] = (written.headers.get('Set-Cookie') ?? '').split(';', 1);
    const response = await app.request('/api/full', { headers: { Cookie: pair } });

    expect(pair).toMatch(/^__Host-session=[A-Za-z0-9_-]{43}$/);
    expect(response.status).toBe(200);
    const [reached] = received;
    expect((reached?.session as { account: { id: string } } | undefined)?.account.id).toBe(
      account.id,
    );
  });

  it('answers a database failure during resolution as an unexpected error on every route, a public one included, never as signed in, and logs its class and code without the token', async () => {
    const capture = captureLog();
    const pool = createAppPool(await unusedPortUrl(), capture.log, () => {
      throw new Error('Session resolution must not stop the process.');
    });
    pools.push(pool);
    const received: Received[] = [];
    const { app } = createApp({
      ...testDependencies({
        config,
        db: workerDatabase(),
        identity: createIdentity(pool),
        clock: testClock(start),
        log: capture.log,
      }),
      routeSets: [recordingRoutes(received)],
    });
    const token = newToken();

    // A public route too: resolution runs on every path, before the route is known.
    const responses = [
      await app.request('/api/full', { headers: { Cookie: `__Host-session=${token}` } }),
      await app.request('/api/any', { headers: { Cookie: `__Host-session=${token}` } }),
      await app.request('/api/public', { headers: { Cookie: `__Host-session=${token}` } }),
    ];

    for (const response of responses) {
      expect(response.status).toBe(500);
      expect(await codeOf(response)).toBe('unexpected');
      expect(capture.entries).toContainEqual({
        requestId: response.headers.get('X-Request-Id'),
        error: expect.any(String),
        code: 'ECONNREFUSED',
      });
    }
    expect(received).toEqual([]);
    expect(JSON.stringify(capture.entries)).not.toContain(token);
  });

  it('writes no token to the log', async () => {
    const [organisation] = await twoOrganisations();
    const clock = testClock(start);
    const capture = captureLog();
    const { call } = build(clock, capture.log);
    const signedIn = await signInAs(organisation, 'practitioner', { clock });
    const ended = await makeSession(signedIn.account, {
      expiresAt: new Date('2027-01-01'),
      endedAt: start,
    });

    await call('GET', '/api/full', signedIn.cookie);
    await call('GET', '/api/full', `__Host-session=${ended.token}`);
    await call('POST', '/api/setup', signedIn.cookie);

    expect(capture.entries).toHaveLength(3);
    const logged = JSON.stringify(capture.entries);
    for (const token of [signedIn.session.token, ended.token]) {
      expect(logged).not.toContain(token);
      expect(logged).not.toContain(tokenHash(token).toString('hex'));
      expect(logged).not.toContain(tokenHash(token).toString('base64'));
    }
  });
});
