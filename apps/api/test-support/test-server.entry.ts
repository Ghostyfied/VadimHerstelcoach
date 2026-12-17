// Test-only entry file, started by server.int.test.ts: serves, the way server.ts does, an app
// made with createApp from the dependencies server.ts makes, with routes the real app lacks, and
// stops the way server.ts does. Settings come from the environment, as for server.ts.
import type { Server } from 'node:http';
import { dirname, join } from 'node:path';
import { loadConfig } from '../src/config.ts';
import { createApp } from '../src/http/create-app.ts';
import { defineRoutes } from '../src/http/routes.ts';
import type { Converter } from '../src/library/video-converter.ts';
import { type Log, writeLog } from '../src/log.ts';
import { createDependencies, exitOnUncaught, serveApp } from '../src/server.ts';

class MarkerCarryingError extends Error {}

exitOnUncaught(writeLog);

// These routes are for tests alone: this file serves nothing where real people's data is.
if (process.env.APP_ENV === 'production') {
  process.stderr.write('The test server does not start in production.\n');
  process.exit(1);
}

// How long a stop waits for open connections, in milliseconds: set short by the tests that stop
// a server while a client holds a request open, and the server's own default otherwise. A value
// a timer would take as "at once" is refused, so a mistyped one cannot pass for a short deadline.
const stopDeadline = process.env.STOP_DEADLINE_MS;
const stopDeadlineMs = stopDeadline === undefined ? undefined : Number(stopDeadline);
if (
  stopDeadline === '' ||
  (stopDeadlineMs !== undefined &&
    !(Number.isInteger(stopDeadlineMs) && stopDeadlineMs >= 1 && stopDeadlineMs <= 2_147_483_647))
) {
  process.stderr.write(
    'STOP_DEADLINE_MS must be a whole number of milliseconds from 1 to 2147483647.\n',
  );
  process.exit(1);
}

const config = loadConfig(process.env);
const made = createDependencies(config, writeLog);
const { pool } = made;

/** Ends as cancelled when `signal` aborts, and never otherwise. */
function heldUntilAborted(signal: AbortSignal | undefined) {
  return new Promise<{ kind: 'failed'; reason: 'cancelled' }>((resolve) => {
    signal?.addEventListener('abort', () => resolve({ kind: 'failed', reason: 'cancelled' }), {
      once: true,
    });
  });
}

// With CONVERTER=held, a stand-in converter whose every run is held open until it is cancelled;
// otherwise the real converter server.ts makes.
const heldConverter: Converter = {
  probe: (_path, { signal } = {}) => heldUntilAborted(signal),
  convert: (_input, _output, { signal }) => heldUntilAborted(signal),
};
const deps =
  process.env.CONVERTER === 'held'
    ? { ...made.deps, videoParts: { ...made.deps.videoParts, converter: heldConverter } }
    : made.deps;
const { videoParts, ...routeDeps } = deps;

// The app's log fails on the line for an unexpected error, with an error whose message is the
// marker in LOG_FAILS_WITH: the one way to make the app's own answer to an error fail.
const appLog: Log = (entry) => {
  if ('error' in entry) {
    throw new MarkerCarryingError(process.env.LOG_FAILS_WITH);
  }
  writeLog(entry);
};

let server: Server | undefined;

/** Resolves once the server has closed, which it does only after a stop signal. */
function serverClosed(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (server === undefined) {
      reject(new Error('The server has not started.'));
      return;
    }
    server.once('close', () => resolve());
  });
}

/**
 * A conversion job: logs that it started, converts the file at CONVERT_INPUT into its folder with
 * the server's converter and the queue's signal, then queries the pool — which fails if the pool
 * was closed before the job ended — and logs how the conversion ended and the answer.
 */
async function testConversion(signal: AbortSignal): Promise<void> {
  writeLog({ event: 'test conversion started' });
  const input = process.env.CONVERT_INPUT ?? '';
  const outcome = await videoParts.converter.convert(input, join(dirname(input), 'output.mp4'), {
    hdr: false,
    signal,
  });
  const { rowCount } = await pool.query('select 1');
  writeLog({
    event: 'test conversion ended',
    outcome: outcome.kind === 'failed' ? outcome.reason : outcome.kind,
    answered: rowCount ?? 0,
  });
}

/**
 * A job that logs that it started, waits until the server has closed, and then queries the
 * pool — which fails if the pool was closed before the job ended — and either logs the answer or
 * fails with the marker in JOB_FAILS_WITH.
 */
function testJob(fails: boolean) {
  return async () => {
    writeLog({ event: 'test job started' });
    await serverClosed();
    const { rowCount } = await pool.query('select 1');
    if (fails) {
      throw new MarkerCarryingError(process.env.JOB_FAILS_WITH);
    }
    writeLog({ event: 'test job finished', answered: rowCount ?? 0 });
  };
}

const routes = defineRoutes()
  // Reads its body, logs how many bytes it received, and answers with that number.
  .public('POST', '/received', async (c) => {
    const received = (await c.req.arrayBuffer()).byteLength;
    writeLog({ event: 'body received', bytes: received });
    return c.json({ received });
  })
  // Throws, so that the app logs an unexpected error, which `appLog` makes fail.
  .public('GET', '/log-fails', () => {
    throw new Error('this route always fails');
  })
  // Queue a job and answer at once, as a route that sends an email after its answer does.
  .public('POST', '/queue-work', (c, { background }) => {
    background.run('password-reset', testJob(false));
    return c.body(null, 202);
  })
  .public('POST', '/queue-failing-work', (c, { background }) => {
    background.run('password-reset', testJob(true));
    return c.body(null, 202);
  })
  // Queue one conversion on the server's conversion queue, as an upload does, and answer at once.
  .public('POST', '/convert', (c) => {
    const place = videoParts.queue.reserve();
    if (place === undefined || !place.start(testConversion)) {
      return c.body(null, 409);
    }
    return c.body(null, 202);
  });

const { app } = createApp({ ...routeDeps, log: appLog, routeSets: [routes] });

server = serveApp(app, config, writeLog, { deps, pool }, stopDeadlineMs);

// Whether the pool was closed by the time the process ends.
process.on('exit', () => {
  writeLog({ event: 'process exit', poolEnded: pool.ended ? 'yes' : 'no' });
});
