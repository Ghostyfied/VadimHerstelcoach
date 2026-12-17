import { errorEnvelopeSchema } from '@herstelcoach/shared';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Context } from 'hono';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import { testDependencies } from '../../test-support/dependencies.ts';
import { routesHonoReports } from '../../test-support/hono-routes.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { buildApp } from '../app.ts';
import type { Config } from '../config.ts';
import type { Database } from '../db/database.ts';
import {
  ConflictError,
  InvalidInputError,
  NotAllowedError,
  NotFoundError,
  NotSignedInError,
} from '../errors.ts';
import type { Log } from '../log.ts';
import { createApp } from './create-app.ts';
import { defineRoutes, type RouteDependencies, type RouteSet } from './routes.ts';

const config: Config = {
  appEnv: 'test',
  databaseUrl: 'postgres://herstelcoach_app@127.0.0.1:5432/not_used',
  publicBaseUrl: 'http://localhost:5173',
  port: 3000,
  host: '127.0.0.1',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
  mail: { transport: 'file', outbox: 'not-used' },
  video: { dir: '/not-used', ffmpegPath: '/not-used', ffprobePath: '/not-used' },
};

// Stands in for the database: these tests reach no data.
const db: Database = {
  inOrganisation: () => Promise.reject(new Error('The stub database runs no transaction.')),
  isReachable: () => Promise.resolve(true),
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function build(routeSets: readonly RouteSet[], log: Log = captureLog().log) {
  return createApp({ ...testDependencies({ config, db, log }), routeSets });
}

async function envelopeOf(response: Response) {
  return errorEnvelopeSchema.parse(await response.json());
}

// What the cross-site request check asks of a request that is not a GET or HEAD.
const fromOwnApp = { 'Content-Type': 'application/json', Origin: config.publicBaseUrl };

describe('createApp — errors', () => {
  const errorCases = [
    { name: 'NotSignedInError', error: NotSignedInError, code: 'not_signed_in', status: 401 },
    { name: 'NotFoundError', error: NotFoundError, code: 'not_found', status: 404 },
    { name: 'NotAllowedError', error: NotAllowedError, code: 'not_allowed', status: 403 },
    { name: 'InvalidInputError', error: InvalidInputError, code: 'invalid_input', status: 400 },
    { name: 'ConflictError', error: ConflictError, code: 'conflict', status: 409 },
  ] as const;

  it.each(errorCases)(
    'answers a thrown $name with its code, its status and the shared shape',
    async ({ error, code, status }) => {
      const routes = defineRoutes().public('GET', '/throws', () => {
        throw new error('Developer message for this case.');
      });
      const { app } = build([routes]);

      const response = await app.request('/api/throws');

      expect(response.status).toBe(status);
      expect(await envelopeOf(response)).toEqual({
        error: { code, message: 'Developer message for this case.' },
      });
    },
  );

  it('answers an unknown path with not_found in the shared shape', async () => {
    const { app } = build([defineRoutes().public('GET', '/things', (c) => c.json({}))]);

    const response = await app.request('/api/nothing-here');

    expect(response.status).toBe(404);
    expect((await envelopeOf(response)).error.code).toBe('not_found');
  });

  it('answers a known path with another method with not_found in the shared shape', async () => {
    const { app } = build([defineRoutes().public('GET', '/things', (c) => c.json({}))]);

    const response = await app.request('/api/things', { method: 'DELETE', headers: fromOwnApp });

    expect(response.status).toBe(404);
    expect((await envelopeOf(response)).error.code).toBe('not_found');
  });

  it('answers an error of any other class with unexpected and one fixed message', async () => {
    const routes = defineRoutes()
      .public('GET', '/type-error', () => {
        throw new TypeError('first message');
      })
      .public('GET', '/plain-error', () => {
        throw new Error('second message');
      });
    const { app } = build([routes]);

    const first = await app.request('/api/type-error');
    const second = await app.request('/api/plain-error');

    expect(first.status).toBe(500);
    expect(second.status).toBe(500);
    const firstEnvelope = await envelopeOf(first);
    expect(firstEnvelope.error.code).toBe('unexpected');
    expect(await envelopeOf(second)).toEqual(firstEnvelope);
    expect(JSON.stringify(firstEnvelope)).not.toContain('first message');
  });

  it('answers a thrown value that is not an error with unexpected, and logs none of it', async () => {
    const marker = 'marker-thrown-value-3b7d';
    const capture = captureLog();
    const routes = defineRoutes().public('GET', '/throws-value', () => {
      throw { detail: marker };
    });
    const { app } = build([routes], capture.log);

    const response = await app.request('/api/throws-value');

    expect(response.status).toBe(500);
    const text = await response.text();
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe('unexpected');
    expect(text).not.toContain(marker);
    expect(JSON.stringify(capture.entries)).not.toContain(marker);
  });
});

describe('createApp — what an unexpected error leaves in the log', () => {
  it.each([
    ["the error's own, as Node.js gives a failed connection", { code: 'ECONNREFUSED' }, undefined],
    ['that of the database error a failed statement wraps', {}, '23505'],
  ])('logs a short code beside the class: %s', async (_whose, own, ofCause) => {
    const capture = captureLog();
    const routes = defineRoutes().public('GET', '/fails', () => {
      const cause = Object.assign(new DatabaseError('duplicate key', 0, 'error'), {
        code: ofCause,
      });
      throw Object.assign(new DrizzleQueryError('select 1', [], cause), own);
    });
    const { app } = build([routes], capture.log);

    const response = await app.request('/api/fails');

    expect(capture.entries).toContainEqual({
      requestId: response.headers.get('X-Request-Id'),
      error: 'DrizzleQueryError',
      code: ofCause ?? 'ECONNREFUSED',
    });
  });

  it.each([
    ['a sentence', 'client Jansen has no trajectory'],
    ['lower-case text', 'marker-code-5e2a'],
    ['longer than a code', 'A'.repeat(41)],
    ['not a string', 42],
  ])('logs no code that is %s', async (_what, code) => {
    const capture = captureLog();
    const routes = defineRoutes().public('GET', '/fails', () => {
      throw Object.assign(new Error('broken'), { code });
    });
    const { app } = build([routes], capture.log);

    const response = await app.request('/api/fails');

    expect(capture.entries).toContainEqual({
      requestId: response.headers.get('X-Request-Id'),
      error: 'Error',
    });
  });

  it("logs a database error's class and the request id, and no trace of its statement or values", async () => {
    const marker = 'marker-statement-value-91c4';
    const capture = captureLog();
    const routes = defineRoutes().public('POST', '/notes', () => {
      // Shaped as drizzle wraps a failed statement: the statement and its values in the message.
      throw new DrizzleQueryError(
        `insert into notes (text) values ('${marker}')`,
        [marker],
        new DatabaseError(
          `duplicate key value violates unique constraint: (${marker})`,
          0,
          'error',
        ),
      );
    });
    const { app } = build([routes], capture.log);

    const response = await app.request('/api/notes', { method: 'POST', headers: fromOwnApp });

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(marker);
    expect(JSON.stringify(capture.entries)).not.toContain(marker);
    const requestId = response.headers.get('X-Request-Id');
    expect(capture.entries).toContainEqual({ requestId, error: 'DrizzleQueryError' });
  });

  it('does not log an error of the five classes as unexpected', async () => {
    const capture = captureLog();
    const routes = defineRoutes().public('GET', '/missing', () => {
      throw new NotFoundError('No such thing.');
    });
    const { app } = build([routes], capture.log);

    await app.request('/api/missing');

    expect(capture.entries.filter((entry) => 'error' in entry)).toEqual([]);
  });
});

describe('createApp — request id', () => {
  it('gives two requests different ids of its own making', async () => {
    const { app } = build([defineRoutes().public('GET', '/things', (c) => c.json({}))]);

    const first = (await app.request('/api/things')).headers.get('X-Request-Id');
    const second = (await app.request('/api/things')).headers.get('X-Request-Id');

    expect(first).toMatch(uuid);
    expect(second).toMatch(uuid);
    expect(first).not.toBe(second);
  });

  it('does not adopt an id the caller sends', async () => {
    const capture = captureLog();
    const { app } = build(
      [defineRoutes().public('GET', '/things', (c) => c.json({}))],
      capture.log,
    );

    const response = await app.request('/api/things', {
      headers: { 'X-Request-Id': 'caller-chosen-id' },
    });

    const id = response.headers.get('X-Request-Id');
    expect(id).toMatch(uuid);
    expect(JSON.stringify(capture.entries)).not.toContain('caller-chosen-id');
  });

  it('puts the id on an answer the handler made as a response of its own', async () => {
    const routes = defineRoutes().public('GET', '/file', () => new Response('contents'));
    const { app } = build([routes]);

    const response = await app.request('/api/file');

    expect(await response.text()).toBe('contents');
    expect(response.headers.get('X-Request-Id')).toMatch(uuid);
  });

  it('puts the id on an error answer and on a not-found answer', async () => {
    const routes = defineRoutes()
      .public('GET', '/conflict', () => {
        throw new ConflictError('Changed in the meantime.');
      })
      .public('GET', '/broken', () => {
        throw new Error('broken');
      });
    const { app } = build([routes]);

    for (const path of ['/api/conflict', '/api/broken', '/api/nothing-here']) {
      const response = await app.request(path);
      expect(response.headers.get('X-Request-Id'), path).toMatch(uuid);
    }
  });
});

describe('createApp — request log', () => {
  it("logs a request once with method, the route's pattern, status, duration and id — nothing else", async () => {
    const capture = captureLog();
    const routes = defineRoutes().public('POST', '/things/:thingId', (c) => c.json({}, 201));
    const { app } = build([routes], capture.log);

    const response = await app.request('/api/things/marker-path-7f2a?search=marker-query-7f2a', {
      method: 'POST',
      headers: { ...fromOwnApp, 'X-Note': 'marker-header-7f2a' },
      body: JSON.stringify({ text: 'marker-body-7f2a' }),
    });

    expect(capture.entries).toEqual([
      {
        requestId: response.headers.get('X-Request-Id'),
        method: 'POST',
        route: '/api/things/:thingId',
        status: 201,
        durationMs: expect.any(Number),
      },
    ]);
    expect(capture.entries[0]?.durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(capture.entries)).not.toMatch(/marker-(path|query|header|body)-7f2a/);
  });

  it('logs the status of an error answer under the route that threw', async () => {
    const capture = captureLog();
    const routes = defineRoutes().public('GET', '/things/:thingId', () => {
      throw new NotAllowedError('Not yours.');
    });
    const { app } = build([routes], capture.log);

    await app.request('/api/things/abc');

    expect(capture.entries).toEqual([
      expect.objectContaining({ route: '/api/things/:thingId', status: 403 }),
    ]);
  });

  it('logs a request that matches no route as unmatched', async () => {
    const capture = captureLog();
    const { app } = build(
      [defineRoutes().public('GET', '/things', (c) => c.json({}))],
      capture.log,
    );

    await app.request('/api/nothing-here/marker-unmatched-5d1e');
    await app.request('/api/things', { method: 'PUT', headers: fromOwnApp });
    await app.request('/api/things', { method: 'MARKER-METHOD-77AB', headers: fromOwnApp });

    expect(capture.entries).toEqual([
      expect.objectContaining({ method: 'GET', route: 'unmatched', status: 404 }),
      expect.objectContaining({ method: 'PUT', route: 'unmatched', status: 404 }),
      expect.objectContaining({ method: 'other', route: 'unmatched', status: 404 }),
    ]);
    expect(JSON.stringify(capture.entries)).not.toContain('MARKER-METHOD-77AB');
    expect(JSON.stringify(capture.entries)).not.toContain('marker-unmatched-5d1e');
  });
});

describe('createApp — body limit', () => {
  const limit = 100 * 1024;

  /** A route that records the length of each body it receives. */
  function buildReceiver() {
    const received: number[] = [];
    const routes = defineRoutes().public('POST', '/things', async (c) => {
      received.push((await c.req.text()).length);
      return c.json({}, 201);
    });
    return { app: build([routes]).app, received };
  }

  function declared(size: number): RequestInit {
    return {
      method: 'POST',
      headers: { ...fromOwnApp, 'Content-Length': String(size) },
      body: 'x'.repeat(size),
    };
  }

  // A body sent in pieces, with no length declared beforehand.
  function undeclared(size: number): RequestInit {
    const piece = 'x'.repeat(1024);
    let left = size;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (left === 0) {
          controller.close();
          return;
        }
        const next = piece.slice(0, Math.min(left, piece.length));
        left -= next.length;
        controller.enqueue(new TextEncoder().encode(next));
      },
    });
    return { method: 'POST', headers: fromOwnApp, body, duplex: 'half' } as RequestInit;
  }

  it.each([
    ['declared', declared],
    ['not declared', undeclared],
  ])('answers a body over 100 kilobytes, its length %s, with invalid_input', async (_how, init) => {
    const { app, received } = buildReceiver();

    const response = await app.request('/api/things', init(limit + 1));

    expect(response.status).toBe(400);
    expect((await envelopeOf(response)).error.code).toBe('invalid_input');
    expect(received).toEqual([]);
  });

  it.each([
    ['declared', declared],
    ['not declared', undeclared],
  ])('lets a body of 100 kilobytes, its length %s, reach the handler whole', async (_how, init) => {
    const { app, received } = buildReceiver();

    const response = await app.request('/api/things', init(limit));

    expect(response.status).toBe(201);
    expect(received).toEqual([limit]);
  });

  describe("on every route of the server's own that takes a body", () => {
    const { app, routes } = buildApp(testDependencies({ config, db, log: captureLog().log }));
    // Every route but a GET, which takes no body, and the stream routes, which the tests below hold
    // to their own rules. Each parameter of the path filled with an id of the right shape.
    const bodyRoutes = routes
      .filter((route) => route.method !== 'GET' && !('streamBody' in route))
      .map((route) => ({
        ...route,
        address: route.path.replace(/:[A-Za-z]+/g, '0b5f0d2e-4c8a-4e1b-9f3d-6a7c8b9d0e1f'),
      }));

    it('covers the routes it should', () => {
      expect(bodyRoutes.length).toBeGreaterThan(10);
      expect(bodyRoutes.every((route) => !route.address.includes(':'))).toBe(true);
    });

    it.each(bodyRoutes)(
      'refuses a JSON body over 100 kilobytes from its own app on $method $path with invalid_input',
      async ({ method, address }) => {
        const response = await app.request(address, {
          method,
          headers: fromOwnApp,
          body: JSON.stringify({ text: 'x'.repeat(limit) }),
        });

        expect(response.status).toBe(400);
        expect((await envelopeOf(response)).error.code).toBe('invalid_input');
      },
    );

    it.each(bodyRoutes)(
      'refuses a small body that is not JSON from its own app on $method $path with not_allowed',
      async ({ method, address }) => {
        // The types a stream route accepts, which no other route may.
        for (const type of ['video/mp4', 'application/octet-stream']) {
          const response = await app.request(address, {
            method,
            headers: { 'Content-Type': type, Origin: config.publicBaseUrl },
            body: 'x'.repeat(1024),
          });

          expect(response.status, type).toBe(403);
          expect((await envelopeOf(response)).error.code, type).toBe('not_allowed');
        }
      },
    );
  });

  it('checks the size of a body before where it comes from', async () => {
    const { app, received } = buildReceiver();

    const response = await app.request('/api/things', {
      method: 'POST',
      body: 'x'.repeat(limit + 1),
    });

    expect((await envelopeOf(response)).error.code).toBe('invalid_input');
    expect(received).toEqual([]);
  });
});

