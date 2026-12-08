// Test-only entry file, started by server.int.test.ts: serves, the way server.ts does, an app
// made with createApp that has two routes the real app lacks. Settings come from the
// environment, as for server.ts.
import { loadConfig } from '../src/config.ts';
import type { Database } from '../src/db/database.ts';
import { createApp } from '../src/http/create-app.ts';
import { defineRoutes } from '../src/http/routes.ts';
import { type Log, writeLog } from '../src/log.ts';
import { exitOnUncaught, startServer } from '../src/server.ts';

class MarkerCarryingError extends Error {}

exitOnUncaught(writeLog);

const config = loadConfig(process.env);

// The routes reach no data.
const db: Database = {
  inOrganisation: () => Promise.reject(new Error('This entry file has no database.')),
  isReachable: () => Promise.resolve(false),
};

// The app's log fails on the line for an unexpected error, with an error whose message is the
// marker in LOG_FAILS_WITH: the one way to make the app's own answer to an error fail.
const appLog: Log = (entry) => {
  if ('error' in entry) {
    throw new MarkerCarryingError(process.env.LOG_FAILS_WITH);
  }
  writeLog(entry);
};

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
  });

const { app } = createApp({ config, db, log: appLog, routeSets: [routes] });

startServer(app, config, writeLog, async () => {});
