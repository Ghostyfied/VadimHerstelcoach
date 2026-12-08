import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import { buildApp } from './app.ts';
import { type Config, loadConfig } from './config.ts';
import { createDatabase } from './db/database.ts';
import { createAppPool } from './db/pool.ts';
import type { AppEnv } from './http/routes.ts';
import { type Log, writeLog } from './log.ts';

function className(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

/**
 * Logs an error nothing caught, or a rejection nothing handled, by its class only, and ends the
 * process with a failure status. Without this Node.js prints the whole error, and a database
 * error's message carries the statement and its values.
 */
export function exitOnUncaught(log: Log): void {
  const exitAfter = (event: string) => (error: unknown) => {
    try {
      log({ event, error: className(error) });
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
  onClosed: () => Promise<void>,
): Server {
  // `serve` makes an HTTP/1 server when it is given no server of another kind.
  const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }) as Server;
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
  startServer(app, config, () => pool.end());
}

if (import.meta.main) {
  main(process.env);
}
