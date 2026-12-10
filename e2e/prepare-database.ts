import { failureCode, runMigrationCommand } from '@herstelcoach/api/src/cli/migrate.ts';
import { emptyTables } from '@herstelcoach/api/test-support/databases.ts';
import {
  E2E_DATABASE,
  localDatabaseUrl,
  OWNER_ROLE,
} from '@herstelcoach/api/test-support/local-settings.ts';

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

process.exitCode = await prepareDatabase();
