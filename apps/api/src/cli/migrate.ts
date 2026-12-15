import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { withPasswordFromFile } from '../config.ts';
import { createOwnerPool } from '../db/owner-pool.ts';

const migrationsFolder = join(import.meta.dirname, '..', 'db', 'migrations');

/** Applies every migration not yet applied, as the owner role, and closes the connection. */
export async function applyMigrations(ownerDatabaseUrl: string): Promise<void> {
  const pool = createOwnerPool(ownerDatabaseUrl);
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder });
  } finally {
    await pool.end();
  }
}

function codeOf(error: unknown): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code !== '' ? code : undefined;
}

/** The error's code, or that of the database error drizzle wrapped in it; never its message. */
export function failureCode(error: unknown): string {
  return codeOf(error) ?? (error instanceof Error ? codeOf(error.cause) : undefined) ?? 'unknown';
}

export async function runMigrationCommand(
  env: Readonly<Record<string, string | undefined>>,
  apply: (ownerDatabaseUrl: string) => Promise<void> = applyMigrations,
): Promise<number> {
  const url = env.MIGRATION_DATABASE_URL;
  if (!url) {
    process.stderr.write('MIGRATION_DATABASE_URL is not set.\n');
    return 1;
  }
  const passwordFile = env.MIGRATION_DATABASE_PASSWORD_FILE;
  const ownerDatabaseUrl =
    passwordFile === undefined ? url : withPasswordFromFile(url, passwordFile);
  if (ownerDatabaseUrl === undefined) {
    process.stderr.write(
      'MIGRATION_DATABASE_PASSWORD_FILE is refused: the file must be readable and hold a password, and MIGRATION_DATABASE_URL must carry none.\n',
    );
    return 1;
  }
  try {
    await apply(ownerDatabaseUrl);
  } catch (error) {
    // A database error's message carries the statement and its values, so only its code is printed.
    process.stderr.write(`Migration failed with database error code ${failureCode(error)}.\n`);
    return 1;
  }
  process.stdout.write('Migrations applied.\n');
  return 0;
}

if (import.meta.main) {
  process.exitCode = await runMigrationCommand(process.env);
}
