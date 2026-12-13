import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { workerAppPool, workerDatabase } from '../../test-support/databases.ts';
import { testDependencies } from '../../test-support/dependencies.ts';
import { type Organisation, twoOrganisations } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import { type SignedInPerson, type SignInOptions, signInAs } from '../../test-support/sign-in.ts';
import { type Actor, isActor } from '../access/actor.ts';
import {
  isOwnerChangeScope,
  isOwnerScope,
  type OwnerChangeScope,
  type OwnerScope,
} from '../access/authorise.ts';
import { appRouteSets, buildApp } from '../app.ts';
import { createIdentity } from '../db/identity.ts';
import { createApp } from './create-app.ts';
import {
  type AppEnv,
  defineRoutes,
  type HandlerSettings,
  type RegisteredRoute,
  type SignedInDependencies,
} from './routes.ts';

// Whether the server's own app registers ownerChange routes. Off, the stale-code test below reads
// the fixture's routes alone, and the server's registry must hold none. On, the test reads the
// server's ownerChange routes beside the fixture's, and fails when the server's registry holds none,
// so that it cannot pass on an empty list.
const serverRegistersOwnerChangeRoutes = false;

const config: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

const moment = new Date('2026-12-13T09:00:00.000Z');
const minute = 60_000;
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };

/** What a fixture handler was handed, recorded when it runs: its own trace. */
type Run = {
  readonly route: string;
  readonly actor: Actor;
  readonly scope: OwnerScope | OwnerChangeScope;
  readonly deps: readonly string[];
};

/** One owner route of each method, each handler recording that it ran and what it was handed. */
function fixtureRoutes(runs: Run[]) {
  const recording =
    (route: string) =>
    (
      c: Context<AppEnv>,
      deps: SignedInDependencies,
      actor: Actor,
      scope: OwnerScope | OwnerChangeScope,
    ): Response => {
      runs.push({ route, actor, scope, deps: Object.keys(deps).sort() });
      return c.json({ ran: route });
    };
  return defineRoutes()
    .ownerRead('GET', '/owner-fixture/things', recording('GET /api/owner-fixture/things'))
    .ownerChange('POST', '/owner-fixture/things', recording('POST /api/owner-fixture/things'))
    .ownerChange(
      'PUT',
      '/owner-fixture/things/:thingId',
      recording('PUT /api/owner-fixture/things/:thingId'),
    )
    .ownerChange(
      'PATCH',
      '/owner-fixture/things/:thingId',
      recording('PATCH /api/owner-fixture/things/:thingId'),
    )
    .ownerChange(
      'DELETE',
      '/owner-fixture/things/:thingId',
      recording('DELETE /api/owner-fixture/things/:thingId'),
    );
}

const fixtureChanges = [
  'POST /api/owner-fixture/things',
  'PUT /api/owner-fixture/things/:thingId',
  'PATCH /api/owner-fixture/things/:thingId',
  'DELETE /api/owner-fixture/things/:thingId',
];

function dependencies(clock: TestClock) {
  return testDependencies({
    config,
    db: workerDatabase(),
    log: captureLog().log,
    clock,
    identity: createIdentity(workerAppPool()),
  });
}

/** The fixture app at `moment`, on this worker's database, and the trace of its handlers. */
function setUp({ withServerRoutes = false } = {}) {
  const clock = testClock(moment);
  const runs: Run[] = [];
  const built = createApp({
    ...dependencies(clock),
    routeSets: [fixtureRoutes(runs), ...(withServerRoutes ? appRouteSets : [])],
  });
  return { ...built, clock, runs };
}

/** Calls `route` as its registry lists it, a parameter replaced by an id, with `cookie` if given. */
function call(app: ReturnType<typeof createApp>['app'], route: RegisteredRoute, cookie?: string) {
  const headers = {
    ...(cookie === undefined ? {} : { Cookie: cookie }),
    ...(route.method === 'GET' ? {} : fromOwnApp),
  };
  return app.request(route.path.replaceAll(/:\w+/g, randomUUID()), {
    method: route.method,
    headers,
    ...(route.method === 'GET' ? {} : { body: '{}' }),
  });
}

function signedInAt(clock: TestClock, organisation: Organisation) {
  return (person: SignedInPerson, options: Omit<SignInOptions, 'clock'> = {}) =>
    signInAs(organisation, person, { clock, ...options });
}

const ago = (ms: number): Date => new Date(moment.getTime() - ms);
const key = ({ method, path }: RegisteredRoute): string => `${method} ${path}`;

