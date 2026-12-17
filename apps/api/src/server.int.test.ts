import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import { connect, createServer, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as settled, setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { errorEnvelopeSchema, healthResponseSchema } from '@herstelcoach/shared';
import { Hono } from 'hono';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { testClock } from '../test-support/clock.ts';
import {
  ownerRows,
  workerAppPool,
  workerAppUrl,
  workerDatabase,
} from '../test-support/databases.ts';
import { testDependencies, testSettings } from '../test-support/dependencies.ts';
import { makeAccount, makeOrganisation, twoOrganisations } from '../test-support/factories.ts';
import {
  E2E_APP_ENV,
  LOCAL_ADDRESS_HASH_KEY,
  LOCAL_SECOND_STEP_KEY,
  localServerSettings,
  localVideoSettings,
} from '../test-support/local-settings.ts';
import { captureLog } from '../test-support/log-capture.ts';
import { readOutbox } from '../test-support/outbox.ts';
import { signInAs } from '../test-support/sign-in.ts';
import {
  neverAnsweringListener,
  processesNaming,
  type TestServer,
  testServerVideo,
  unusedPortUrl,
} from '../test-support/test-servers.ts';
import { systemClock } from './clock.ts';
import type { Config, MailConfig } from './config.ts';
import { createIdentity } from './db/identity.ts';
import { createApp } from './http/create-app.ts';
import { type AppEnv, defineRoutes } from './http/routes.ts';
import type { EmailRequest } from './mail/mailer.ts';
import { createDependencies, drainThenClose, startServer } from './server.ts';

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
const pools: Pool[] = [];
// Removes the video directory of each server a test started, once the server has stopped.
const videoRemovals: (() => void)[] = [];
// Every video directory a server was given, none of which may outlast the tests.
const videoDirs: string[] = [];
// The file outbox of the started servers.
const outbox = mkdtempSync(join(tmpdir(), 'server-test-outbox-'));
// Programs a test makes to stand where ffmpeg or ffprobe is expected.
const programs = mkdtempSync(join(tmpdir(), 'server-test-programs-'));

afterAll(() => {
  rmSync(outbox, { recursive: true, force: true });
  rmSync(programs, { recursive: true, force: true });

  expect(videoDirs.length).toBeGreaterThan(0);
  expect(videoDirs.filter((dir) => existsSync(dir))).toEqual([]);
});

afterEach(async () => {
  for (const started of running.splice(0)) {
    if (started.child.exitCode === null && started.child.signalCode === null) {
      started.child.kill('SIGKILL');
    }
    await started.exited;
  }
  for (const remove of videoRemovals.splice(0)) {
    remove();
  }
  await Promise.all(listeners.splice(0).map((listener) => listener.close()));
  await Promise.all(
    pools
      .splice(0)
      .filter((pool) => !pool.ending)
      .map((pool) => pool.end()),
  );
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

/**
 * The settings of a server on a free port, given the database address it is to use, with a video
 * directory of its own that is removed after the test.
 */
async function serverSettings(databaseUrl: string) {
  const { hostname, port } = new URL(await unusedPortUrl());
  const video = testServerVideo();
  videoRemovals.push(video.remove);
  videoDirs.push(video.dir);
  return {
    hostname,
    port: Number(port),
    videoDir: video.dir,
    env: {
      ...video.settings,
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

/** The lines of the process's log that name an event, in the order written. */
function events(started: Started): unknown[] {
  return logLines(started).filter(
    (line) => typeof line === 'object' && line !== null && 'event' in line,
  );
}

/** Waits until the process has logged `event`; fails if it ends or takes 15 seconds. */
async function untilLogged(started: Started, event: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!started.stdout().includes(`"event":"${event}"`)) {
    if (started.child.exitCode !== null || Date.now() > deadline) {
      throw new Error(`The server did not log ${event}. Its output: ${started.stdout()}`);
    }
    await sleep(20);
  }
}

describe('server.ts, started with node', { timeout: 30_000 }, () => {
  it('answers the health check, and exits successfully on a stop signal', async () => {
    const server = await startServing(serverEntry, workerAppUrl());

    const response = await fetch(`${server.base}/api/health`);

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({ database: 'reachable' });
    // The start check makes the store's incoming/, and its probe leaves nothing behind in it.
    expect(readdirSync(server.videoDir)).toEqual(['incoming']);
    expect(readdirSync(join(server.videoDir, 'incoming'))).toEqual([]);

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

  it.each(['PUBLIC_BASE_URL', 'APP_ENV', 'VIDEO_DIR', 'FFMPEG_PATH', 'FFPROBE_PATH'] as const)(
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

// The first line ffmpeg answers to -version, recorded from a real call of Ubuntu 24.04's ffmpeg
// build 6.1.1-3ubuntu5. The stand-ins below answer it, or a line that differs from it
// in one way; which lines the start check accepts is implementation-derived.
const ffmpegVersionLine =
  'ffmpeg version 6.1.1-3ubuntu5 Copyright (c) 2000-2023 the FFmpeg developers';

/** A program at `path` that runs `script` with /bin/sh. */
function programAt(path: string, script: string): string {
  writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  return path;
}

describe('the start check of a started server', { timeout: 30_000 }, () => {
  /**
   * Starts server.ts with `change` applied to the settings, and expects it to stop with a failure
   * status before it listens, naming `name` and none of the changed values.
   */
  async function expectRefused(name: string, change: (videoDir: string) => Record<string, string>) {
    const settings = await serverSettings(workerAppUrl());
    const changed = change(settings.videoDir);

    const started = startEntry(serverEntry, { ...settings.env, ...changed });

    expect(await started.exited).toBe(1);
    expect(started.stderr()).toBe(`Invalid server settings: ${name}. Values are not shown.\n`);
    expect(started.stdout()).toBe('');
    expect(await accepts(settings.hostname, settings.port)).toBe(false);
    for (const value of [...Object.values(changed), settings.videoDir]) {
      expect(started.stderr()).not.toContain(value);
    }
  }

  it('stops, naming VIDEO_DIR, when the directory does not exist', async () => {
    await expectRefused('VIDEO_DIR', (videoDir) => ({ VIDEO_DIR: join(videoDir, 'missing') }));
  });

  // A directory without write permission still lets root write in it, so this test means
  // nothing when the tests run as root.
  it.skipIf(process.getuid?.() === 0)(
    'stops, naming VIDEO_DIR, when the directory cannot be written',
    async () => {
      await expectRefused('VIDEO_DIR', (videoDir) => {
        chmodSync(videoDir, 0o500);
        return {};
      });
    },
  );

  it('stops, naming VIDEO_DIR, when it names a file', async () => {
    await expectRefused('VIDEO_DIR', (videoDir) => {
      const file = join(videoDir, 'a-file');
      writeFileSync(file, '');
      return { VIDEO_DIR: file };
    });
  });

  it.each(['FFMPEG_PATH', 'FFPROBE_PATH'])(
    'stops, naming %s, when no program is at its path',
    async (name) => {
      await expectRefused(name, () => ({ [name]: join(programs, `${name}-missing`) }));
    },
  );

  it.each([
    ['FFMPEG_PATH', 'ffprobe', 'FFPROBE_PATH'],
    ['FFPROBE_PATH', 'ffmpeg', 'FFMPEG_PATH'],
  ])('stops, naming %s, when it names %s', async (name, _program, other) => {
    await expectRefused(name, () => ({ [name]: String(process.env[other]) }));
  });

  it.each([
    ['answers nothing', 'exit 0'],
    ['answers its version with a failure status', `echo "${ffmpegVersionLine}"; exit 1`],
    ['answers another version line', `echo "${ffmpegVersionLine.replace('ffmpeg', 'ffmpegx')}"`],
  ])('stops, naming FFMPEG_PATH, when its program %s', async (what, script) => {
    const program = programAt(join(programs, `ffmpeg-${what.replaceAll(' ', '-')}`), script);

    await expectRefused('FFMPEG_PATH', () => ({ FFMPEG_PATH: program }));
  });

  it('stops, naming every setting that failed, when several did', async () => {
    const settings = await serverSettings(workerAppUrl());

    const started = startEntry(serverEntry, {
      ...settings.env,
      VIDEO_DIR: join(settings.videoDir, 'missing'),
      FFPROBE_PATH: join(programs, 'ffprobe-missing'),
    });

    expect(await started.exited).toBe(1);
    expect(started.stderr()).toBe(
      'Invalid server settings: VIDEO_DIR, FFPROBE_PATH. Values are not shown.\n',
    );
  });

  // What a killed run left in incoming/: an upload's folder and a start check's probe folder, both
  // named as the store names them, and a file the store did not make.
  const uploadLeft = randomUUID();
  const probeLeft = 'start-check-a1B2c3';
  const foreign = 'not-made-by-the-store';

  /** Plants in `videoDir`'s `incoming/` what a killed run left there, and a foreign file. */
  function plantLeftovers(videoDir: string): string {
    const incoming = join(videoDir, 'incoming');
    mkdirSync(join(incoming, uploadLeft), { recursive: true });
    writeFileSync(join(incoming, uploadLeft, 'input'), 'part of an upload');
    writeFileSync(join(incoming, uploadLeft, 'output.mp4'), 'part of a conversion');
    mkdirSync(join(incoming, probeLeft));
    writeFileSync(join(incoming, foreign), 'kept');
    return incoming;
  }

  it('empties incoming/ at start, after the checks, of what the store made, and leaves a foreign file', async () => {
    const settings = await serverSettings(workerAppUrl());
    const incoming = plantLeftovers(settings.videoDir);

    const started = startEntry(serverEntry, settings.env);
    await untilListening(started, settings.hostname, settings.port);

    expect(readdirSync(incoming)).toEqual([foreign]);
    started.child.kill('SIGTERM');
    expect(await started.exited).toBe(0);
  });

  it('leaves incoming/ as it was when the start check refuses the settings', async () => {
    const settings = await serverSettings(workerAppUrl());
    const incoming = plantLeftovers(settings.videoDir);

    const started = startEntry(serverEntry, {
      ...settings.env,
      FFPROBE_PATH: join(programs, 'ffprobe-missing'),
    });

    expect(await started.exited).toBe(1);
    expect(readdirSync(incoming).sort()).toEqual([foreign, probeLeft, uploadLeft].sort());
    expect(readdirSync(join(incoming, uploadLeft)).sort()).toEqual(['input', 'output.mp4']);
  });

  // A folder without write permission still lets root remove what is in it, so this test means
  // nothing when the tests run as root.
  it.skipIf(process.getuid?.() === 0)(
    'stops, naming VIDEO_DIR, when what is in incoming/ cannot be removed',
    async () => {
      await expectRefused('VIDEO_DIR', (videoDir) => {
        const folder = join(plantLeftovers(videoDir), uploadLeft);
        chmodSync(folder, 0o500);
        // Made writable again before the test's directory is removed, however the test ends.
        videoRemovals.unshift(() => chmodSync(folder, 0o700));
        return {};
      });
    },
  );

  it('starts the program from its path, with -version as its one argument, no shell and an empty environment', async () => {
    // A folder whose name a shell would split, and a program that answers only when it is given
    // exactly -version and was started with no environment variable at all: /proc/<pid>/environ
    // holds the environment a process was started with, before its shell sets PWD of its own.
    const folder = join(programs, 'a folder; with spaces');
    mkdirSync(folder, { recursive: true });
    const program = programAt(
      join(folder, 'ffmpeg'),
      [
        'if [ "$#" = 1 ] && [ "$1" = -version ] && [ "$(wc -c < /proc/$$/environ)" -eq 0 ]; then',
        `  echo "${ffmpegVersionLine}"`,
        'else',
        '  exit 1',
        'fi',
      ].join('\n'),
    );

    const server = await startServing(serverEntry, workerAppUrl(), {
      env: { FFMPEG_PATH: program },
    });
    server.child.kill('SIGTERM');

    expect(await server.exited).toBe(0);
  });
});

describe('testServerVideo', () => {
  it('makes a writable directory of its own each time, which remove deletes, with the paths of the two programs from the environment', () => {
    const first = testServerVideo();
    const second = testServerVideo();
    try {
      expect(first.dir).not.toBe(second.dir);
      expect(statSync(first.dir).isDirectory()).toBe(true);
      expect(() => accessSync(first.dir, constants.W_OK)).not.toThrow();
      expect(() => accessSync(second.dir, constants.W_OK)).not.toThrow();
      expect(first.settings).toEqual({
        VIDEO_DIR: first.dir,
        FFMPEG_PATH: process.env.FFMPEG_PATH,
        FFPROBE_PATH: process.env.FFPROBE_PATH,
      });
    } finally {
      first.remove();
      second.remove();
    }

    expect(existsSync(first.dir)).toBe(false);
    expect(existsSync(second.dir)).toBe(false);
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
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(logLines(server)).toContainEqual({
      event: 'unhandled fetch error',
      error: 'MarkerCarryingError',
    });
    expect(server.stdout() + server.stderr()).not.toContain(marker);
  });
});

// What the cross-site request check asks of a POST.
const fromOwnApp = { 'Content-Type': 'application/json', Origin: publicBaseUrl };

/** Fails when `output` holds the database password or a key of the settings, in any form. */
function expectNoSettingsSecretIn(output: string): void {
  expect(output).not.toContain(new URL(workerAppUrl()).password);
  for (const key of [LOCAL_SECOND_STEP_KEY, LOCAL_ADDRESS_HASH_KEY]) {
    const bytes = Buffer.from(key, 'base64');
    const hex = bytes.toString('hex');
    for (const form of [
      key,
      bytes.toString('base64url'),
      hex,
      // As a Buffer is shown when it is inspected, and when it is written as JSON.
      (hex.match(/../g) ?? []).join(' '),
      JSON.stringify(bytes),
    ]) {
      expect(output).not.toContain(form);
    }
  }
}

describe('a started server stopped while its queue has work', { timeout: 30_000 }, () => {
  // The test entry's routes queue a job that logs that it started, waits until the server has
  // closed, and then queries the pool: on a pool already closed that query fails.
  async function stopWhileQueued(server: Awaited<ReturnType<typeof startServing>>, path: string) {
    const response = await fetch(`${server.base}${path}`, { method: 'POST', headers: fromOwnApp });
    expect(response.status).toBe(202);
    await untilLogged(server, 'test job started');
    server.child.kill('SIGTERM');
    return server.exited;
  }

  it('lets the running job finish, closes the pool after it, and exits successfully', async () => {
    const server = await startServing(testServerEntry, workerAppUrl());

    expect(await stopWhileQueued(server, '/api/queue-work')).toBe(0);

    expect(events(server)).toEqual([
      { event: 'test job started' },
      { event: 'test job finished', answered: 1 },
      { event: 'process exit', poolEnded: 'yes' },
    ]);
  });

  it('closes the pool and exits as a clean stop does when a job fails during the drain, and writes neither its message nor a key or password of the settings', async () => {
    const marker = 'MARKER-JOB-FAILS-6b2e';
    const password = 'MARKER-SMTP-PASSWORD-1f7a';
    const { port } = new URL(await unusedPortUrl());
    const server = await startServing(testServerEntry, workerAppUrl(), {
      env: {
        MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: port,
        SMTP_SECURE: 'false',
        MAIL_FROM: 'herstelcoach@localhost',
        SMTP_USER: 'herstelcoach',
        SMTP_PASSWORD: password,
        JOB_FAILS_WITH: marker,
      },
    });

    expect(await stopWhileQueued(server, '/api/queue-failing-work')).toBe(0);

    expect(events(server)).toEqual([
      { event: 'test job started' },
      { event: 'background job failed', kind: 'password-reset', error: 'MarkerCarryingError' },
      { event: 'process exit', poolEnded: 'yes' },
    ]);
    // The whole output of a start, a request, a failing job and a stop.
    const output = server.stdout() + server.stderr();
    expect(output).not.toContain(marker);
    expect(output).not.toContain(password);
    expectNoSettingsSecretIn(output);
  });

  it('sends a real reset email to a mail server that refuses it: the request is answered, the failed send is logged, the link stays stored, and the output holds neither the address, the name, nor a key or password of the settings', async () => {
    const password = 'MARKER-SMTP-PASSWORD-8c3d';
    const address = 'marker-address-5e9b@example.test';
    const name = 'Marker Naam-2f6a';
    const [organisation] = await twoOrganisations();
    await makeAccount(organisation, { email: address, name });
    const { port } = new URL(await unusedPortUrl());
    const server = await startServing(serverEntry, workerAppUrl(), {
      env: {
        MAIL_TRANSPORT: 'smtp',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: port,
        SMTP_SECURE: 'false',
        MAIL_FROM: 'herstelcoach@localhost',
        SMTP_USER: 'herstelcoach',
        SMTP_PASSWORD: password,
      },
    });

    const response = await fetch(`${server.base}/api/password-resets`, {
      method: 'POST',
      headers: fromOwnApp,
      body: JSON.stringify({ email: address }),
    });
    expect(response.status).toBe(202);
    await untilLogged(server, 'email not sent');
    server.child.kill('SIGTERM');
    expect(await server.exited).toBe(0);

    expect(events(server)).toContainEqual(
      expect.objectContaining({ event: 'email not sent', template: 'password-reset' }),
    );
    expect(await ownerRows('password_resets', organisation)).toHaveLength(1);
    // The whole output of a start, a request, a send that failed and a stop.
    const output = server.stdout() + server.stderr();
    for (const held of [address, name, password]) {
      expect(output).not.toContain(held);
    }
    expectNoSettingsSecretIn(output);
  });

  it('stops once, and as cleanly, when the other stop signal follows the first', async () => {
    const server = await startServing(testServerEntry, workerAppUrl());
    const response = await fetch(`${server.base}/api/queue-work`, {
      method: 'POST',
      headers: fromOwnApp,
    });
    expect(response.status).toBe(202);
    await untilLogged(server, 'test job started');

    server.child.kill('SIGTERM');
    server.child.kill('SIGINT');

    expect(await server.exited).toBe(0);
    expect(events(server)).toEqual([
      { event: 'test job started' },
      { event: 'test job finished', answered: 1 },
      { event: 'process exit', poolEnded: 'yes' },
    ]);
  });

  // The owner's ruling: a stop signal sent a second time is the way out of a stop that hangs.
  it.each(['SIGTERM', 'SIGINT'] as const)(
    'ends at once, its queued work unfinished, when %s is sent again while the stop is under way',
    async (signal) => {
      const server = await startServing(testServerEntry, workerAppUrl());
      const response = await fetch(`${server.base}/api/queue-work`, {
        method: 'POST',
        headers: fromOwnApp,
      });
      expect(response.status).toBe(202);
      await untilLogged(server, 'test job started');
      // A request in flight, its body half sent: the stop waits for it, and so does the job.
      const inFlight = connect(server.port, server.hostname);
      try {
        await new Promise<void>((resolve) => inFlight.once('connect', () => resolve()));
        inFlight.write(
          `POST /api/received HTTP/1.1\r\nHost: ${server.hostname}\r\nOrigin: ${publicBaseUrl}\r\n` +
            'Content-Type: application/json\r\nContent-Length: 10\r\n\r\n12345',
        );

        server.child.kill(signal);
        // The first signal has been taken once the server takes no new connection.
        const deadline = Date.now() + 15_000;
        while (await accepts(server.hostname, server.port)) {
          if (Date.now() > deadline) {
            throw new Error('The server went on accepting connections after the stop signal.');
          }
          await sleep(20);
        }
        expect(server.child.exitCode).toBeNull();
        expect(server.child.signalCode).toBeNull();

        server.child.kill(signal);

        expect(await server.exited).toBeNull();
        expect(server.child.signalCode).toBe(signal);
        expect(events(server)).toEqual([{ event: 'test job started' }]);
      } finally {
        inFlight.destroy();
      }
    },
  );
});

describe('a started server stopped during a conversion', { timeout: 30_000 }, () => {
  // The time startServer gives a stop before it ends every connection.
  const stopDeadlineMs = 20_000;
  // A sample of the test's own, long enough that its conversion takes seconds: 60 seconds of
  // 1280×720 at 30 frames a second, made with ffmpeg's test picture as the samples are.
  let sampleFolder = '';
  let sample = '';

  beforeAll(async () => {
    sampleFolder = mkdtempSync(join(tmpdir(), 'server-test-conversion-'));
    sample = join(sampleFolder, 'input');
    const settings = localVideoSettings(sampleFolder, process.env);
    await promisify(execFile)(
      settings.FFMPEG_PATH,
      [
        ...['-nostdin', '-hide_banner', '-v', 'error', '-y'],
        ...['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=60'],
        ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-f', 'mp4', sample],
      ],
      { env: {} },
    );
  }, 60_000);

  // A test that failed may leave an ffmpeg running on the sample, which no longer has a server.
  afterEach(() => {
    if (sample === '') {
      return;
    }
    for (const pid of processesNaming(sample)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // It ended meanwhile.
      }
    }
  });

  afterAll(() => {
    rmSync(sampleFolder, { recursive: true, force: true });
  });

  /**
   * Starts the test entry, whose conversion route queues one conversion of `sample` on the
   * server's own queue, with the converter `converter` names; asks for it, and waits until the
   * job has started.
   */
  async function serverConverting(
    converter: 'held' | 'real',
    more: { env?: Record<string, string>; nodeOptions?: readonly string[] } = {},
  ) {
    const server = await startServing(testServerEntry, workerAppUrl(), {
      env: { CONVERTER: converter, CONVERT_INPUT: sample, ...more.env },
      nodeOptions: more.nodeOptions,
    });
    const response = await fetch(`${server.base}/api/convert`, {
      method: 'POST',
      headers: fromOwnApp,
    });
    expect(response.status).toBe(202);
    await untilLogged(server, 'test conversion started');
    return server;
  }

  /** Sends a stop signal, and waits for the exit for at most the stop's own deadline. */
  async function stopped(server: Awaited<ReturnType<typeof startServing>>) {
    const signalledAt = performance.now();
    server.child.kill('SIGTERM');
    const exitCode = await Promise.race([server.exited, sleep(stopDeadlineMs, 'running')]);
    return { exitCode, stoppedAfter: performance.now() - signalledAt };
  }

  it('cancels the conversion of a converter held open, then closes the pool, within the stop deadline', async () => {
    const server = await serverConverting('held');

    const { exitCode, stoppedAfter } = await stopped(server);

    expect(exitCode).toBe(0);
    expect(stoppedAfter).toBeLessThan(stopDeadlineMs);
    // The job queried the pool after its conversion was cancelled: the pool closed after it.
    expect(events(server)).toEqual([
      { event: 'test conversion started' },
      { event: 'test conversion ended', outcome: 'cancelled', answered: 1 },
      { event: 'process exit', poolEnded: 'yes' },
    ]);
  });

  it('kills a running ffmpeg, leaving no program running, within the stop deadline', async () => {
    const server = await serverConverting('real');
    await expect
      .poll(() => processesNaming(sample).length, { interval: 5, timeout: 10_000 })
      .toBeGreaterThan(0);

    const { exitCode, stoppedAfter } = await stopped(server);

    expect(exitCode).toBe(0);
    expect(stoppedAfter).toBeLessThan(stopDeadlineMs);
    expect(processesNaming(sample)).toEqual([]);
    expect(events(server)).toEqual([
      { event: 'test conversion started' },
      { event: 'test conversion ended', outcome: 'cancelled', answered: 1 },
      { event: 'process exit', poolEnded: 'yes' },
    ]);
  });

  it('kills a running ffmpeg when the server ends on an error nothing caught, past the stop', async () => {
    // The test entry with a preload that throws, where nothing catches it, when it is signalled:
    // the server logs the error's class and leaves with process.exit, never reaching the queue.
    const server = await serverConverting('real', {
      env: { THROW_ON_SIGNAL: 'exception', THROW_MARKER: 'MARKER-CONVERTING-4e1a' },
      nodeOptions: ['--import', throwOnSignal],
    });
    await expect
      .poll(() => processesNaming(sample).length, { interval: 5, timeout: 10_000 })
      .toBeGreaterThan(0);

    server.child.kill('SIGUSR2');

    expect(await server.exited).toBe(1);
    // Left alone, the conversion would run on for seconds.
    await expect.poll(() => processesNaming(sample), { timeout: 2000 }).toEqual([]);
    expect(events(server)).toEqual([
      { event: 'test conversion started' },
      { event: 'uncaught exception', error: 'MarkerCarryingError' },
      { event: 'process exit', poolEnded: 'no' },
    ]);
  });
});

describe('a started server stopped while a client holds a request open', {
  timeout: 30_000,
}, () => {
  const stopDeadlineMs = 1000;

  it('closes the connection still open once the stop deadline passes, then drains the queue, closes the pool once and exits successfully', async () => {
    const server = await startServing(testServerEntry, workerAppUrl(), {
      env: { STOP_DEADLINE_MS: String(stopDeadlineMs) },
    });
    const response = await fetch(`${server.base}/api/queue-work`, {
      method: 'POST',
      headers: fromOwnApp,
    });
    expect(response.status).toBe(202);
    await untilLogged(server, 'test job started');
    // A request whose body is never finished. The server answers its headers with 100 Continue,
    // so the request is known to be in the server's hands before the stop.
    const stalled = connect(server.port, server.hostname);
    stalled.on('error', () => {});
    const stalledClosed = new Promise<true>((resolve) =>
      stalled.once('close', () => resolve(true)),
    );
    try {
      await new Promise<void>((resolve) => stalled.once('connect', () => resolve()));
      const continued = new Promise<void>((resolve) => stalled.once('data', () => resolve()));
      stalled.write(
        `POST /api/received HTTP/1.1\r\nHost: ${server.hostname}\r\nOrigin: ${publicBaseUrl}\r\n` +
          'Content-Type: application/json\r\nContent-Length: 10\r\nExpect: 100-continue\r\n\r\n',
      );
      await continued;
      stalled.write('12345');

      const signalledAt = performance.now();
      server.child.kill('SIGTERM');
      const exitCode = await Promise.race([server.exited, sleep(stopDeadlineMs + 8000, 'running')]);
      const stoppedAfter = performance.now() - signalledAt;

      expect(exitCode).toBe(0);
      expect(await Promise.race([stalledClosed, sleep(1000, false)])).toBe(true);
      // Held by the open connection until the deadline, and not past it by more than the stop's
      // own steps.
      expect(stoppedAfter).toBeGreaterThanOrEqual(stopDeadlineMs - 50);
      expect(stoppedAfter).toBeLessThan(stopDeadlineMs + 5000);
      // The cut-off request may leave a line of its own, in whatever form this entry's app log
      // gives a failed body read; the stop's own events are these three.
      const cutOffLine = (line: unknown) =>
        (line as { event?: unknown }).event === 'unhandled fetch error';
      expect(events(server).filter((line) => !cutOffLine(line))).toEqual([
        { event: 'test job started' },
        { event: 'test job finished', answered: 1 },
        { event: 'process exit', poolEnded: 'yes' },
      ]);
    } finally {
      stalled.destroy();
    }
  });

  it('stops without waiting for the deadline, given none, when no connection is open', async () => {
    const server = await startServing(testServerEntry, workerAppUrl());

    const signalledAt = performance.now();
    server.child.kill('SIGTERM');

    expect(await server.exited).toBe(0);
    // No deadline is given, so the server's own applies: a stop that waited for it would take
    // four times this bound.
    expect(performance.now() - signalledAt).toBeLessThan(5000);
    expect(events(server)).toEqual([{ event: 'process exit', poolEnded: 'yes' }]);
  });
});

describe('startServer, in this process, stopped while a request is still being answered', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('given no deadline, closes the connections left open 20 seconds after the stop signal, and calls onClosed once, after they have closed', async () => {
    const signals = ['SIGTERM', 'SIGINT'] as const;
    const before = signals.map((signal) => process.listeners(signal));
    const capture = captureLog();
    const app = new Hono<AppEnv>();
    let entered = () => {};
    const inFlight = new Promise<void>((resolve) => {
      entered = resolve;
    });
    app.post('/held', async (c) => {
      entered();
      await c.req.text();
      return c.body(null, 204);
    });
    let openAtClose: number | undefined;
    let closed = () => {};
    const stopped = new Promise<void>((resolve) => {
      closed = resolve;
    });
    let serving: Server | undefined;
    const onClosed = vi.fn(async () => {
      openAtClose = await new Promise<number>((resolve) => {
        serving?.getConnections((_error, count) => resolve(count));
      });
      closed();
    });
    const server = startServer(app, { host: '127.0.0.1', port: 0 }, capture.log, onClosed);
    serving = server;
    // What startServer listens to: called here as the signal would call it, so that no other
    // listener of this process hears a signal.
    const added = signals.map((signal, index) =>
      process.listeners(signal).filter((listener) => !before[index]?.includes(listener)),
    );
    const client = new Socket();
    client.on('error', () => {});
    try {
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      client.connect(port, '127.0.0.1');
      await new Promise<void>((resolve) => client.once('connect', () => resolve()));
      // A request whose body never ends: its handler waits for the rest.
      client.write(
        'POST /held HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: text/plain\r\n' +
          'Content-Length: 10\r\n\r\n12345',
      );
      await inFlight;
      const cut = vi.spyOn(server, 'closeAllConnections');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

      const stop = added[0]?.[0] as (() => void) | undefined;
      expect(added.map((listeners) => listeners.length)).toEqual([1, 1]);
      stop?.();
      await settled();
      vi.advanceTimersByTime(19_999);
      await settled();
      expect(cut).not.toHaveBeenCalled();
      expect(onClosed).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(cut).toHaveBeenCalledTimes(1);
      await stopped;

      expect(onClosed).toHaveBeenCalledTimes(1);
      expect(openAtClose).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      client.destroy();
      server.closeAllConnections();
      signals.forEach((signal, index) => {
        for (const listener of added[index] ?? []) {
          process.removeListener(signal, listener);
        }
      });
    }
  });
});

describe('the test server entry', { timeout: 30_000 }, () => {
  it.each(['soon', '', '0', '-5', '1.5', '2147483648'])(
    'does not start with the stop deadline "%s", which is no whole number of milliseconds a timer takes',
    async (deadline) => {
      const { env } = await serverSettings(workerAppUrl());

      const started = startEntry(testServerEntry, { ...env, STOP_DEADLINE_MS: deadline });

      expect(await started.exited).toBe(1);
      expect(started.stderr()).toBe(
        'STOP_DEADLINE_MS must be a whole number of milliseconds from 1 to 2147483647.\n',
      );
      expect(started.stdout()).toBe('');
    },
  );

  it('does not start in production', async () => {
    const { env } = await serverSettings(workerAppUrl());

    const started = startEntry(testServerEntry, { ...env, APP_ENV: 'production' });

    expect(await started.exited).toBe(1);
    expect(started.stderr()).toBe('The test server does not start in production.\n');
    expect(started.stdout()).toBe('');
  });
});

describe('createDependencies and drainThenClose, in this process', () => {
  const fileMail: MailConfig = { transport: 'file', outbox };

  function configWith(mail: MailConfig): Config {
    return {
      appEnv: 'test',
      databaseUrl: workerAppUrl(),
      publicBaseUrl,
      port: 1,
      host: '127.0.0.1',
      secondStepKey: { id: 'local-1', key: Buffer.alloc(32, 1) },
      addressHashKey: Buffer.alloc(32, 2),
      mail,
      video: { dir: '/not-used', ffmpegPath: '/not-used', ffprobePath: '/not-used' },
    };
  }

  function made(mail: MailConfig = fileMail) {
    const capture = captureLog();
    const config = configWith(mail);
    const { deps, pool } = createDependencies(config, capture.log);
    pools.push(pool);
    return { deps, pool, config, capture };
  }

  const email: EmailRequest = {
    to: 'ana@example.test',
    toName: 'Ana',
    template: 'invitation',
    language: 'en',
    link: `${publicBaseUrl}/invitation#token`,
  };

  it('hands handlers the log, the system clock, and of the settings only what a rule or a link needs', () => {
    const { deps, config, capture } = made({
      transport: 'smtp',
      host: '127.0.0.1',
      port: 2525,
      secure: false,
      requireTls: false,
      from: 'herstelcoach@localhost',
      auth: { user: 'herstelcoach', password: 'MARKER-SMTP-PASSWORD-9c3d' },
    });

    expect(deps.config).toEqual({
      appEnv: config.appEnv,
      publicBaseUrl: config.publicBaseUrl,
      secondStepKey: config.secondStepKey,
      addressHashKey: config.addressHashKey,
    });
    // Neither the database's address, which holds its password, nor the mail server's.
    expect(Object.keys(deps.config).sort()).toEqual([
      'addressHashKey',
      'appEnv',
      'publicBaseUrl',
      'secondStepKey',
    ]);
    expect(deps.log).toBe(capture.log);
    expect(deps.clock).toBe(systemClock);
  });

  it('makes the queue with two workers and fifty places, on the log it was given', async () => {
    const { deps, capture } = made();
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = 0;
    for (let job = 0; job < 53; job += 1) {
      deps.background.run('password-reset', async () => {
        started += 1;
        await released;
      });
    }
    for (let round = 0; round < 5; round += 1) {
      await settled();
    }

    // Two running, fifty waiting, and the fifty-third dropped.
    expect(started).toBe(2);
    expect(capture.entries).toEqual([{ event: 'background job dropped', kind: 'password-reset' }]);

    release();
    await deps.background.drain();
    expect(started).toBe(52);
  });

  it('makes the database, the identity lookups and the attempt store on the one pool it returns, which drainThenClose closes', async () => {
    const { deps, pool } = made();
    const addressHash = Buffer.alloc(32, 7);

    expect(await deps.db.isReachable()).toBe(true);
    expect(await deps.identity.accountByEmail('nobody@example.test')).toBeNull();
    await deps.attempts.clear(addressHash);

    await drainThenClose(deps.background, pool);

    expect(pool.ended).toBe(true);
    expect(await deps.db.isReachable()).toBe(false);
    await expect(deps.identity.accountByEmail('nobody@example.test')).rejects.toThrow();
    await expect(deps.attempts.clear(addressHash)).rejects.toThrow();
  });

  it('closes the pool only after the queued and running work has ended', async () => {
    const { deps, pool } = made();
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answered: number[] = [];
    for (let job = 0; job < 3; job += 1) {
      deps.background.run('password-reset', async () => {
        await released;
        answered.push((await pool.query('select 1')).rowCount ?? 0);
      });
    }

    const stopped = drainThenClose(deps.background, pool);
    for (let round = 0; round < 5; round += 1) {
      await settled();
    }

    expect(pool.ending).toBe(false);

    release();
    await stopped;

    expect(answered).toEqual([1, 1, 1]);
    expect(pool.ended).toBe(true);
  });

  it('writes emails to the outbox when the transport is file', async () => {
    const dir = mkdtempSync(join(outbox, 'file-transport-'));
    const { deps } = made({ transport: 'file', outbox: dir });

    expect(await deps.mailer.send(email)).toBe(true);

    expect(await readOutbox(dir)).toEqual([expect.objectContaining({ to: email.to })]);
  });

  it('sends emails over SMTP to the configured server when the transport is smtp', async () => {
    const { port } = new URL(await unusedPortUrl());
    const { deps, capture } = made({
      transport: 'smtp',
      host: '127.0.0.1',
      port: Number(port),
      secure: false,
      requireTls: false,
      from: 'herstelcoach@localhost',
    });

    // Nothing listens there: the SMTP mailer's connection is refused, which it logs by its code.
    expect(await deps.mailer.send(email)).toBe(false);

    expect(capture.entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ESOCKET' },
    ]);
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

describe('a stream route on a server started in this process', { timeout: 30_000 }, () => {
  const signals = ['SIGTERM', 'SIGINT'] as const;
  const size = 200 * 1024;
  const video = {
    contentTypes: { prefix: 'video/', exact: ['application/octet-stream'] },
    maxBytes: 500 * 1024 * 1024,
  };

  type Received = { route: string; unread: boolean; bytes: number };

  const stops: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const stop of stops.splice(0)) {
      await stop();
    }
  });

  /**
   * Serves, through `startServer`, an app with a stream route and another full route on the
   * worker's database, each counting the bytes of the body it receives, and a practitioner's
   * session for both. `entered` resolves when the stream route's handler starts.
   */
  async function serveStreamRoute() {
    const clock = testClock(new Date('2026-12-11T09:00:00.000Z'));
    const { cookie } = await signInAs(await makeOrganisation(), 'practitioner', { clock });
    const received: Received[] = [];
    let enter = () => {};
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const count = async (route: string, request: Request) => {
      const unread = !request.bodyUsed;
      let bytes = 0;
      const reader = request.body?.getReader();
      for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
        bytes += part.value.byteLength;
      }
      received.push({ route, unread, bytes });
      return bytes;
    };
    const routes = defineRoutes()
      .fullStream(
        'PUT',
        '/uploads/:uploadId',
        async (c) => {
          enter();
          return c.json({ bytes: await count('stream', c.req.raw) });
        },
        video,
      )
      .full('PUT', '/notes/:noteId', async (c) =>
        c.json({ bytes: await count('other', c.req.raw) }),
      );
    const { app } = createApp({
      ...testDependencies({
        config: testSettings,
        db: workerDatabase(),
        identity: createIdentity(workerAppPool()),
        clock,
        log: captureLog().log,
      }),
      routeSets: [routes],
    });
    const before = signals.map((signal) => process.listeners(signal));
    const server = startServer(
      app,
      { host: '127.0.0.1', port: 0 },
      captureLog().log,
      async () => {},
    );
    // startServer listens for the stop signals; this test stops the server itself.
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
    return { port, base: `http://127.0.0.1:${port}`, cookie, received, entered };
  }

  it('lets 200 kilobytes reach the stream route, whose handler receives them unread and counts them, and refuses them on another route', async () => {
    const { base, cookie, received } = await serveStreamRoute();
    const send = (path: string, type: string) =>
      fetch(`${base}${path}`, {
        method: 'PUT',
        headers: { 'Content-Type': type, Origin: testSettings.publicBaseUrl, Cookie: cookie },
        body: new Uint8Array(size),
      });

    const toStream = await send('/api/uploads/42', 'video/mp4');
    const toOther = await send('/api/notes/42', 'application/json');

    expect(toStream.status).toBe(200);
    expect(await toStream.json()).toEqual({ bytes: size });
    expect(toOther.status).toBe(400);
    expect(errorEnvelopeSchema.parse(await toOther.json()).error.code).toBe('invalid_input');
    expect(received).toEqual([{ route: 'stream', unread: true, bytes: size }]);
  });

  it("starts the stream route's handler before the body has all arrived", async () => {
    const { port, cookie, received, entered } = await serveStreamRoute();
    const socket = connect(port, '127.0.0.1');
    let raw = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      raw += chunk;
    });
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    const write = (piece: string | Uint8Array) =>
      new Promise<void>((written) => socket.write(piece, () => written()));
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()));

    await write(
      [
        'PUT /api/uploads/42 HTTP/1.1',
        `Host: 127.0.0.1:${port}`,
        'Content-Type: application/octet-stream',
        `Origin: ${testSettings.publicBaseUrl}`,
        `Cookie: ${cookie}`,
        `Content-Length: ${size}`,
        'Connection: close',
        '',
        '',
      ].join('\r\n'),
    );
    await write(new Uint8Array(64 * 1024));
    // The rest is sent only once the handler has started: a body held back until it had all
    // arrived would never reach it.
    const started = await Promise.race([entered.then(() => true), sleep(5000, false)]);
    expect(started, 'the handler started before the whole body had arrived').toBe(true);
    await write(new Uint8Array(size - 64 * 1024));
    await closed;

    expect(responsesIn(raw)).toEqual([{ status: 200, body: JSON.stringify({ bytes: size }) }]);
    expect(received).toEqual([{ route: 'stream', unread: true, bytes: size }]);
  });
});
