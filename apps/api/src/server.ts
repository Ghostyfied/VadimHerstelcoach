import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import { buildApp } from './app.ts';
import { type Config, loadConfig } from './config.ts';
import { createDatabase } from './db/database.ts';
import { createAppPool } from './db/pool.ts';
import type { AppEnv } from './http/routes.ts';
import { errorClass, errorCode, type Log, writeLog } from './log.ts';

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
 * Serves `app` at the configured host and port. On the first stop signal the server takes no new
 * connection, finishes the requests in flight, and then calls `onClosed`.
 */
export function startServer(
  app: Hono<AppEnv>,
  config: Pick<Config, 'host' | 'port'>,
  log: Log,
  onClosed: () => Promise<void>,
): Server {
  // What the app itself failed to answer, such as an error thrown while answering an error:
  // left to the adapter it would be printed whole and its message sent to the caller.
  const answer = async (request: Request, env: unknown): Promise<Response> => {
    try {
      return await app.fetch(request, env);
    } catch (error) {
      log({ event: 'unhandled fetch error', error: errorClass(error) });
      return new Response(null, { status: 500 });
    }
  };
  // `serve` makes an HTTP/1 server when it is given no server of another kind.
  const server = serve({ fetch: answer, port: config.port, hostname: config.host }) as Server;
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
    stopping = true;
    server.close(() => {
      void onClosed();
    });
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  return server;
}

function main(env: NodeJS.ProcessEnv): void {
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
  const pool = createAppPool(config.databaseUrl, writeLog);
  const { app } = buildApp({ config, db: createDatabase(pool), log: writeLog });
  startServer(app, config, writeLog, () => pool.end());
}

if (import.meta.main) {
  main(process.env);
}