describe('createApp — a stream route', () => {
  const limit = 100 * 1024;
  const video = {
    contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
    maxBytes: 500 * 1024 * 1024,
  };
  const handler = (c: Context) => c.json({});

  // One stream route, beside routes that share its path or its method. A request has no session:
  // one that got past the body limit and the cross-site check is answered not_signed_in by the
  // gate of the full route it reached.
  function buildWithStream() {
    const routes = defineRoutes()
      .fullStream('PUT', '/exercises/:exerciseId/video', handler, video)
      .full('POST', '/exercises/:exerciseId/video', handler)
      .full('PUT', '/exercises/:exerciseId', handler)
      .public('PUT', '/other/:otherId/video', handler);
    return build([routes]);
  }

  const streamPath = '/api/exercises/0b5f0d2e-4c8a-4e1b-9f3d-6a7c8b9d0e1f/video';
  const fromOwnAppAs = (type: string) => ({ 'Content-Type': type, Origin: config.publicBaseUrl });

  function over(method: string, type: string): RequestInit {
    return { method, headers: fromOwnAppAs(type), body: 'x'.repeat(2 * limit) };
  }

  // A body sent in pieces, with no length declared beforehand.
  function overInPieces(method: string, type: string): RequestInit {
    let left = 2 * limit;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (left === 0) {
          controller.close();
          return;
        }
        left -= 1024;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    return { method, headers: fromOwnAppAs(type), body, duplex: 'half' } as RequestInit;
  }

  async function codeOf(response: Response) {
    return (await envelopeOf(response)).error.code;
  }

  it('is recorded in the registry with its stream body, and no other route is', () => {
    const { routes } = buildWithStream();

    expect(routes).toStrictEqual([
      { method: 'PUT', path: '/api/exercises/:exerciseId/video', kind: 'full', streamBody: video },
      { method: 'POST', path: '/api/exercises/:exerciseId/video', kind: 'full' },
      { method: 'PUT', path: '/api/exercises/:exerciseId', kind: 'full' },
      { method: 'PUT', path: '/api/other/:otherId/video', kind: 'public' },
    ]);
  });

  it('is registered with Hono like any route', () => {
    const built = buildWithStream();

    expect(routesHonoReports(built.app)).toEqual(
      built.routes.map(({ method, path }) => ({ method, path })),
    );
  });

  it.each([
    ['declared', over],
    ['not declared', overInPieces],
  ])('is not held to the 100-kilobyte limit, the length %s', async (_how, init) => {
    const { app } = buildWithStream();

    const response = await app.request(streamPath, init('PUT', 'video/mp4'));

    expect(response.status).toBe(401);
    expect(await codeOf(response)).toBe('not_signed_in');
  });

  it.each([
    ['the same path with another method', 'POST', streamPath],
    ['the same method on another route of the set', 'PUT', '/api/exercises/42'],
    ['the same method on a route whose path ends the same', 'PUT', '/api/other/42/video'],
    ['its path with a slash after it', 'PUT', `${streamPath}/`],
    ['its path in capitals', 'PUT', streamPath.toUpperCase()],
    ['its path with more after it', 'PUT', `${streamPath}/more`],
    ['its path with letters added', 'PUT', `${streamPath}s`],
    ['its path without its parameter', 'PUT', '/api/exercises//video'],
    ['its path outside /api', 'PUT', '/exercises/42/video'],
  ])(
    'leaves %s held to the 100-kilobyte limit and to the JSON rule',
    async (_what, method, path) => {
      const { app } = buildWithStream();

      for (const init of [over(method, 'application/json'), overInPieces(method, 'video/mp4')]) {
        const tooLarge = await app.request(path, init);
        expect(tooLarge.status).toBe(400);
        expect(await codeOf(tooLarge)).toBe('invalid_input');
      }
      for (const type of ['video/mp4', 'application/octet-stream']) {
        const notJson = await app.request(path, { method, headers: fromOwnAppAs(type), body: 'x' });
        expect(notJson.status, type).toBe(403);
        expect(await codeOf(notJson), type).toBe('not_allowed');
      }
    },
  );

  // The route is the one Hono routes the request to: Hono reads an escaped letter in a path as
  // the letter itself, and runs the stream route's handler for it.
  it('follows the route Hono answers with, for an address Hono routes to the stream route', async () => {
    const { app } = buildWithStream();

    const response = await app.request(
      '/api/exercises/0b5f0d2e-4c8a-4e1b-9f3d-6a7c8b9d0e1f/vide%6F',
      over('PUT', 'video/mp4'),
    );

    expect(response.status).toBe(401);
    expect(await codeOf(response)).toBe('not_signed_in');
  });

  it('holds a request to the rules when a route registered before the stream route answers it', async () => {
    const { app } = build([
      defineRoutes().full('PUT', '/exercises/:exerciseId/:part', handler),
      defineRoutes().fullStream('PUT', '/exercises/:exerciseId/video', handler, video),
    ]);

    const tooLarge = await app.request(streamPath, over('PUT', 'application/json'));
    const notJson = await app.request(streamPath, {
      method: 'PUT',
      headers: fromOwnAppAs('video/mp4'),
      body: 'x',
    });

    expect(await codeOf(tooLarge)).toBe('invalid_input');
    expect(await codeOf(notJson)).toBe('not_allowed');
  });

  // What the route accepts was fixed when it was registered: a change to the object passed, made
  // after, reaches neither the registry nor the check.
  it('accepts what it was registered with after the object passed is changed', async () => {
    const passed = {
      contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
      maxBytes: 1024,
    };
    const set = defineRoutes().fullStream('PUT', '/exercises/:exerciseId/video', handler, passed);
    passed.contentTypes.prefix = 'text/';
    passed.contentTypes.exact.push('application/x-www-form-urlencoded');
    passed.maxBytes = 1;
    const { app, routes } = build([set]);
    passed.contentTypes.exact.push('multipart/form-data');

    expect(routes).toStrictEqual([
      {
        method: 'PUT',
        path: '/api/exercises/:exerciseId/video',
        kind: 'full',
        streamBody: {
          contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
          maxBytes: 1024,
        },
      },
    ]);
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
      const response = await app.request(streamPath, { ...over('PUT', type), body: 'x' });
      expect(response.status, type).toBe(403);
      expect(await codeOf(response), type).toBe('not_allowed');
    }
    for (const type of ['video/mp4', 'application/octet-stream']) {
      const response = await app.request(streamPath, { ...over('PUT', type), body: 'x' });
      expect(response.status, type).toBe(401);
      expect(await codeOf(response), type).toBe('not_signed_in');
    }
  });

  // A route set built by hand, past `fullStream` and its checks, as a caller that went around the
  // types would build one.
  const byHand = (route: Record<string, unknown>) =>
    ({ routes: [{ path: '/upload', handler, ...route }] }) as unknown as RouteSet;

  it.each([
    [
      'a GET stream route',
      { method: 'GET', kind: 'full', streamBody: video },
      'A stream route is registered for POST, PUT, PATCH or DELETE only.',
    ],
    [
      'a stream route that accepts text/plain',
      {
        method: 'PUT',
        kind: 'full',
        streamBody: { ...video, contentTypes: { prefix: 'video/', exact: ['text/plain'] } },
      },
      'A stream route accepts no content type a form can send.',
    ],
    [
      'a stream route that accepts every multipart type',
      {
        method: 'PUT',
        kind: 'full',
        streamBody: { ...video, contentTypes: { prefix: 'multipart/', exact: [] } },
      },
      'A stream route accepts no content type a form can send.',
    ],
    [
      'a stream route with an empty prefix',
      {
        method: 'PUT',
        kind: 'full',
        streamBody: { ...video, contentTypes: { prefix: '', exact: [] } },
      },
      'A stream route declares its prefix as a lower-case type and a slash.',
    ],
    [
      'a stream route with an exact type of the wrong shape',
      {
        method: 'PUT',
        kind: 'full',
        streamBody: { ...video, contentTypes: { prefix: 'video/', exact: ['Video/mp4/x'] } },
      },
      'A stream route declares each exact content type as a lower-case type/subtype.',
    ],
    [
      'a public stream route',
      { method: 'PUT', kind: 'public', streamBody: video },
      'A stream route is a route of a full session.',
    ],
  ])('refuses %s built by hand', (_what, route, message) => {
    expect(() => build([byHand(route)])).toThrow(message);
  });

  it('takes a stream route built by hand that keeps the rules, and keeps a frozen copy', async () => {
    const passed = {
      contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
      maxBytes: 1024,
    };
    const { app, routes } = build([byHand({ method: 'PUT', kind: 'full', streamBody: passed })]);
    passed.contentTypes.exact.push('text/plain');

    expect(routes).toStrictEqual([
      {
        method: 'PUT',
        path: '/api/upload',
        kind: 'full',
        streamBody: {
          contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
          maxBytes: 1024,
        },
      },
    ]);
    const formLike = await app.request('/api/upload', { ...over('PUT', 'text/plain'), body: 'x' });
    expect(await codeOf(formLike)).toBe('not_allowed');
    const stream = await app.request('/api/upload', over('PUT', 'video/mp4'));
    expect(await codeOf(stream)).toBe('not_signed_in');
  });
});

