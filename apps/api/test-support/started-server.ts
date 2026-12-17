import type { Server } from 'node:http';
import type { Hono } from 'hono';
import type { AppEnv } from '../src/http/routes.ts';
import type { Log } from '../src/log.ts';
import { startServer } from '../src/server.ts';
import { LOCAL_HOST } from './local-settings.ts';

/** A server `startTestServer` started: the server, its port, and how the test stops it. */
export type StartedTestServer = {
  readonly server: Server;
  readonly port: number;
  readonly stop: () => Promise<void>;
};

const stopSignals = ['SIGTERM', 'SIGINT'] as const;

/**
 * Serves `app` through `startServer`, as `server.ts` serves it, on a free port of the local host, with
 * `onClosed` called once a stop has closed it. `startServer` listens for the two stop signals;
 * `stop` takes those listeners off again, so that no signal of this process reaches the server,
 * ends every connection and closes the server.
 */
export async function startTestServer(
  app: Hono<AppEnv>,
  log: Log,
  onClosed: () => Promise<void> = async () => {},
): Promise<StartedTestServer> {
  const before = stopSignals.map((signal) => process.listeners(signal));
  const server = startServer(app, { host: LOCAL_HOST, port: 0 }, log, onClosed);
  const added = stopSignals.map((signal, index) =>
    process.listeners(signal).filter((listener) => !before[index]?.includes(listener)),
  );
  const stop = async () => {
    stopSignals.forEach((signal, index) => {
      for (const listener of added[index] ?? []) {
        process.removeListener(signal, listener);
      }
    });
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { server, port, stop };
}