describe('the owner route methods — the owner', () => {
  it.each([
    ['never entered', null],
    ['15 minutes and one millisecond old', ago(15 * minute + 1)],
    ['entered just now', moment],
  ])(
    'runs the owner read for an owner whose last code is %s, handing it the actor, the owner scope and the signed-in dependencies',
    async (_when, secondStepAt) => {
      const { app, routes, clock, runs } = setUp();
      const [organisation] = await twoOrganisations();
      const owner = await signedInAt(clock, organisation)('owner', { secondStepAt });
      const read = routes.filter(({ owner }) => owner === 'read');

      expect(read.map(key)).toEqual(['GET /api/owner-fixture/things']);
      const response = await call(app, read[0] as RegisteredRoute, owner.cookie);

      expect(response.status).toBe(200);
      expect(runs).toHaveLength(1);
      const run = runs[0];
      expect(isActor(run?.actor)).toBe(true);
      expect(run?.actor.account.id).toBe(owner.account.id);
      expect(isOwnerScope(run?.scope)).toBe(true);
      expect(isOwnerChangeScope(run?.scope)).toBe(false);
      expect(run?.scope.account.id).toBe(owner.account.id);
      expect(run?.deps).toEqual(['background', 'clock', 'config', 'db', 'log', 'mailer']);
    },
  );

  it.each([
    ['entered just now', moment],
    ['exactly 15 minutes old', ago(15 * minute)],
  ])(
    'runs each owner change for an owner whose last code is %s, handing it the actor and the owner change scope',
    async (_when, secondStepAt) => {
      const { app, routes, clock, runs } = setUp();
      const [organisation] = await twoOrganisations();
      const owner = await signedInAt(clock, organisation)('owner', { secondStepAt });
      const changes = routes.filter(({ owner }) => owner === 'change');

      expect(changes.map(key)).toEqual(fixtureChanges);
      for (const route of changes) {
        expect((await call(app, route, owner.cookie)).status, key(route)).toBe(200);
      }

      expect(runs.map(({ route }) => route)).toEqual(fixtureChanges);
      for (const { route, actor, scope, deps } of runs) {
        expect(isActor(actor), route).toBe(true);
        expect(actor.account.id, route).toBe(owner.account.id);
        expect(isOwnerChangeScope(scope), route).toBe(true);
        expect(isOwnerScope(scope), route).toBe(false);
        expect(scope.account.id, route).toBe(owner.account.id);
        expect(deps, route).toEqual(['background', 'clock', 'config', 'db', 'log', 'mailer']);
      }
    },
  );
});

describe('the owner route methods — every other caller, answered before the handler runs', () => {
  const fresh = { secondStepAt: moment };

  it.each<
    [string, (signIn: ReturnType<typeof signedInAt>) => Promise<string | undefined>, number, string]
  >([
    ['nobody signed in', async () => undefined, 401, 'not_signed_in'],
    [
      'the owner with a second-step session',
      async (signIn) => (await signIn('owner', { kind: 'second_step', ...fresh })).cookie,
      401,
      'not_signed_in',
    ],
    [
      'the owner with a setup session',
      async (signIn) => (await signIn('owner', { kind: 'setup', ...fresh })).cookie,
      401,
      'not_signed_in',
    ],
    ['a client', async (signIn) => (await signIn('client')).cookie, 403, 'not_allowed'],
    [
      'a practitioner without the owner mark, their last code fresh',
      async (signIn) => (await signIn('practitioner', fresh)).cookie,
      403,
      'not_allowed',
    ],
  ])(
    'answers %s as the access matrix says, on every route',
    async (_who, cookieOf, status, code) => {
      const { app, routes, clock, runs } = setUp();
      const [organisation] = await twoOrganisations();
      const cookie = await cookieOf(signedInAt(clock, organisation));

      expect(routes).toHaveLength(5);
      for (const route of routes) {
        const response = await call(app, route, cookie);
        expect(response.status, key(route)).toBe(status);
        expect(await errorCodeOf(response), key(route)).toBe(code);
      }
      expect(runs).toEqual([]);
    },
  );
});

describe('the stale-code test, over every ownerChange route of the registry', () => {
  it('finds the ownerChange routes in the registry, and no others', () => {
    const { routes } = setUp({ withServerRoutes: serverRegistersOwnerChangeRoutes });

    const changes = routes.filter(({ owner }) => owner === 'change').map(key);

    expect(changes).toEqual(expect.arrayContaining(fixtureChanges));
    expect(changes).not.toContain('GET /api/owner-fixture/things');
  });

  it("holds the server's own ownerChange routes exactly when this file says the server registers some", () => {
    const { routes } = buildApp(dependencies(testClock(moment)));

    const ofServer = routes.filter(({ owner }) => owner === 'change');

    expect(ofServer.length > 0).toBe(serverRegistersOwnerChangeRoutes);
  });

  it.each([
    ['15 minutes and one millisecond old', ago(15 * minute + 1)],
    ['never entered', null],
  ])(
    'answers second_step_required on each, for an owner whose last code is %s, and runs no handler',
    async (_when, secondStepAt) => {
      const { app, routes, clock, runs } = setUp({
        withServerRoutes: serverRegistersOwnerChangeRoutes,
      });
      const [organisation] = await twoOrganisations();
      const owner = await signedInAt(clock, organisation)('owner', { secondStepAt });
      const changes = routes.filter(({ owner }) => owner === 'change');

      expect(changes.length).toBeGreaterThanOrEqual(fixtureChanges.length);
      for (const route of changes) {
        const response = await call(app, route, owner.cookie);
        expect(response.status, key(route)).toBe(403);
        expect(await errorCodeOf(response), key(route)).toBe('second_step_required');
      }
      expect(runs).toEqual([]);
    },
  );
});
