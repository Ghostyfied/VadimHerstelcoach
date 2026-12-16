import { Hono } from 'hono';
import { z } from 'zod';
import type { Clock } from '../src/clock.ts';
import { createIdentity } from '../src/db/identity.ts';
import { createAppPool } from '../src/db/pool.ts';
import type { AppEnv } from '../src/http/routes.ts';
import { sessionResolution } from '../src/http/session.ts';
import {
  APPLICATION_ROLE,
  BACKUP_SOURCE_DATABASE,
  BACKUP_TARGET_DATABASE,
  E2E_DATABASE,
  localDatabaseUrl,
  WORKER_DATABASES,
} from './local-settings.ts';

const testDatabases: readonly string[] = [
  ...WORKER_DATABASES,
  E2E_DATABASE,
  BACKUP_SOURCE_DATABASE,
  BACKUP_TARGET_DATABASE,
];

const answerSchema = z.object({ letIn: z.boolean() });

/**
 * Whether the server's session check, `sessionResolution`, lets `token` in on `database` at the
 * clock's time: over a connection of its own as the application role, made from the local
 * settings for that database. Only a local test database is taken; any other name is refused
 * before anything connects. A failure of the check is thrown, never answered as either.
 */
export async function sessionLetsIn(
  database: string,
  token: string,
  clock: Clock,
): Promise<boolean> {
  if (!testDatabases.includes(database)) {
    throw new Error(`The session check runs only on a local test database, not "${database}".`);
  }
  const pool = createAppPool(
    localDatabaseUrl(APPLICATION_ROLE, database, process.env),
    () => {},
    () => {},
  );
  try {
    const app = new Hono<AppEnv>()
      .use(sessionResolution(createIdentity(pool), clock))
      .get('/', (c) => c.json({ letIn: c.get('session') !== null }));
    app.onError((error) => {
      throw error;
    });
    const response = await app.request('/', { headers: { Cookie: `__Host-session=${token}` } });
    return answerSchema.parse(await response.json()).letIn;
  } finally {
    await pool.end();
  }
}
