import { spawnSync } from 'node:child_process';
import { buildApp } from '@herstelcoach/api/src/app.ts';
import { failureCode, runMigrationCommand } from '@herstelcoach/api/src/cli/migrate.ts';
import { loadConfig } from '@herstelcoach/api/src/config.ts';
import { createDatabase } from '@herstelcoach/api/src/db/database.ts';
import { createAppPool } from '@herstelcoach/api/src/db/pool.ts';
import { writeLog } from '@herstelcoach/api/src/log.ts';
import { exitOnUncaught, startServer } from '@herstelcoach/api/src/server.ts';
import { emptyTables } from '@herstelcoach/api/test-support/databases.ts';
import {
  E2E_DATABASE,
  localDatabaseUrl,
  OWNER_ROLE,
} from '@herstelcoach/api/test-support/local-settings.ts';

const PREPARE = 'prepare';

/** Brings the browser-test database up to the latest migration and empties it, as the owner role. */
async function prepareDatabase(): Promise<number> {
  const migrated = await runMigrationCommand({
    MIGRATION_DATABASE_URL: localDatabaseUrl(OWNER_ROLE, E2E_DATABASE, process.env),
  });
  if (migrated !== 0) {
    return migrated;
  }
  try {
    await emptyTables(E2E_DATABASE);
  } catch (error) {
    // As the migration command does: a database error's message carries the statement.
    process.stderr.write(`Emptying the tables failed with error code ${failureCode(error)}.\n`);
    return 1;
  }
  return 0;
}

/** Serves the app as `server.ts` does, with the settings the environment holds. */
function serve(): void {
  exitOnUncaught(writeLog);
  const config = loadConfig(process.env);
  const pool = createAppPool(config.databaseUrl, writeLog);
  const { app } = buildApp({ config, db: createDatabase(pool), log: writeLog });
  startServer(app, config, writeLog, () => pool.end());
}

if (process.argv[2] === PREPARE) {
  process.exitCode = await prepareDatabase();
} else {
  // The owner role's connections live and end in a process of their own, before the server starts.
  const prepared = spawnSync(process.execPath, [import.meta.filename, PREPARE], {
    stdio: 'inherit',
  });
  if (prepared.status !== 0) {
    process.stderr.write('The browser-test database could not be prepared.\n');
    process.exit(1);
  }
  serve();
}
