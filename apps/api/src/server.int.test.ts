import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { healthResponseSchema } from '@herstelcoach/shared';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { workerAppUrl } from '../test-support/databases.ts';
import { E2E_APP_ENV, localServerSettings } from '../test-support/local-settings.ts';
import {
  neverAnsweringListener,
  type TestServer,
  unusedPortUrl,
} from '../test-support/test-servers.ts';

const publicBaseUrl = 'http://localhost:5173';
const limit = 100 * 1024;

type Started = {
  readonly child: ChildProcess;
  /** Resolves with the exit code once the process has ended and its output is read. */
  readonly exited: Promise<number | null>;
  stdout(): string;
  stderr(): string;
};

const running: Started[] = [];
const listeners: TestServer[] = [];
// The file outbox of the started servers.
const outbox = mkdtempSync(join(tmpdir(), 'server-test-outbox-'));

afterAll(() => {
  rmSync(outbox, { recursive: true, force: true });
});

afterEach(async () => {
  for (const started of running.splice(0)) {
    if (started.child.exitCode === null && started.child.signalCode === null) {
      started.child.kill('SIGKILL');
    }
    await started.exited;
  }
  await Promise.all(listeners.splice(0).map((listener) => listener.close()));
});

// The real entry file, and the two test-only files in test support that start or disturb it.
const serverEntry = join(import.meta.dirname, 'server.ts');
const testSupport = join(import.meta.dirname, '..', 'test-support');
const testServerEntry = join(testSupport, 'test-server.entry.ts');
const throwOnSignal = pathToFileURL(join(testSupport, 'throw-on-signal.preload.ts')).href;

/** Starts an entry file on the project's Node.js, with only the given settings. */
function startEntry(
  file: string,
  env: Record<string, string>,
  nodeOptions: readonly string[] = [],
): Started {
  const child = spawn(process.execPath, [...nodeOptions, file], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk;
  });
  const exited = new Promise<number | null>((resolve) => {
    child.on('close', (code) => resolve(code));
  });
  const started = { child, exited, stdout: () => stdout, stderr: () => stderr };
  running.push(started);
  return started;
}

/** The settings of a server on a free port, given the database address it is to use. */
async function serverSettings(databaseUrl: string) {
  const { hostname, port } = new URL(await unusedPortUrl());
  return {
    hostname,
    port: Number(port),
    env: {
      APP_ENV: E2E_APP_ENV,
      DATABASE_URL: databaseUrl,
      PUBLIC_BASE_URL: publicBaseUrl,
      PORT: port,
      HOST: hostname,
      ...localServerSettings(outbox),
    },
  };
}

function accepts(hostname: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, hostname);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/** Waits until the started server accepts connections; fails if it ends or takes 15 seconds. */
async function untilListening(started: Started, hostname: string, port: number): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!(await accepts(hostname, port))) {
    if (started.child.exitCode !== null || Date.now() > deadline) {
      throw new Error(
        `The server did not start. Its output: ${started.stdout()}${started.stderr()}`,
      );
    }
    await sleep(50);
  }
}

async function startServing(
  file: string,
  databaseUrl: string,
  more: { env?: Record<string, string>; nodeOptions?: readonly string[] } = {},
) {
  const settings = await serverSettings(databaseUrl);
  const started = startEntry(file, { ...settings.env, ...more.env }, more.nodeOptions);
  await untilListening(started, settings.hostname, settings.port);
  return { ...started, ...settings, base: `http://${settings.hostname}:${settings.port}` };
}

/** Every line the process wrote to its log. */
function logLines(started: Started): unknown[] {
  return started
    .stdout()
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line));
}

