import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createOwnerPool } from '../src/db/owner-pool.ts';
import { migrateWorkerDatabases } from './integration-setup.ts';
import { localDatabaseUrl, OWNER_ROLE, WORKER_DATABASES } from './local-settings.ts';

function journalLength(): number {
  const journalPath = join(
    import.meta.dirname,
    '..',
    'src',
    'db',
    'migrations',
    'meta',
    '_journal.json',
  );
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: unknown[] };
  return journal.entries.length;
}

async function appliedMigrations(database: string): Promise<number> {
  const pool = createOwnerPool(localDatabaseUrl(OWNER_ROLE, database, process.env));
  try {
    const { rows } = await pool.query<{ applied: number }>(
      'select count(*)::int as applied from drizzle.__drizzle_migrations',
    );
    return rows[0]?.applied ?? 0;
  } finally {
    await pool.end();
  }
}

describe('the migrations before a test run', () => {
  it('reach every one of the four worker databases', async () => {
    await migrateWorkerDatabases(process.env);

    expect(WORKER_DATABASES).toHaveLength(4);
    for (const database of WORKER_DATABASES) {
      expect(await appliedMigrations(database), database).toBe(journalLength());
    }
  });
});
