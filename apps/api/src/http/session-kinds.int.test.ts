import { randomUUID } from 'node:crypto';
import { errorEnvelopeSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { workerAppPool, workerDatabase } from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import { twoOrganisations } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { appRouteSets, buildApp } from '../app.ts';
import type { Config } from '../config.ts';
import { createIdentity } from '../db/identity.ts';
import { createApp } from './create-app.ts';
import { defineRoutes, type RouteSet } from './routes.ts';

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

type PendingKind = 'second_step' | 'setup';

// The routes the design lists as taking each of the two pending kinds of session: the second-step
// route, the two setup routes, and the two routes that take a session of any kind. Every other
// route that is not public must refuse them.
const designAccepts: Record<PendingKind, readonly string[]> = {
  second_step: ['POST /api/auth/second-step', 'GET /api/auth/session', 'POST /api/auth/sign-out'],
  setup: [
    'POST /api/auth/setup/start',
    'POST /api/auth/setup/confirm',
    'GET /api/auth/session',
    'POST /api/auth/sign-out',
  ],
};

const clock = testClock(new Date('2026-12-11T09:00:00.000Z'));

function dependencies() {
  return testDependencies({
    config,
    db: workerDatabase(),
    identity: createIdentity(workerAppPool()),
    clock,
    log: captureLog().log,
  });
}

/**
 * Calls every route of `built` that is not public with a new second-step and a new setup session,
 * and lists each answer that departs from the design: a route on its list that refused the
 * session, or a route not on it that did not answer `not_signed_in`.
 */
async function departuresFromTheDesign(built: ReturnType<typeof createApp>): Promise<string[]> {
  const [organisation] = await twoOrganisations();
  const departures: string[] = [];
  // A method and path registered twice is answered by its first registration: it is called once.
  const called = new Set<string>();
  const routes = built.routes.filter(({ method, path }) => {
    const first = !called.has(`${method} ${path}`);
    called.add(`${method} ${path}`);
    return first;
  });
  for (const route of routes.filter(({ kind }) => kind !== 'public')) {
    for (const kind of ['second_step', 'setup'] as const) {
      const { cookie } = await signInAs(organisation, 'practitioner', { clock, kind });
      const response = await built.app.request(route.path.replaceAll(/:\w+/g, randomUUID()), {
        method: route.method,
        headers:
          route.method === 'GET'
            ? { Cookie: cookie }
            : { Cookie: cookie, 'Content-Type': 'application/json', Origin: config.publicBaseUrl },
        ...(route.method === 'GET' ? {} : { body: '{}' }),
      });
      const refused =
        response.status === 401 &&
        errorEnvelopeSchema.parse(await response.json()).error.code === 'not_signed_in';
      const listed = designAccepts[kind].includes(`${route.method} ${route.path}`);
      if (refused === listed) {
        departures.push(
          `${route.method} ${route.path} ${refused ? 'refused' : 'did not refuse'} a ${kind} session`,
        );
      }
    }
  }
  return departures;
}

describe('the session kinds, on every registered route that is not public', () => {
  it('reads the routes from the app, which has routes that are not public', () => {
    const { routes } = buildApp(dependencies());

    expect(routes.filter(({ kind }) => kind !== 'public').length).toBeGreaterThan(0);
  });

  it('refuses a second-step and a setup session everywhere but on the routes the design lists for each', async () => {
    expect(await departuresFromTheDesign(buildApp(dependencies()))).toEqual([]);
  });

  it.each<[string, RouteSet, string[]]>([
    [
      'a route the design gives a full session, registered for any session',
      defineRoutes().anySession('GET', '/clients', (c) => c.json({})),
      [
        'GET /api/clients did not refuse a second_step session',
        'GET /api/clients did not refuse a setup session',
      ],
    ],
    [
      'a setup route registered for the second-step session',
      defineRoutes().secondStep('POST', '/auth/setup/start', (c) => c.json({})),
      [
        'POST /api/auth/setup/start did not refuse a second_step session',
        'POST /api/auth/setup/start refused a setup session',
      ],
    ],
    [
      'a route with a parameter, registered for the setup session',
      defineRoutes().setup('PUT', '/clients/:clientId', (c) => c.json({})),
      ['PUT /api/clients/:clientId did not refuse a setup session'],
    ],
  ])('fails on %s', async (_what, wrong, expected) => {
    // The wrong registration comes first, so that it is the one that answers where the app has
    // the route already.
    const built = createApp({ ...dependencies(), routeSets: [wrong, ...appRouteSets] });

    expect(await departuresFromTheDesign(built)).toEqual(expected);
  });
});
