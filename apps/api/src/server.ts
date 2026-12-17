import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import type { Pool } from 'pg';
import { buildApp, type ServerDependencies } from './app.ts';
import { type Background, createBackground } from './background.ts';
import { systemClock } from './clock.ts';
import { type Config, invalidSettingsMessage, loadConfig, type VideoConfig } from './config.ts';
import { createAttemptStore } from './db/attempts.ts';
import { createDatabase } from './db/database.ts';
import { createIdentity } from './db/identity.ts';
import { type AppPool, createAppPool } from './db/pool.ts';
import type { AppEnv } from './http/routes.ts';
import { createConversionQueue } from './library/conversion-queue.ts';
import { answersVersion, createConverter } from './library/video-converter.ts';
import { createVideoStore } from './library/video-store.ts';
import { errorClass, errorCode, type Log, writeLog } from './log.ts';
import { mailerFor } from './mail/mailer.ts';

/**
 * Logs an error nothing caught, or a rejection nothing handled, by its class only, and ends the
 * process with a failure status. Without this Node.js prints the whole error, and a database
 * error's message carries the statement and its values.
 */
export function exitOnUncaught(log: Log): void {
  const exitAfter = (event: string) => (error: unknown) => {
    try {
      log({ event, error: errorClass(error) });
    } finally {
      process.exit(1);
    }
  };
  process.on('uncaughtException', exitAfter('uncaught exception'));
  process.on('unhandledRejection', exitAfter('unhandled rejection'));
}

/**
 * What every handler is given, each part made once: the application pool, the database context,
 * the identity lookups and the attempt store on it, the clock, the mailer the settings choose and
 * the background queue; and the video parts — the store on the video directory, the converter on the two
 * programs and the conversion queue. Nothing here touches the database or the video directory; the
 * pool connects on first use. Returns the pool too, for `drainThenClose`.
 */
export function createDependencies(
  config: Config,
  log: Log,
): { deps: ServerDependencies; pool: AppPool } {
  const pool = createAppPool(config.databaseUrl, log);
  return {
    pool,
    deps: {
      db: createDatabase(pool),
      identity: createIdentity(pool),
      attempts: createAttemptStore(pool),
      clock: systemClock,
      mailer: mailerFor(config.mail, log),
      background: createBackground({ concurrency: 2, maxQueued: 50, log }),
      // Named one by one: a handler is not given the database's address or the mail password.
      config: {
        appEnv: config.appEnv,
        publicBaseUrl: config.publicBaseUrl,
        secondStepKey: config.secondStepKey,
        addressHashKey: config.addressHashKey,
      },
      log,
      videoParts: {
        store: createVideoStore(config.video.dir),
        converter: createConverter(config.video),
        queue: createConversionQueue({ log }),
      },
    },
  };
}

/**
 * Waits for the background queue's queued and running work to end, then closes the pool: the
 * server's last steps.
 */
export async function drainThenClose(background: Background, pool: Pool): Promise<void> {
  await background.drain();
  await pool.end();
}

/** Node.js's limit on a whole request, head and body: 30 minutes. */
const requestTimeoutMs = 30 * 60 * 1000;

/**
 * Serves `app` at the configured host and port, with Node.js's limit on a whole request at 30
 * minutes. On the first stop signal the server takes no new connection, finishes the requests in
 * flight, closes whatever connection is still open `stopDeadlineMs` after the signal, and then
 * calls `onClosed`.
 */
