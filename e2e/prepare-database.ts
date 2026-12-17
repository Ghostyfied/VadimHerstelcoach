import { mkdir, rm } from 'node:fs/promises';
import { failureCode, runMigrationCommand } from '@herstelcoach/api/src/cli/migrate.ts';
import { emptyTables } from '@herstelcoach/api/test-support/databases.ts';
import {
  E2E_DATABASE,
  E2E_OUTBOX,
  E2E_VIDEO_DIR,
  localDatabaseUrl,
  OWNER_ROLE,
} from '@herstelcoach/api/test-support/local-settings.ts';
import { emptyOutbox } from '@herstelcoach/api/test-support/outbox.ts';

/**
 * Brings the browser-test database up to the latest migration and empties it, as the owner role,
 * and removes the emails earlier runs left in the server's outbox: their links are of accounts
 * the emptied database no longer holds. A missing outbox is no failure; the server makes it. The
 * server's video directory is made anew, empty, since the server checks at its start that it
 * exists.
 */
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
  try {
    await emptyOutbox(E2E_OUTBOX);
  } catch (error) {
    process.stderr.write(`Emptying the outbox failed with error code ${failureCode(error)}.\n`);
    return 1;
  }
  try {
    await rm(E2E_VIDEO_DIR, { recursive: true, force: true });
    await mkdir(E2E_VIDEO_DIR, { mode: 0o700 });
  } catch (error) {
    process.stderr.write(
      `Making the video directory failed with error code ${failureCode(error)}.\n`,
    );
    return 1;
  }
  return 0;
}

process.exitCode = await prepareDatabase();