describe('createApp — Cache-Control: no-store', () => {
  const routes = defineRoutes()
    .public('GET', '/json', (c) => c.json({ things: [] }))
    .public('POST', '/empty', (c) => c.body(null, 204))
    .public('GET', '/own-response', () => new Response('contents'))
    .public('GET', '/cacheable', (c) => {
      c.header('Cache-Control', 'public, max-age=3600');
      return c.json({});
    })
    .public('GET', '/own-cacheable-response', () =>
      Response.json({}, { headers: { 'Cache-Control': 'max-age=3600' } }),
    )
    .public('GET', '/conflict', () => {
      throw new ConflictError('Changed in the meantime.');
    })
    .public('GET', '/broken', () => {
      throw new Error('broken');
    })
    .public('GET', '/throws-value', () => {
      throw 'not an error';
    })
    .public('GET', '/stream', () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('first part, '));
          controller.enqueue(new TextEncoder().encode('second part'));
          controller.close();
        },
      });
      return new Response(body);
    })
    .public('POST', '/things', (c) => c.json({}, 201));

  const over = { method: 'POST', headers: fromOwnApp, body: 'x'.repeat(100 * 1024 + 1) };
  const crossSite = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://elsewhere.example' },
    body: '{}',
  };

  it.each<[string, string, RequestInit, number]>([
    ['a 200 with a body', '/api/json', {}, 200],
    ['a 204', '/api/empty', { method: 'POST', headers: fromOwnApp }, 204],
    ['a response the handler made itself', '/api/own-response', {}, 200],
    ['a handler that set another Cache-Control', '/api/cacheable', {}, 200],
    ['a response of its own with another Cache-Control', '/api/own-cacheable-response', {}, 200],
    ['a thrown application error', '/api/conflict', {}, 409],
    ['an unexpected error', '/api/broken', {}, 500],
    ['a thrown value that is not an error', '/api/throws-value', {}, 500],
    ['a body over the limit', '/api/things', over, 400],
    ['a refused cross-site request', '/api/things', crossSite, 403],
    ['a path no route matches', '/api/nothing-here', {}, 404],
    [
      'a method the path does not take',
      '/api/json',
      { method: 'DELETE', headers: fromOwnApp },
      404,
    ],
    ['a path outside /api, which is answered not found', '/index.html', {}, 404],
    ['an answer whose body is a stream', '/api/stream', {}, 200],
    ['the answer to HEAD for a path that takes GET', '/api/json', { method: 'HEAD' }, 200],
    [
      'the refusal of OPTIONS, which no route takes',
      '/api/json',
      { method: 'OPTIONS', headers: { Origin: 'https://elsewhere.example' } },
      403,
    ],
  ])('is on %s', async (_answer, path, init, status) => {
    const { app } = build([routes]);

    const response = await app.request(path, init);

    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('createApp — registered routes', () => {
  it('mounts every route set under /api and lists each route with method, full path and kind', async () => {
    const first = defineRoutes()
      .public('GET', '/things', (c) => c.json({ from: 'list' }))
      .public('POST', '/things', (c) => c.json({ from: 'add' }, 201));
    const second = defineRoutes().public('GET', '/other/:otherId', (c) =>
      c.json({ from: c.req.param('otherId') }),
    );

    const { app, routes } = build([first, second]);

    expect(routes).toEqual([
      { method: 'GET', path: '/api/things', kind: 'public' },
      { method: 'POST', path: '/api/things', kind: 'public' },
      { method: 'GET', path: '/api/other/:otherId', kind: 'public' },
    ]);
    expect(await (await app.request('/api/other/42')).json()).toEqual({ from: '42' });
    expect((await app.request('/things')).status).toBe(404);
  });

  it('marks an owner route in the list with what it is for, and gives no other route the mark', () => {
    const handler = (): Response => new Response('');
    const routes = defineRoutes()
      .full('GET', '/me', handler)
      .ownerRead('GET', '/practitioners', handler)
      .ownerChange('POST', '/practitioners', handler)
      .ownerChange('DELETE', '/practitioners/:id', handler)
      .public('GET', '/health', handler);

    const built = build([routes]);

    expect(built.routes).toStrictEqual([
      { method: 'GET', path: '/api/me', kind: 'full' },
      { method: 'GET', path: '/api/practitioners', kind: 'full', owner: 'read' },
      { method: 'POST', path: '/api/practitioners', kind: 'full', owner: 'change' },
      { method: 'DELETE', path: '/api/practitioners/:id', kind: 'full', owner: 'change' },
      { method: 'GET', path: '/api/health', kind: 'public' },
    ]);
    expect(routesHonoReports(built.app)).toEqual(
      built.routes.map(({ method, path }) => ({ method, path })),
    );
  });

  it('gives a handler the dependencies it was made with — each part the same object, the settings a frozen copy — and no route sets', async () => {
    let received: RouteDependencies | undefined;
    const routes = defineRoutes().public('GET', '/things', (c, deps) => {
      received = deps;
      return c.json({});
    });
    const deps = testDependencies({ config, db, log: captureLog().log });
    const { app } = createApp({ ...deps, routeSets: [routes] });

    await app.request('/api/things');

    expect(Object.keys(received ?? {}).sort()).toEqual(
      ['attempts', 'background', 'clock', 'config', 'db', 'identity', 'log', 'mailer'].sort(),
    );
    for (const [part, value] of Object.entries(deps)) {
      if (part !== 'config') {
        expect(received?.[part as keyof RouteDependencies], part).toBe(value);
      }
    }
    expect(received?.config).toEqual(deps.config);
    expect(Object.isFrozen(received?.config)).toBe(true);
    expect(Object.isFrozen(deps.config)).toBe(false);
  });

  it('lists exactly what Hono reports as registered', () => {
    const routes = defineRoutes()
      .public('GET', '/things', (c) => c.json({}))
      .public('DELETE', '/things/:thingId', (c) => c.json({}));

    const built = build([routes]);

    expect(routesHonoReports(built.app)).toEqual(
      built.routes.map(({ method, path }) => ({ method, path })),
    );
  });

  it.each<[string, (app: ReturnType<typeof createApp>['app']) => void]>([
    ['as a route of its own', (app) => app.get('/api/added-directly', (c) => c.json({}))],
    [
      'as middleware on one path',
      (app) => app.use('/api/added-as-middleware', async (c, _next) => c.json({})),
    ],
    ['as middleware on every path', (app) => app.use(async (c, _next) => c.json({}))],
    ['as a handler for every method on every path', (app) => app.all('/*', (c) => c.json({}))],
  ])('no longer matches what Hono reports once something is added to the app %s', (_how, add) => {
    const routes = defineRoutes().public('GET', '/things', (c) => c.json({}));
    const built = build([routes]);

    add(built.app);

    expect(routesHonoReports(built.app)).not.toEqual(
      built.routes.map(({ method, path }) => ({ method, path })),
    );
  });
});
