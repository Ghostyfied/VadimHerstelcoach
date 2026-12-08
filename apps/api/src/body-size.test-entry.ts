// Test-only entry file, started by server.int.test.ts: serves, the way server.ts does, an app
// made with createApp whose one route reads its body, logs how many bytes it received, and
// answers with that number. Settings come from the environment, as for server.ts.
import { loadConfig } from './config.ts';
import type { Database } from './db/database.ts';
import { createApp } from './http/create-app.ts';
import { defineRoutes } from './http/routes.ts';
import { writeLog } from './log.ts';
import { exitOnUncaught, startServer } from './server.ts';

exitOnUncaught(writeLog);

const config = loadConfig(process.env);

// The route reaches no data.
const db: Database = {
  inOrganisation: () => Promise.reject(new Error('This entry file has no database.')),
  isReachable: () => Promise.resolve(false),
};

const receiver = defineRoutes().public('POST', '/received', async (c) => {
  const received = (await c.req.arrayBuffer()).byteLength;
  writeLog({ event: 'body received', bytes: received });
  return c.json({ received });
});

const { app } = createApp({ config, db, log: writeLog, routeSets: [receiver] });

startServer(app, config, async () => {});