describe('server.ts, started with node', { timeout: 30_000 }, () => {
  it('answers the health check, and exits successfully on a stop signal', async () => {
    const server = await startServing(serverEntry, workerAppUrl());

    const response = await fetch(`${server.base}/api/health`);

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({ database: 'reachable' });

    server.child.kill('SIGTERM');

    expect(await server.exited).toBe(0);
  });

  it('finishes a request in flight on a stop signal, then exits successfully', async () => {
    let reachDatabase = () => {};
    const handlerRunning = new Promise<void>((resolve) => {
      reachDatabase = resolve;
    });
    // A database that never answers holds the health check for its 2-second limit.
    const database = await neverAnsweringListener(() => reachDatabase());
    listeners.push(database);
    const server = await startServing(serverEntry, database.url);

    const answer = fetch(`${server.base}/api/health`);
    await handlerRunning;
    server.child.kill('SIGTERM');
    const response = await answer;
    const answeredAt = performance.now();

    expect(response.status).toBe(503);
    expect(healthResponseSchema.parse(await response.json())).toEqual({
      database: 'unreachable',
    });
    expect(await server.exited).toBe(0);
    // fetch keeps its connection open for a next request; the server does not wait for it to
    // let go, which takes seconds.
    expect(performance.now() - answeredAt).toBeLessThan(1000);
  });

  it.each(['PUBLIC_BASE_URL', 'APP_ENV'] as const)(
    'exits with a failure status and names the variable when %s is missing',
    async (name) => {
      const { env } = await serverSettings(workerAppUrl());
      const { [name]: _left, ...without } = env;

      const started = startEntry(serverEntry, without);

      expect(await started.exited).toBe(1);
      expect(started.stderr()).toContain(name);
      expect(started.stdout() + started.stderr()).not.toContain(new URL(workerAppUrl()).password);
    },
  );

  it('exits with a failure status, naming the setting and not the value, when a key is malformed', async () => {
    const marker = 'MARKER-SERVER-KEY-2a6f';
    const { env } = await serverSettings(workerAppUrl());

    const started = startEntry(serverEntry, { ...env, SECOND_STEP_KEY: marker });

    expect(await started.exited).toBe(1);
    expect(started.stderr()).toContain('SECOND_STEP_KEY');
    expect(started.stdout() + started.stderr()).not.toContain(marker);
  });

  it.each([
    ['thrown', 'exception', 'uncaught exception'],
    ['rejected', 'rejection', 'unhandled rejection'],
  ])(
    'when an error is %s where nothing catches it, logs its class and not the marker, and exits with a failure status',
    async (_how, how, event) => {
      const marker = `MARKER-UNCAUGHT-${how}-81c4`;
      // The real entry file, with a preload that throws when it is signalled.
      const server = await startServing(serverEntry, workerAppUrl(), {
        env: { THROW_ON_SIGNAL: how, THROW_MARKER: marker },
        nodeOptions: ['--import', throwOnSignal],
      });

      server.child.kill('SIGUSR2');

      expect(await server.exited).toBe(1);
      expect(logLines(server)).toEqual([{ event, error: 'MarkerCarryingError' }]);
      expect(server.stdout() + server.stderr()).not.toContain(marker);
    },
  );

  it('says why, by class and code, when its port is taken, and exits with a failure status', async () => {
    const settings = await serverSettings(workerAppUrl());
    const taken = createServer();
    await new Promise<void>((resolve) => taken.listen(settings.port, settings.hostname, resolve));
    try {
      const started = startEntry(serverEntry, settings.env);

      expect(await started.exited).toBe(1);
      expect(logLines(started)).toEqual([
        { event: 'server error', error: 'Error', code: 'EADDRINUSE' },
      ]);
      expect(started.stderr()).toBe('');
    } finally {
      await new Promise<void>((resolve) => taken.close(() => resolve()));
    }
  });
});

describe('a started server whose app fails to answer an error', { timeout: 30_000 }, () => {
  it('answers 500 with nothing in it, and logs the class of what went wrong and not its message', async () => {
    const marker = 'MARKER-FETCH-FAILED-3d9e';
    const server = await startServing(testServerEntry, workerAppUrl(), {
      env: { LOG_FAILS_WITH: marker },
    });

    const response = await fetch(`${server.base}/api/log-fails`);
    const body = await response.text();
    server.child.kill('SIGTERM');
    await server.exited;

    expect(response.status).toBe(500);
    expect(body).toBe('');
    expect(logLines(server)).toContainEqual({
      event: 'unhandled fetch error',
      error: 'MarkerCarryingError',
    });
    expect(server.stdout() + server.stderr()).not.toContain(marker);
  });
});

type Exchange = {
  readonly responses: readonly { status: number; body: string }[];
  readonly closedByServer: boolean;
};

/** Splits what the server sent into responses, each read by its declared length. */
function responsesIn(raw: string): Exchange['responses'] {
  const responses: { status: number; body: string }[] = [];
  let rest = raw;
  while (rest.startsWith('HTTP/1.1 ')) {
    const headEnd = rest.indexOf('\r\n\r\n');
    if (headEnd === -1) {
      throw new Error(`An incomplete response: ${rest}`);
    }
    const head = rest.slice(0, headEnd);
    const length = /\r\ncontent-length: *([0-9]+)/i.exec(head)?.[1];
    const bodyStart = headEnd + 4;
    const bodyEnd = length === undefined ? rest.length : bodyStart + Number(length);
    responses.push({ status: Number(head.slice(9, 12)), body: rest.slice(bodyStart, bodyEnd) });
    rest = rest.slice(bodyEnd);
  }
  if (rest !== '') {
    throw new Error(`Something that is not a response: ${rest.slice(0, 200)}`);
  }
  return responses;
}

