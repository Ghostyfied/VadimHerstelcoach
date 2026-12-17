import { errorEnvelopeSchema } from '@herstelcoach/shared';
import type { Context } from 'hono';
import { describe, expect, it } from 'vitest';
import { testDependencies } from '../../test-support/dependencies.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import type { Config } from '../config.ts';
import type { Database } from '../db/database.ts';
import { createApp } from './create-app.ts';
import { defineRoutes, type HttpMethod } from './routes.ts';

// Contract source for the header semantics: cross-phase.md (Design, The cross-site request check).

const ownOrigin = 'http://localhost:5173';

const config: Config = {
  appEnv: 'test',
  databaseUrl: 'postgres://herstelcoach_app@127.0.0.1:5432/not_used',
  publicBaseUrl: ownOrigin,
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

/** An app with one route per method on `/api/things`, each recording that it ran. */
function build() {
  const capture = captureLog();
  const ran: string[] = [];
  let routes = defineRoutes();
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
    routes = routes.public(method, '/things', (c) => {
      ran.push(method);
      return c.json({ ran: method });
    });
  }
  const { app } = createApp({
    ...testDependencies({ config, db, log: capture.log }),
    routeSets: [routes],
  });
  return { app, ran, capture };
}

const json = { 'Content-Type': 'application/json' };

async function expectRefused(
  response: Response,
  ran: readonly string[],
  marker?: string,
): Promise<void> {
  expect(response.status).toBe(403);
  const text = await response.text();
  expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe('not_allowed');
  if (marker !== undefined) {
    expect(text).not.toContain(marker);
  }
  expect(ran).toEqual([]);
}

describe('cross-site request check — the content type', () => {
  it.each([
    ['text/plain', 'text/plain'],
    ['a form', 'application/x-www-form-urlencoded'],
    ['a multipart form', 'multipart/form-data; boundary=x'],
    ['a type that starts like JSON', 'application/jsonp'],
    ['a JSON-shaped type of another name', 'application/merge-patch+json'],
    ['empty', ''],
  ])('refuses a POST from its own origin whose content type is %s', async (_what, type) => {
    const { app, ran } = build();

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: { 'Content-Type': type, Origin: ownOrigin },
      body: '{}',
    });

    await expectRefused(response, ran);
  });

  it('refuses a POST from its own origin with no content type', async () => {
    const { app, ran } = build();

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: { Origin: ownOrigin },
    });

    await expectRefused(response, ran);
  });

  it.each([
    'application/json',
    'application/json; charset=utf-8',
    'APPLICATION/JSON',
    'Application/Json;Charset=UTF-8',
  ])('lets a POST from its own origin with content type "%s" reach its handler', async (type) => {
    const { app, ran } = build();

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: { 'Content-Type': type, Origin: ownOrigin },
      body: '{}',
    });

    expect(response.status).toBe(200);
    expect(ran).toEqual(['POST']);
  });
});

describe('cross-site request check — where the request comes from', () => {
  it.each([
    ['another site', 'https://marker-other-site-4c1a.example'],
    ['its own host on another port', 'http://localhost:5174'],
    ['its own host under another scheme', 'https://localhost:5173'],
    ['its own address with a path', `${ownOrigin}/`],
    ['its own address in capitals', ownOrigin.toUpperCase()],
    ['null', 'null'],
    ['empty', ''],
  ])('refuses a POST whose Origin is %s', async (_what, origin) => {
    const { app, ran } = build();

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: { ...json, Origin: origin },
      body: '{}',
    });

    await expectRefused(response, ran, origin === '' || origin === 'null' ? undefined : origin);
  });

  it.each([
    ['another site', 'https://other.example'],
    ['null', 'null'],
    ['empty', ''],
  ])(
    'refuses a POST whose Origin is %s, even with Sec-Fetch-Site: same-origin',
    async (_what, origin) => {
      const { app, ran } = build();

      const response = await app.request('/api/things', {
        method: 'POST',
        headers: { ...json, Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
        body: '{}',
      });

      await expectRefused(response, ran);
    },
  );

  // A header sent twice reaches the check as one value, the two joined by a comma.
  it.each<[string, [string, string][]]>([
    [
      'two Origin headers, its own and another',
      [
        ['Content-Type', 'application/json'],
        ['Origin', ownOrigin],
        ['Origin', 'https://other.example'],
      ],
    ],
    [
      'two content types, the JSON one first',
      [
        ['Content-Type', 'application/json'],
        ['Content-Type', 'text/plain'],
        ['Origin', ownOrigin],
      ],
    ],
  ])('refuses a POST with %s', async (_what, headers) => {
    const { app, ran } = build();

    const response = await app.request('/api/things', { method: 'POST', headers, body: '{}' });

    await expectRefused(response, ran);
  });

  it('refuses a POST with neither Origin nor Sec-Fetch-Site', async () => {
    const { app, ran } = build();

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: json,
      body: '{}',
    });

    await expectRefused(response, ran);
  });

  it.each(['same-site', 'cross-site', 'none', 'SAME-ORIGIN', ''])(
    'refuses a POST with no Origin and Sec-Fetch-Site "%s"',
    async (site) => {
      const { app, ran } = build();

      const response = await app.request('/api/things', {
        method: 'POST',
        headers: { ...json, 'Sec-Fetch-Site': site },
        body: '{}',
      });

      await expectRefused(response, ran);
    },
  );

  it("lets a POST with the app's own Origin reach its handler", async () => {
    const { app, ran } = build();

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: { ...json, Origin: ownOrigin },
      body: '{}',
    });

    expect(response.status).toBe(200);
    expect(ran).toEqual(['POST']);
  });

  it('lets a POST with no Origin and Sec-Fetch-Site: same-origin reach its handler', async () => {
    const { app, ran } = build();

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: { ...json, 'Sec-Fetch-Site': 'same-origin' },
      body: '{}',
    });

    expect(response.status).toBe(200);
    expect(ran).toEqual(['POST']);
  });
});

