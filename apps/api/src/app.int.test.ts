import { healthResponseSchema } from '@herstelcoach/shared';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { workerDatabase } from '../test-support/databases.ts';
import { testDependencies, testSettings } from '../test-support/dependencies.ts';
import { routesHonoReports } from '../test-support/hono-routes.ts';
import { captureLog } from '../test-support/log-capture.ts';
import { unusedPortUrl } from '../test-support/test-servers.ts';
import { buildApp } from './app.ts';
import { createDatabase, type Database } from './db/database.ts';
import { createAppPool } from './db/pool.ts';
import { largestUploadBytes, uploadContentTypes } from './library/upload-admission.ts';

const pools: Pool[] = [];

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

async function unreachableDatabase(): Promise<Database> {
  const pool = createAppPool(await unusedPortUrl(), captureLog().log, () => {
    throw new Error('The health check must not stop the process.');
  });
  pools.push(pool);
  return createDatabase(pool);
}

describe('GET /api/health', () => {
  it('answers 200 with "reachable" when the database answers', async () => {
    const capture = captureLog();
    const { app } = buildApp(
      testDependencies({ config: testSettings, db: workerDatabase(), log: capture.log }),
    );

    const response = await app.request('/api/health');

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({ database: 'reachable' });
  });

  it('answers 503 with "unreachable" for a database nothing listens on, without passing through onError', async () => {
    const capture = captureLog();
    const { app } = buildApp(
      testDependencies({ config: testSettings, db: await unreachableDatabase(), log: capture.log }),
    );

    const response = await app.request('/api/health');

    expect(response.status).toBe(503);
    expect(healthResponseSchema.parse(await response.json())).toEqual({
      database: 'unreachable',
    });
    // onError would have answered in the error shape and logged an unexpected error; the
    // request line is the only entry.
    expect(capture.entries).toEqual([
      {
        requestId: expect.any(String),
        method: 'GET',
        route: '/api/health',
        status: 503,
        durationMs: expect.any(Number),
      },
    ]);
  });
});

