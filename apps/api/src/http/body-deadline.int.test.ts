import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { errorEnvelopeSchema } from '@herstelcoach/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { workerAppPool, workerDatabase } from '../../test-support/databases.ts';
import { testDependencies, testSettings } from '../../test-support/dependencies.ts';
import { makeOrganisation } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { createIdentity } from '../db/identity.ts';
import { startServer } from '../server.ts';
import { defaultBodyDeadlineMs } from './body-deadline.ts';
import { createApp } from './create-app.ts';
import { defineRoutes } from './routes.ts';

// The time a body is given in these tests, in place of the server's 30 seconds.
const limitMs = 600;
// How much earlier than the limit a test may see an answer: the timer's own granularity.
const timerSlackMs = 10;
const signals = ['SIGTERM', 'SIGINT'] as const;
const video = {
  contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
  maxBytes: 500 * 1024 * 1024,
};

type Answer = {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

type Exchange = {
  /** The answer, if one came before the server closed the connection or the test stopped. */
  readonly answer: Answer | undefined;
  /** From the first write to the answer's first byte, measured with `performance.now()`. */
  readonly answeredAfterMs: number | undefined;
  readonly closedByServer: boolean;
  /** From the first write to the server's closing of the connection, if it closed it. */
  readonly closedAfterMs: number | undefined;
};

/** Reads one HTTP/1.1 answer whose body has a declared length. */
function answerIn(raw: string): Answer | undefined {
  const headEnd = raw.indexOf('\r\n\r\n');
  if (!raw.startsWith('HTTP/1.1 ') || headEnd === -1) {
    return undefined;
  }
  const lines = raw.slice(0, headEnd).split('\r\n');
  const headers: Record<string, string> = {};
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(':');
    headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  const length = Number(headers['content-length'] ?? 0);
  const body = raw.slice(headEnd + 4, headEnd + 4 + length);
  return { status: Number(raw.slice(9, 12)), headers, body };
}

/**
 * Sends `steps` on one new connection — a text is written, a number waits that many milliseconds
 * — then waits until the server closes the connection, or `afterMs` more milliseconds pass.
 */
async function exchange(
  port: number,
  steps: readonly (string | number)[],
  afterMs = 2000,
): Promise<Exchange> {
  const socket = connect(port, '127.0.0.1');
  let raw = '';
  let firstByteAt: number | undefined;
  let closedAt: number | undefined;
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    firstByteAt ??= performance.now();
    raw += chunk;
  });
  // A write after the server closed the connection fails; what was received still counts.
  socket.on('error', () => {});
  const closed = new Promise<boolean>((resolve) =>
    socket.once('close', () => {
      closedAt = performance.now();
      resolve(true);
    }),
  );
  await new Promise<void>((resolve) => socket.once('connect', () => resolve()));
  let startedAt: number | undefined;
  for (const step of steps) {
    if (typeof step === 'number') {
      await sleep(step);
      continue;
    }
    if (socket.destroyed) {
      break;
    }
    startedAt ??= performance.now();
    await new Promise<void>((written) => socket.write(step, () => written()));
  }
  const closedByServer = await Promise.race([closed, sleep(afterMs, false)]);
  socket.destroy();
  const since = (at: number | undefined) =>
    at === undefined || startedAt === undefined ? undefined : at - startedAt;
  return {
    answer: answerIn(raw),
    answeredAfterMs: since(firstByteAt),
    closedByServer,
    closedAfterMs: closedByServer ? since(closedAt) : undefined,
  };
}

function head(port: number, requestLine: string, more: readonly string[]): string {
  return [
    requestLine,
    `Host: 127.0.0.1:${port}`,
    `Origin: ${testSettings.publicBaseUrl}`,
    ...more,
    '',
    '',
  ].join('\r\n');
}

/** `count` single bytes of a body, `everyMs` milliseconds apart. */
function trickle(count: number, everyMs: number): (string | number)[] {
  return Array.from({ length: count }, () => [everyMs, 'x']).flat();
}

/** One piece of a body sent without a length. */
function chunk(text: string): string {
  return `${text.length.toString(16)}\r\n${text}\r\n`;
}

const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const stop of stops.splice(0)) {
    await stop();
  }
});

type Received = { readonly route: string; readonly body: string };