describe('cross-site request check — which methods it holds', () => {
  it.each<HttpMethod>(['PUT', 'PATCH', 'DELETE'])(
    'holds %s to the same rule as a POST',
    async (method) => {
      const { app, ran } = build();

      const fromElsewhere = await app.request('/api/things', {
        method,
        headers: { ...json, Origin: 'https://other.example' },
      });
      const withoutJson = await app.request('/api/things', {
        method,
        headers: { Origin: ownOrigin },
      });
      await expectRefused(fromElsewhere, ran);
      await expectRefused(withoutJson, ran);

      const allowed = await app.request('/api/things', {
        method,
        headers: { ...json, Origin: ownOrigin },
      });
      expect(allowed.status).toBe(200);
      expect(ran).toEqual([method]);
    },
  );

  it('holds a method no route accepts to the rule too, before the path is looked up', async () => {
    const { app, ran } = build();

    const response = await app.request('/api/things', { method: 'OPTIONS' });

    await expectRefused(response, ran);
  });

  it.each(['GET', 'HEAD'])(
    'holds %s to none of it: no content type, another Origin, or Origin null',
    async (method) => {
      const { app, ran } = build();

      for (const headers of [
        {},
        { Origin: 'https://other.example', 'Content-Type': 'text/plain' },
        { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
      ]) {
        const response = await app.request('/api/things', { method, headers });
        expect(response.status, JSON.stringify(headers)).toBe(200);
      }
      // A HEAD request is answered by the GET route.
      expect(ran).toEqual(['GET', 'GET', 'GET']);
    },
  );
});

describe('cross-site request check — on a stream route', () => {
  const video = {
    contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
    maxBytes: 500 * 1024 * 1024,
  };

  // One stream route and the routes beside it. A request has no session: one the check let
  // through is answered not_signed_in by the gate of the full route it reached.
  function buildWithStream() {
    const capture = captureLog();
    const handler = (c: Context) => c.json({});
    const routes = defineRoutes()
      .fullStream('PUT', '/uploads/:uploadId', handler, video)
      .full('POST', '/uploads/:uploadId', handler);
    const { app } = createApp({
      ...testDependencies({ config, db, log: capture.log }),
      routeSets: [routes],
    });
    return { app, capture };
  }

  async function answered(response: Response, status: number, code: string): Promise<void> {
    expect(response.status).toBe(status);
    expect(errorEnvelopeSchema.parse(await response.json()).error.code).toBe(code);
  }

  const put = (headers: Record<string, string> | [string, string][]) => ({
    method: 'PUT',
    headers,
    body: 'x',
  });

  // A media type is compared as the JSON rule compares it: its case and any parameters are no
  // part of it.
  it.each([
    'video/mp4',
    'video/quicktime',
    'video/x-matroska',
    'VIDEO/MP4',
    'video/mp4; codecs="avc1.42E01E"',
    'application/octet-stream',
    'Application/Octet-Stream',
    'application/octet-stream;x=y',
    ' video/mp4 ',
  ])('lets a request from its own origin with content type "%s" through', async (type) => {
    const { app } = buildWithStream();

    const response = await app.request(
      '/api/uploads/42',
      put({ 'Content-Type': type, Origin: ownOrigin }),
    );

    await answered(response, 401, 'not_signed_in');
  });

  it.each([
    ['empty', ''],
    ['JSON', 'application/json'],
    ['text/plain', 'text/plain'],
    ['a form', 'application/x-www-form-urlencoded'],
    ['a multipart form', 'multipart/form-data; boundary=x'],
    ['the prefix without a slash', 'video'],
    ['the prefix alone', 'video/'],
    ['the prefix in a longer type', 'videos/mp4'],
    ['the prefix after something else', 'x-video/mp4'],
    ['the prefix in a parameter', 'text/plain; x=video/mp4'],
    ['the exact type with more after it', 'application/octet-streamx'],
    ['the exact type with a suffix', 'application/octet-stream+json'],
    ['the exact type in a longer one', 'application/x-octet-stream'],
    ['a type with a space in it', 'video/mp4 x'],
    ['two types in one value', 'video/mp4, text/plain'],
  ])('refuses a request from its own origin whose content type is %s', async (_what, type) => {
    const { app } = buildWithStream();

    const response = await app.request(
      '/api/uploads/42',
      put({ 'Content-Type': type, Origin: ownOrigin }),
    );

    await answered(response, 403, 'not_allowed');
  });

  it('refuses a request from its own origin with no content type', async () => {
    const { app } = buildWithStream();

    const response = await app.request('/api/uploads/42', put({ Origin: ownOrigin }));

    await answered(response, 403, 'not_allowed');
  });

  it('refuses two content types sent as two headers, an accepted one first', async () => {
    const { app } = buildWithStream();

    const response = await app.request(
      '/api/uploads/42',
      put([
        ['Content-Type', 'video/mp4'],
        ['Content-Type', 'text/plain'],
        ['Origin', ownOrigin],
      ]),
    );

    await answered(response, 403, 'not_allowed');
  });

  it.each([
    ['another site', { Origin: 'https://other.example' }],
    ['null', { Origin: 'null' }],
    ['its own address with a path', { Origin: `${ownOrigin}/` }],
    ['missing', {}],
    ['missing, the request same-site', { 'Sec-Fetch-Site': 'same-site' }],
    [
      'another site, the request said to be same-origin',
      {
        Origin: 'https://other.example',
        'Sec-Fetch-Site': 'same-origin',
      },
    ],
  ])('refuses a request whose origin is %s, exactly as on every route', async (_what, from) => {
    const { app } = buildWithStream();

    const response = await app.request(
      '/api/uploads/42',
      put({ 'Content-Type': 'video/mp4', ...from }),
    );

    await answered(response, 403, 'not_allowed');
  });

  it('lets a request with no Origin and Sec-Fetch-Site: same-origin through, as on every route', async () => {
    const { app } = buildWithStream();

    const response = await app.request(
      '/api/uploads/42',
      put({ 'Content-Type': 'video/mp4', 'Sec-Fetch-Site': 'same-origin' }),
    );

    await answered(response, 401, 'not_signed_in');
  });

  it('holds the same path with another method to the JSON rule', async () => {
    const { app } = buildWithStream();

    const asVideo = await app.request('/api/uploads/42', {
      method: 'POST',
      headers: { 'Content-Type': 'video/mp4', Origin: ownOrigin },
      body: 'x',
    });
    const asJson = await app.request('/api/uploads/42', {
      method: 'POST',
      headers: { ...json, Origin: ownOrigin },
      body: '{}',
    });

    await answered(asVideo, 403, 'not_allowed');
    await answered(asJson, 401, 'not_signed_in');
  });

  it('writes nothing of a refused request to the log but the request log line', async () => {
    const { app, capture } = buildWithStream();
    const marker = 'marker-refused-stream-6b1c';

    const response = await app.request(
      '/api/uploads/42',
      put({ 'Content-Type': `text/${marker}`, Origin: ownOrigin }),
    );

    expect(response.status).toBe(403);
    expect(capture.entries).toEqual([
      expect.objectContaining({ method: 'PUT', route: '/api/uploads/:uploadId', status: 403 }),
    ]);
    expect(JSON.stringify(capture.entries)).not.toContain(marker);
  });
});

describe('cross-site request check — the address it compares with', () => {
  it('judges a request by its Origin against PUBLIC_BASE_URL, whatever its Host names', async () => {
    const { app, ran } = build();
    const other = 'http://marker-other-host-8e3b.example';

    const byHostHeader = await app.request('/api/things', {
      method: 'POST',
      headers: { ...json, Host: 'marker-other-host-8e3b.example', Origin: other },
      body: '{}',
    });
    const byAddress = await app.request(`${other}/api/things`, {
      method: 'POST',
      headers: { ...json, Origin: other },
      body: '{}',
    });
    await expectRefused(byHostHeader, ran, other);
    await expectRefused(byAddress, ran, other);

    const ownOriginOtherHost = await app.request(`${other}/api/things`, {
      method: 'POST',
      headers: { ...json, Host: 'marker-other-host-8e3b.example', Origin: ownOrigin },
      body: '{}',
    });
    expect(ownOriginOtherHost.status).toBe(200);
    expect(ran).toEqual(['POST']);
  });

  it('writes nothing of a refused request to the log but the request log line', async () => {
    const { app, capture } = build();
    const marker = 'marker-refused-request-2d9f';

    const response = await app.request('/api/things', {
      method: 'POST',
      headers: { 'Content-Type': `text/${marker}`, Origin: `https://${marker}.example` },
      body: JSON.stringify({ text: marker }),
    });

    expect(response.status).toBe(403);
    expect(capture.entries).toEqual([
      expect.objectContaining({
        requestId: response.headers.get('X-Request-Id'),
        method: 'POST',
        status: 403,
      }),
    ]);
    expect(JSON.stringify(capture.entries)).not.toContain(marker);
  });
});