describe('buildApp — registered routes', () => {
  it("registers the health check, sign-in, the two invitation routes, the opening of a setup link and the request and completion of a password reset as public routes, the second step for a second-step session, the two setup routes for a setup session, the session and sign-out routes for any session, the four account routes for a full session, the owner's practitioners routes, the list as an owner read and the six actions as owner changes, the seven clients routes for a full session, and the owner's team-overview routes, the overview as an owner read and its two team changes as owner changes, and the thirteen exercise routes for a full session, the upload among them a stream route and the video file last of them, the client's video file for a full session, the two schema routes for a full session, the client's today, updates-seen and workout routes for a full session, the three trajectory routes for a full session, the team's training route for a full session, and the owner's practice settings, the read as an owner read and the change as an owner change, the change of a client's inactivity days for a full session, and marking a client handled and undoing a mark for a full session", () => {
    const { routes } = buildApp(
      testDependencies({ config: testSettings, db: workerDatabase(), log: captureLog().log }),
    );

    expect(routes).toEqual([
      { method: 'GET', path: '/api/health', kind: 'public' },
      { method: 'POST', path: '/api/auth/sign-in', kind: 'public' },
      { method: 'POST', path: '/api/auth/second-step', kind: 'secondStep' },
      { method: 'POST', path: '/api/auth/setup/start', kind: 'setup' },
      { method: 'POST', path: '/api/auth/setup/confirm', kind: 'setup' },
      { method: 'GET', path: '/api/auth/session', kind: 'anySession' },
      { method: 'POST', path: '/api/auth/sign-out', kind: 'anySession' },
      { method: 'POST', path: '/api/links/invitation/inspect', kind: 'public' },
      { method: 'POST', path: '/api/links/invitation/accept', kind: 'public' },
      { method: 'POST', path: '/api/links/setup/open', kind: 'public' },
      { method: 'POST', path: '/api/password-resets', kind: 'public' },
      { method: 'POST', path: '/api/links/password-reset/complete', kind: 'public' },
      { method: 'GET', path: '/api/me', kind: 'full' },
      { method: 'PUT', path: '/api/me/language', kind: 'full' },
      { method: 'POST', path: '/api/me/password', kind: 'full' },
      { method: 'POST', path: '/api/me/reconfirm', kind: 'full' },
      { method: 'GET', path: '/api/practitioners', kind: 'full', owner: 'read' },
      { method: 'POST', path: '/api/practitioners', kind: 'full', owner: 'change' },
      {
        method: 'POST',
        path: '/api/practitioners/:id/invitation',
        kind: 'full',
        owner: 'change',
      },
      { method: 'POST', path: '/api/practitioners/:id/withdraw', kind: 'full', owner: 'change' },
      { method: 'POST', path: '/api/practitioners/:id/deactivate', kind: 'full', owner: 'change' },
      { method: 'POST', path: '/api/practitioners/:id/reactivate', kind: 'full', owner: 'change' },
      {
        method: 'POST',
        path: '/api/practitioners/:id/second-step/reset',
        kind: 'full',
        owner: 'change',
      },
      { method: 'GET', path: '/api/clients', kind: 'full' },
      { method: 'POST', path: '/api/clients', kind: 'full' },
      { method: 'GET', path: '/api/clients/:clientId', kind: 'full' },
      { method: 'POST', path: '/api/clients/:clientId/invitation', kind: 'full' },
      { method: 'POST', path: '/api/clients/:clientId/team-members', kind: 'full' },
      {
        method: 'DELETE',
        path: '/api/clients/:clientId/team-members/:practitionerId',
        kind: 'full',
      },
      { method: 'GET', path: '/api/active-practitioners', kind: 'full' },
      { method: 'GET', path: '/api/team-overview', kind: 'full', owner: 'read' },
      {
        method: 'POST',
        path: '/api/team-overview/:clientId/members',
        kind: 'full',
        owner: 'change',
      },
      {
        method: 'DELETE',
        path: '/api/team-overview/:clientId/members/:practitionerId',
        kind: 'full',
        owner: 'change',
      },
      { method: 'GET', path: '/api/exercises', kind: 'full' },
      { method: 'POST', path: '/api/exercises', kind: 'full' },
      { method: 'GET', path: '/api/exercises/:exerciseId', kind: 'full' },
      { method: 'PUT', path: '/api/exercises/:exerciseId', kind: 'full' },
      { method: 'POST', path: '/api/exercises/:exerciseId/archive', kind: 'full' },
      { method: 'POST', path: '/api/exercises/:exerciseId/unarchive', kind: 'full' },
      { method: 'PUT', path: '/api/exercises/:exerciseId/video-link', kind: 'full' },
      { method: 'DELETE', path: '/api/exercises/:exerciseId/video', kind: 'full' },
      { method: 'POST', path: '/api/exercises/:exerciseId/video-upload/check', kind: 'full' },
      {
        method: 'PUT',
        path: '/api/exercises/:exerciseId/video-upload',
        kind: 'full',
        streamBody: {
          contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
          maxBytes: 524_288_000,
        },
      },
      { method: 'PUT', path: '/api/exercises/:exerciseId/favourite', kind: 'full' },
      { method: 'DELETE', path: '/api/exercises/:exerciseId/favourite', kind: 'full' },
      { method: 'GET', path: '/api/exercises/:exerciseId/video-file', kind: 'full' },
      { method: 'GET', path: '/api/me/exercises/:exerciseId/video-file', kind: 'full' },
      { method: 'GET', path: '/api/clients/:clientId/schema', kind: 'full' },
      { method: 'PUT', path: '/api/clients/:clientId/schema', kind: 'full' },
      { method: 'GET', path: '/api/me/today', kind: 'full' },
      { method: 'POST', path: '/api/me/updates/seen', kind: 'full' },
      { method: 'GET', path: '/api/me/workouts/:workoutKey', kind: 'full' },
      { method: 'POST', path: '/api/me/trainings', kind: 'full' },
      { method: 'GET', path: '/api/me/trainings', kind: 'full' },
      { method: 'GET', path: '/api/me/trainings/:id', kind: 'full' },
      { method: 'PUT', path: '/api/me/trainings/:id', kind: 'full' },
      { method: 'POST', path: '/api/clients/:clientId/trajectories', kind: 'full' },
      { method: 'PUT', path: '/api/clients/:clientId/trajectories/:trajectoryId', kind: 'full' },
      {
        method: 'POST',
        path: '/api/clients/:clientId/trajectories/:trajectoryId/end',
        kind: 'full',
      },
      { method: 'GET', path: '/api/clients/:clientId/trainings/:trainingId', kind: 'full' },
      { method: 'GET', path: '/api/practice-settings', kind: 'full', owner: 'read' },
      { method: 'PUT', path: '/api/practice-settings', kind: 'full', owner: 'change' },
      { method: 'GET', path: '/api/clients/:clientId/overview', kind: 'full' },
      { method: 'GET', path: '/api/clients/:clientId/feed', kind: 'full' },
      { method: 'PUT', path: '/api/clients/:clientId/inactivity-days', kind: 'full' },
      { method: 'POST', path: '/api/clients/:clientId/handled', kind: 'full' },
      { method: 'POST', path: '/api/clients/:clientId/handled/:markId/undo', kind: 'full' },
    ]);
  });

  it('holds exactly one stream route, the upload, registered with the largest size and the declared types upload-admission.ts writes', () => {
    const { routes } = buildApp(
      testDependencies({ config: testSettings, db: workerDatabase(), log: captureLog().log }),
    );

    const streamRoutes = routes.filter((route) => route.streamBody !== undefined);

    expect(streamRoutes).toEqual([
      {
        method: 'PUT',
        path: '/api/exercises/:exerciseId/video-upload',
        kind: 'full',
        streamBody: { contentTypes: uploadContentTypes, maxBytes: largestUploadBytes },
      },
    ]);
  });

  it('lists exactly what Hono reports as registered', () => {
    const { app, routes } = buildApp(
      testDependencies({ config: testSettings, db: workerDatabase(), log: captureLog().log }),
    );

    expect(routesHonoReports(app)).toEqual(routes.map(({ method, path }) => ({ method, path })));
  });
});