/**
 * Writes `pieces` one after the other on one connection, then reads until the server closes the
 * connection or 2 seconds pass without it.
 */
async function exchange(
  hostname: string,
  port: number,
  pieces: readonly string[],
): Promise<Exchange> {
  const socket = connect(port, hostname);
  let raw = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    raw += chunk;
  });
  // A write after the server closed the connection fails; what was received still counts.
  socket.on('error', () => {});
  const closed = new Promise<boolean>((resolve) => socket.once('close', () => resolve(true)));
  for (const piece of pieces) {
    if (socket.destroyed) {
      break;
    }
    await new Promise<void>((written) => socket.write(piece, () => written()));
  }
  const closedByServer = await Promise.race([closed, sleep(2000, false)]);
  socket.destroy();
  return { responses: responsesIn(raw), closedByServer };
}

function head(host: string, lengthHeader: string): string {
  return [
    'POST /api/received HTTP/1.1',
    `Host: ${host}`,
    'Content-Type: application/json',
    `Origin: ${publicBaseUrl}`,
    lengthHeader,
    '',
    '',
  ].join('\r\n');
}

function chunked(size: number): string[] {
  const piece = 'x'.repeat(1024);
  const pieces: string[] = [];
  for (let sent = 0; sent < size; sent += piece.length) {
    pieces.push(`${piece.length.toString(16)}\r\n${piece}\r\n`);
  }
  return [...pieces, '0\r\n\r\n'];
}

/** Stops the started server and returns the size of every body its route logged as received. */
async function bodiesReceived(server: Started): Promise<number[]> {
  server.child.kill('SIGTERM');
  await server.exited;
  return server
    .stdout()
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.event === 'body received')
    .map((entry) => entry.bytes);
}

describe('the body limit on a started server, for a request whose declared length is wrong', {
  timeout: 30_000,
}, () => {
  const over = 'x'.repeat(limit + 50 * 1024);

  it('lets a body of 100 kilobytes with its true length reach the route, which reports it', async () => {
    const server = await startServing(testServerEntry, workerAppUrl());
    const host = `${server.hostname}:${server.port}`;

    const { responses } = await exchange(server.hostname, server.port, [
      head(host, `Content-Length: ${limit}`),
      'x'.repeat(limit),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200]);
    expect(JSON.parse(responses[0]?.body ?? '')).toEqual({ received: limit });
    expect(await bodiesReceived(server)).toEqual([limit]);
  });

  it('lets a body sent in pieces without a length, under 100 kilobytes, reach the route whole', async () => {
    const server = await startServing(testServerEntry, workerAppUrl());
    const host = `${server.hostname}:${server.port}`;
    const size = 50 * 1024;

    const { responses } = await exchange(server.hostname, server.port, [
      head(host, 'Transfer-Encoding: chunked'),
      ...chunked(size),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200]);
    expect(JSON.parse(responses[0]?.body ?? '')).toEqual({ received: size });
    expect(await bodiesReceived(server)).toEqual([size]);
  });

  it.each<[string, (host: string) => string[]]>([
    [
      'a body longer than its declared length',
      (host) => [head(host, `Content-Length: ${limit}`), over],
    ],
    [
      'a body sent in pieces without a length, passing 100 kilobytes',
      (host) => [head(host, 'Transfer-Encoding: chunked'), ...chunked(limit + 50 * 1024)],
    ],
    ['a length that is not a number', (host) => [head(host, 'Content-Length: abc'), over]],
  ])('refuses %s, and the route never receives more than 100 kilobytes', async (_case, pieces) => {
    const server = await startServing(testServerEntry, workerAppUrl());

    const { responses, closedByServer } = await exchange(
      server.hostname,
      server.port,
      pieces(`${server.hostname}:${server.port}`),
    );

    // Refused: answered invalid_input or a bad request — both 400 — or the connection closed.
    expect(responses.some(({ status }) => status === 400) || closedByServer).toBe(true);
    for (const response of responses) {
      expect([200, 400]).toContain(response.status);
      if (response.status === 200) {
        expect(JSON.parse(response.body).received).toBeLessThanOrEqual(limit);
      }
    }
    for (const bytes of await bodiesReceived(server)) {
      expect(bytes).toBeLessThanOrEqual(limit);
    }
  });
});