/**
 * Serves, through `startServer`, an app made by `createApp` with a body limit of `deadlineMs`, or
 * with none given for `'default'`: a route that reads its JSON body and answers what it received;
 * one that reads its body and records it, or records that its read failed; one that reads its body, then
 * works twice the limit; one that works twice the limit and reads no body, for GET and POST; and
 * a stream route that counts the bytes of its body. A practitioner's session is made for the
 * stream route. `entered` holds when, by `performance.now()`, each route's handler started.
 */
async function serveWithLimit(deadlineMs: number | 'default' = limitMs) {
  const clock = testClock(new Date('2026-12-11T09:00:00.000Z'));
  const { cookie } = await signInAs(await makeOrganisation(), 'practitioner', { clock });
  const capture = captureLog();
  const received: Received[] = [];
  const failedReads: string[] = [];
  const entered: Record<string, number> = {};
  const routes = defineRoutes()
    .public('POST', '/notes', async (c) => {
      const body = await c.req.text();
      received.push({ route: 'notes', body });
      return c.json({ received: body.length });
    })
    .public('POST', '/record', async (c) => {
      const body = await c.req.text().catch((error: unknown) => {
        failedReads.push('record');
        throw error;
      });
      received.push({ route: 'record', body });
      return c.json({ received: body.length });
    })
    .public('POST', '/slow-after-body', async (c) => {
      const body = await c.req.text();
      received.push({ route: 'slow-after-body', body });
      await sleep(2 * limitMs);
      return c.json({ received: body.length });
    })
    .public('GET', '/slow', async (c) => {
      entered.slow = performance.now();
      await sleep(2 * limitMs);
      return c.json({ worked: true });
    })
    .public('POST', '/slow', async (c) => {
      entered.slow = performance.now();
      await sleep(2 * limitMs);
      return c.json({ worked: true });
    })
    .fullStream(
      'PUT',
      '/uploads/:uploadId',
      async (c) => {
        let bytes = 0;
        const reader = c.req.raw.body?.getReader();
        for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
          bytes += part.value.byteLength;
        }
        received.push({ route: 'stream', body: `${bytes} bytes` });
        return c.json({ bytes });
      },
      video,
    );
  const { app } = createApp({
    ...testDependencies({
      config: testSettings,
      db: workerDatabase(),
      identity: createIdentity(workerAppPool()),
      clock,
      log: capture.log,
    }),
    routeSets: [routes],
    ...(deadlineMs === 'default' ? {} : { bodyDeadlineMs: deadlineMs }),
  });
  const before = signals.map((signal) => process.listeners(signal));
  const server = startServer(app, { host: '127.0.0.1', port: 0 }, capture.log, async () => {});
  // startServer listens for the stop signals; these tests stop the server themselves.
  const added = signals.map((signal, index) =>
    process.listeners(signal).filter((listener) => !before[index]?.includes(listener)),
  );
  stops.push(async () => {
    signals.forEach((signal, index) => {
      for (const listener of added[index] ?? []) {
        process.removeListener(signal, listener);
      }
    });
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { app, server, port, cookie, received, failedReads, entered, entries: capture.entries };
}

const json = 'Content-Type: application/json';

describe('the time limit on a body, on a server started in this process', {
  timeout: 30_000,
}, () => {
  it.each<[string, (port: number) => (string | number)[]]>([
    [
      'with a declared length',
      (port) => [
        head(port, 'POST /api/notes HTTP/1.1', [json, 'Content-Length: 20']),
        '{"text":"',
        limitMs + 400,
        'abcdefghi"}',
      ],
    ],
    [
      // The body limit reads such a body whole before the route runs: answered at the limit, the
      // check stands before it.
      'sent in pieces without a length, which the body limit reads whole',
      (port) => [
        head(port, 'POST /api/notes HTTP/1.1', [json, 'Transfer-Encoding: chunked']),
        chunk('{"text":"'),
        limitMs + 400,
        chunk('abc"}'),
        '0\r\n\r\n',
      ],
    ],
  ])(
    'answers a body %s that has not all arrived at the limit with invalid_input and closes the connection, at the limit',
    async (_case, steps) => {
      const { port, received, entries } = await serveWithLimit();

      const { answer, answeredAfterMs, closedByServer } = await exchange(port, steps(port));

      expect(answer?.status).toBe(400);
      expect(errorEnvelopeSchema.parse(JSON.parse(answer?.body ?? '')).error).toEqual({
        code: 'invalid_input',
        message: 'The request body did not arrive in time.',
      });
      expect(answer?.headers.connection).toBe('close');
      expect(answer?.headers['cache-control']).toBe('no-store');
      expect(closedByServer).toBe(true);
      // Answered at the limit, before the rest of the body was sent.
      expect(answeredAfterMs).toBeGreaterThanOrEqual(limitMs - timerSlackMs);
      expect(answeredAfterMs).toBeLessThan(limitMs + 400);
      expect(received).toEqual([]);
      // One line for the request, with the answer's status, and nothing logged as an error.
      await sleep(200);
      expect(entries).toEqual([expect.objectContaining({ route: '/api/notes', status: 400 })]);
    },
  );

  it('ends the body read of a request answered too slow, so that its handler records nothing', async () => {
    const { port, received, failedReads } = await serveWithLimit();

    const { answer, closedByServer } = await exchange(port, [
      head(port, 'POST /api/record HTTP/1.1', [json, 'Content-Length: 20']),
      '{"text":"',
    ]);

    expect(answer?.status).toBe(400);
    expect(closedByServer).toBe(true);
    // The handler's read of the body fails, rather than waiting for bytes that cannot come.
    await vi.waitFor(() => expect(failedReads).toEqual(['record']), { timeout: 5000 });
    expect(received).toEqual([]);
  });

  it.each<[string, string, readonly string[], number]>([
    // The adapter does not end the body of a GET: the time limit does, at the limit.
    ['a GET', 'GET /api/nowhere HTTP/1.1', [], limitMs - timerSlackMs],
    // The adapter drops the rest of a POST's body for half a second, then closes the connection.
    ['a POST', 'POST /api/nowhere HTTP/1.1', [json], 0],
  ])(
    'closes the connection by the limit when %s answered before its body arrives goes on sending it',
    async (_case, requestLine, more, notBeforeMs) => {
      const { port } = await serveWithLimit();

      const { answer, answeredAfterMs, closedByServer, closedAfterMs } = await exchange(port, [
        head(port, requestLine, [...more, 'Content-Length: 100']),
        'x',
        ...trickle(20, 100),
      ]);

      expect(answer?.status).toBe(404);
      expect(answeredAfterMs).toBeLessThan(limitMs / 2);
      expect(closedByServer).toBe(true);
      expect(closedAfterMs).toBeGreaterThanOrEqual(notBeforeMs);
      expect(closedAfterMs).toBeLessThan(limitMs + 400);
    },
  );

  it('answers a body sent in two parts that both arrive within the limit', async () => {
    const { port, received } = await serveWithLimit();

    const { answer } = await exchange(port, [
      head(port, 'POST /api/notes HTTP/1.1', [json, 'Content-Length: 14', 'Connection: close']),
      '{"text":',
      limitMs / 3,
      '"abc"}',
    ]);

    expect(answer?.status).toBe(200);
    expect(JSON.parse(answer?.body ?? '')).toEqual({ received: 14 });
    expect(received).toEqual([{ route: 'notes', body: '{"text":"abc"}' }]);
  });

  it('answers normally when the body arrived in time and the handler then works longer than the limit', async () => {
    const { port, received } = await serveWithLimit();
    const body = '{"text":"abc"}';

    const { answer, answeredAfterMs } = await exchange(port, [
      head(port, 'POST /api/slow-after-body HTTP/1.1', [
        json,
        `Content-Length: ${body.length}`,
        'Connection: close',
      ]),
      body,
    ]);

    expect(answer?.status).toBe(200);
    expect(JSON.parse(answer?.body ?? '')).toEqual({ received: body.length });
    expect(answeredAfterMs).toBeGreaterThanOrEqual(2 * limitMs - timerSlackMs);
    expect(received).toEqual([{ route: 'slow-after-body', body }]);
  });

  it('does not time a body sent to a stream route', async () => {
    const { port, cookie, received } = await serveWithLimit();

    const { answer, answeredAfterMs } = await exchange(port, [
      head(port, 'PUT /api/uploads/42 HTTP/1.1', [
        'Content-Type: application/octet-stream',
        `Cookie: ${cookie}`,
        'Content-Length: 2048',
        'Connection: close',
      ]),
      'x'.repeat(1024),
      limitMs + 400,
      'x'.repeat(1024),
    ]);

    expect(answer?.status).toBe(200);
    expect(JSON.parse(answer?.body ?? '')).toEqual({ bytes: 2048 });
    expect(answeredAfterMs).toBeGreaterThanOrEqual(limitMs + 400 - timerSlackMs);
    expect(received).toEqual([{ route: 'stream', body: '2048 bytes' }]);
  });

  it.each<[string, string, readonly string[]]>([
    ['a GET', 'GET /api/slow HTTP/1.1', []],
    ['a POST with neither a length nor pieces', 'POST /api/slow HTTP/1.1', [json]],
    ['a POST with a length of zero', 'POST /api/slow HTTP/1.1', [json, 'Content-Length: 0']],
  ])(
    'neither delays nor times %s without a body, whose handler works longer than the limit',
    async (_case, requestLine, more) => {
      const { port, entered } = await serveWithLimit();
      const sentAt = performance.now();

      const { answer, answeredAfterMs } = await exchange(port, [
        head(port, requestLine, [...more, 'Connection: close']),
      ]);

      expect(answer?.status).toBe(200);
      expect(JSON.parse(answer?.body ?? '')).toEqual({ worked: true });
      expect(answeredAfterMs).toBeGreaterThanOrEqual(2 * limitMs - timerSlackMs);
      expect((entered.slow ?? Number.POSITIVE_INFINITY) - sentAt).toBeLessThan(limitMs);
    },
  );

  it.each<[string, (port: number) => (string | number)[], number]>([
    [
      'once its body has arrived and the answer is sent',
      (port) => [
        head(port, 'POST /api/notes HTTP/1.1', [json, 'Content-Length: 14', 'Connection: close']),
        '{"text":',
        50,
        '"abc"}',
      ],
      2000,
    ],
    [
      // The client waits a moment for an answer that does not come, then closes the connection.
      'once the client has gone away in the middle of its body',
      (port) => [head(port, 'POST /api/notes HTTP/1.1', [json, 'Content-Length: 14']), '{"text":'],
      100,
    ],
    [
      // The answer goes out first; the timer runs on until the body's end.
      'answered before its body arrives, once the body has arrived',
      (port) => [
        head(port, 'GET /api/nowhere HTTP/1.1', ['Content-Length: 14']),
        '{"text":',
        50,
        '"abc"}',
      ],
      300,
    ],
    [
      // The adapter drops the rest of the body for half a second, then closes the connection: the
      // request itself then reports neither the body's end nor its own close.
      'answered before its body arrives, once the adapter has closed its connection',
      (port) => [
        head(port, 'POST /api/nowhere HTTP/1.1', [json, 'Content-Length: 100']),
        'x',
        ...trickle(20, 100),
      ],
      2000,
    ],
  ])('stops the timer of a request %s', async (_case, steps, waitMs) => {
    // A limit no test waits for, and no other timer of the server has: its timer is told apart.
    const longLimitMs = 10 * 60 * 1000 + 17;
    const { port } = await serveWithLimit(longLimitMs);
    const made = vi.spyOn(globalThis, 'setTimeout');
    const cleared = vi.spyOn(globalThis, 'clearTimeout');

    await exchange(port, steps(port), waitMs);

    await vi.waitFor(
      () => {
        const index = made.mock.calls.findIndex(([, delay]) => delay === longLimitMs);
        const timer = made.mock.results[index]?.value;
        expect(timer).toBeDefined();
        expect(cleared.mock.calls.map(([handle]) => handle)).toContain(timer);
      },
      { timeout: 5000 },
    );
  });

  it('gives a body 30 seconds when createApp is given no time', async () => {
    expect(defaultBodyDeadlineMs).toBe(30_000);
    const { port } = await serveWithLimit('default');
    const made = vi.spyOn(globalThis, 'setTimeout');

    const { answer } = await exchange(port, [
      head(port, 'POST /api/notes HTTP/1.1', [json, 'Content-Length: 14', 'Connection: close']),
      '{"text":"abc"}',
    ]);

    expect(answer?.status).toBe(200);
    expect(made.mock.calls.map(([, delay]) => delay)).toContain(30_000);
  });

  it('does nothing under an in-process test request, which has no Node.js request to time', async () => {
    const { app, received } = await serveWithLimit();
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode('{"text":'));
        await sleep(limitMs + 400);
        controller.enqueue(encoder.encode('"abc"}'));
        controller.close();
      },
    });

    const response = await app.request('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: testSettings.publicBaseUrl },
      body,
      duplex: 'half',
    } as RequestInit);

    expect(response.status).toBe(200);
    expect(received).toEqual([{ route: 'notes', body: '{"text":"abc"}' }]);
  });
});

describe("Node's limit on a whole request, on the server startServer returns", () => {
  it('is 30 minutes, and the limit on its head stays within it', async () => {
    const { server } = await serveWithLimit();

    expect(server.requestTimeout).toBe(30 * 60 * 1000);
    expect(server.headersTimeout).toBeLessThanOrEqual(server.requestTimeout);
  });
});
