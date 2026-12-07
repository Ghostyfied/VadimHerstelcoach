import { applyMigrations, failureCode } from '../src/cli/migrate.ts';
import {
  type Environment,
  localDatabaseUrl,
  OWNER_ROLE,
  WORKER_DATABASES,
} from './local-settings.ts';

/** Brings every worker database up to the latest migration. */
export async function migrateWorkerDatabases(env: Environment): Promise<void> {
  try {
    await Promise.all(
      WORKER_DATABASES.map((database) =>
        applyMigrations(localDatabaseUrl(OWNER_ROLE, database, env)),
      ),
    );
  } catch (error) {
    throw new Error(
      `The test databases could not be migrated (error code ${failureCode(error)}): ` +
        'run `pnpm db:test:setup`.',
    );
  }
}

export async function setup(): Promise<void> {
  await migrateWorkerDatabases(process.env);
}