export function startServer(
  app: Hono<AppEnv>,
  config: Pick<Config, 'host' | 'port'>,
  log: Log,
  onClosed: () => Promise<void>,
  stopDeadlineMs = 20_000,
): Server {
  // What the app itself failed to answer, such as an error thrown while answering an error:
  // left to the adapter it would be printed whole and its message sent to the caller.
  const answer = async (request: Request, env: unknown): Promise<Response> => {
    try {
      return await app.fetch(request, env);
    } catch (error) {
      log({ event: 'unhandled fetch error', error: errorClass(error) });
      return new Response(null, { status: 500, headers: { 'Cache-Control': 'no-store' } });
    }
  };
  // `serve` makes an HTTP/1 server when it is given no server of another kind.
  const server = serve({ fetch: answer, port: config.port, hostname: config.host }) as Server;
  // Node.js's limit on a whole request, 5 minutes by default, would end a large upload on a slow
  // line; a small body has its own limit in the app. The limit on a request's head stays Node.js's
  // 60 seconds, within this one as Node.js requires.
  server.requestTimeout = requestTimeoutMs;
  // A server that cannot listen, on a port that is taken for one, says why by class and code.
  server.on('error', (error) => {
    const code = errorCode(error);
    try {
      log({
        event: 'server error',
        error: errorClass(error),
        ...(code === undefined ? {} : { code }),
      });
    } finally {
      process.exit(1);
    }
  });
  let stopping = false;
  // Once stopping, a connection is closed as soon as its request is answered: a client that kept
  // it open would otherwise hold the stop until it let go.
  server.on('request', (_request, response) => {
    response.once('finish', () => {
      if (stopping) {
        server.closeIdleConnections();
      }
    });
  });
  const stop = () => {
    // The other stop signal changes nothing: the stop it asks for is under way. The same signal
    // sent again does not come here: its listener has had its one turn, so it ends the process at
    // once, queued work and all. That is the way out of a stop that hangs.
    if (stopping) {
      return;
    }
    stopping = true;
    // A client that stalls in the middle of a request would otherwise hold the stop until
    // Node.js's own request limit. Unreferenced, the timer keeps no finished process alive.
    const deadline = setTimeout(() => server.closeAllConnections(), stopDeadlineMs).unref();
    server.close(() => {
      clearTimeout(deadline);
      onClosed().catch((error: unknown) => {
        try {
          log({ event: 'stop failed', error: errorClass(error) });
        } finally {
          process.exit(1);
        }
      });
    });
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  return server;
}

/**
 * Serves `app` with the dependencies made for it: on a stop, once the server has closed, the
 * conversion queue is stopped — a running conversion's program killed, the waiting ones forgotten —
 * then the background queue's work is waited for and the pool closed. `stopDeadlineMs` goes to
 * `startServer`.
 */
export function serveApp(
  app: Hono<AppEnv>,
  config: Pick<Config, 'host' | 'port'>,
  log: Log,
  made: {
    readonly deps: Pick<ServerDependencies, 'background' | 'videoParts'>;
    readonly pool: Pool;
  },
  stopDeadlineMs?: number,
): Server {
  return startServer(
    app,
    config,
    log,
    async () => {
      // The queue stops first: a cancelled conversion's job may still use the pool as it ends.
      await made.deps.videoParts.queue.stop();
      await drainThenClose(made.deps.background, made.pool);
    },
    stopDeadlineMs,
  );
}

/**
 * The names of the video settings that fail the start check: a directory that does not exist or
 * cannot be written, a program that does not answer its version.
 */
async function failingVideoSettings(video: VideoConfig): Promise<string[]> {
  const [dir, ffmpeg, ffprobe] = await Promise.all([
    createVideoStore(video.dir).checkWritable(),
    answersVersion(video.ffmpegPath, 'ffmpeg'),
    answersVersion(video.ffprobePath, 'ffprobe'),
  ]);
  return [
    ...(dir ? [] : ['VIDEO_DIR']),
    ...(ffmpeg ? [] : ['FFMPEG_PATH']),
    ...(ffprobe ? [] : ['FFPROBE_PATH']),
  ];
}

async function main(env: NodeJS.ProcessEnv): Promise<void> {
  exitOnUncaught(writeLog);
  let config: Config;
  try {
    config = loadConfig(env);
  } catch (error) {
    // loadConfig's message names the variables and never their values.
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Invalid server settings.'}\n`,
    );
    process.exitCode = 1;
    return;
  }
  const failing = await failingVideoSettings(config.video);
  if (failing.length > 0) {
    process.stderr.write(`${invalidSettingsMessage('server', failing)}\n`);
    process.exitCode = 1;
    return;
  }
  const made = createDependencies(config, writeLog);
  // What was being received or converted when the server last stopped belongs to no request now.
  // This assumes one server per VIDEO_DIR: a second would remove the first's uploads in progress.
  try {
    await made.deps.videoParts.store.clearIncoming();
  } catch {
    process.stderr.write(`${invalidSettingsMessage('server', ['VIDEO_DIR'])}\n`);
    process.exitCode = 1;
    return;
  }
  serveApp(buildApp(made.deps).app, config, writeLog, made);
}

if (import.meta.main) {
  await main(process.env);
}
