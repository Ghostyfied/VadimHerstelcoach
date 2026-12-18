import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type DrizzleSnapshotJSON, generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { PgDialect, pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import * as schema from './schema.ts';
import { applicationRole, isolationPolicy } from './schema.ts';

const migrationsFolder = join(import.meta.dirname, 'migrations');
const isolationCondition = "nullif(current_setting('app.organisation_id', true), '')::uuid";

type JournalEntry = { idx: number; tag: string };

function journalEntries(): JournalEntry[] {
  const journalPath = join(migrationsFolder, 'meta', '_journal.json');
  expect(existsSync(journalPath), 'the migrations journal exists').toBe(true);
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: JournalEntry[] };
  return journal.entries;
}

function migrationText(tag: string): string {
  return readFileSync(join(migrationsFolder, `${tag}.sql`), 'utf8');
}

// drizzle-kit separates statements with a breakpoint comment; a hand-written file may use `--` comments.
function statementsOf(text: string): string[] {
  return text
    .split('--> statement-breakpoint')
    .map((part) =>
      part
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((statement) => statement !== '');
}

// A pair of migrations by its place in the journal: the generated one, then the hand-written
// grants. Later migrations are added after them and never change these.
function pairAt(index: number): { generated: string; grants: string } {
  const entries = journalEntries();
  const [first, second] = [entries[index], entries[index + 1]];
  expect([first?.idx, second?.idx]).toEqual([index, index + 1]);
  return { generated: migrationText(first?.tag ?? ''), grants: migrationText(second?.tag ?? '') };
}

// The skeleton's two migrations.
function migrations(): { generated: string; grants: string } {
  return pairAt(0);
}

// The sign-in phase's tables and their grants.
function signInMigrations(): { generated: string; grants: string } {
  return pairAt(2);
}

describe('the migration files', () => {
  it('are the ones the journal lists, one file for each entry', () => {
    const tags = journalEntries().map((entry) => `${entry.tag}.sql`);
    const files = readdirSync(migrationsFolder).filter((name) => name.endsWith('.sql'));

    expect(files.sort()).toEqual(tags.sort());
  });

  it('create organisations with row-level security enabled', () => {
    const statements = statementsOf(migrations().generated);

    expect(statements.filter((statement) => statement.startsWith('CREATE TABLE'))).toEqual([
      expect.stringMatching(/^CREATE TABLE "organisations" \(/),
    ]);
    expect(statements).toContain('ALTER TABLE "organisations" ENABLE ROW LEVEL SECURITY;');
  });

  it('hold nothing in the generated migration but the table, its row-level security and its policy', () => {
    const statements = statementsOf(migrations().generated);

    expect(statements.map((statement) => statement.split(' ').slice(0, 2).join(' '))).toEqual([
      'CREATE TABLE',
      'ALTER TABLE',
      'CREATE POLICY',
    ]);
  });

  it('create one policy, for the application role, with the same reading and writing condition on id', () => {
    const policies = statementsOf(migrations().generated).filter((statement) =>
      statement.startsWith('CREATE POLICY'),
    );

    expect(policies).toHaveLength(1);
    const match = policies[0]?.match(
      /^CREATE POLICY "[a-z_]+" ON "organisations" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING \((.+)\) WITH CHECK \((.+)\);$/,
    );
    expect(match, policies[0]).not.toBeNull();
    const [, using, withCheck] = match ?? [];
    expect(using).toMatch(
      new RegExp(`^"organisations"\\."id" = ${escapeRegExp(isolationCondition)}$`),
    );
    expect(withCheck).toBe(using);
  });

  it('grant SELECT on organisations to the application role and nothing else', () => {
    expect(statementsOf(migrations().grants)).toEqual([
      'GRANT SELECT ON "organisations" TO "herstelcoach_app";',
    ]);
  });

  it('grant nothing and create no role in the generated migration', () => {
    const generated = migrations().generated;

    expect(generated).not.toMatch(/\bGRANT\b/i);
    expect(generated).not.toMatch(/\bCREATE ROLE\b/i);
  });

  it('never force row-level security', () => {
    const entries = journalEntries();
    expect(entries.length).toBeGreaterThanOrEqual(4);

    for (const { tag } of entries) {
      expect(migrationText(tag), tag).not.toMatch(/FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
    }
  });
});

const signInTables = [
  'accounts',
  'invitations',
  'password_resets',
  'second_step_links',
  'sessions',
  'recovery_codes',
  'sign_in_attempts',
];
const organisationTables = signInTables.filter((table) => table !== 'sign_in_attempts');

describe('the sign-in migrations', () => {
  it('create the seven sign-in tables', () => {
    const created = statementsOf(signInMigrations().generated)
      .map((statement) => statement.match(/^CREATE TABLE "([a-z_]+)" \(/)?.[1])
      .filter((table) => table !== undefined);

    expect(created.sort()).toEqual([...signInTables].sort());
  });

  it('enable row-level security on each table but sign_in_attempts, and never on that one', () => {
    const enabled = statementsOf(signInMigrations().generated)
      .map(
        (statement) => statement.match(/^ALTER TABLE "([a-z_]+)" ENABLE ROW LEVEL SECURITY;$/)?.[1],
      )
      .filter((table) => table !== undefined);

    expect(enabled.sort()).toEqual([...organisationTables].sort());
  });

  it('create one policy per organisation table, for the application role, with the same reading and writing condition on organisation_id', () => {
    const policies = statementsOf(signInMigrations().generated).filter((statement) =>
      statement.startsWith('CREATE POLICY'),
    );

    expect(policies).toHaveLength(organisationTables.length);
    for (const table of organisationTables) {
      const policy = policies.find((statement) => statement.includes(` ON "${table}" `));
      const match = policy?.match(
        /^CREATE POLICY "[a-z_]+" ON "[a-z_]+" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING \((.+)\) WITH CHECK \((.+)\);$/,
      );
      expect(match, `${table}: ${policy}`).not.toBeNull();
      const [, using, withCheck] = match ?? [];
      expect(using).toBe(`"${table}"."organisation_id" = ${isolationCondition}`);
      expect(withCheck).toBe(using);
    }
  });

  it('grant nothing and create no role in the generated migration', () => {
    const generated = signInMigrations().generated;

    expect(generated).not.toMatch(/\bGRANT\b/i);
    expect(generated).not.toMatch(/\bCREATE ROLE\b/i);
  });

  it('grant the application role exactly its rights on the sign-in tables, every UPDATE per column', () => {
    expect(statementsOf(signInMigrations().grants)).toEqual([
      'GRANT SELECT, INSERT ON "accounts" TO "herstelcoach_app";',
      'GRANT UPDATE ("email", "name", "role_label", "language", "state", "password_hash", "second_step_secret", "second_step_key_id", "second_step_confirmed_at", "second_step_last_counter") ON "accounts" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "invitations" TO "herstelcoach_app";',
      'GRANT UPDATE ("used_at", "ended_at") ON "invitations" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "password_resets" TO "herstelcoach_app";',
      'GRANT UPDATE ("used_at", "ended_at") ON "password_resets" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "second_step_links" TO "herstelcoach_app";',
      'GRANT UPDATE ("used_at", "ended_at") ON "second_step_links" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "sessions" TO "herstelcoach_app";',
      'GRANT UPDATE ("ended_at", "second_step_at", "failed_checks") ON "sessions" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT, DELETE ON "recovery_codes" TO "herstelcoach_app";',
      'GRANT UPDATE ("used_at") ON "recovery_codes" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT, DELETE ON "sign_in_attempts" TO "herstelcoach_app";',
    ]);
  });
});

describe('the migration of the sign-in attempt indexes', () => {
  it('creates the index for the count and the one for the removal of old rows, and nothing else', () => {
    const tag = journalEntries()[5]?.tag ?? '';

    expect(statementsOf(migrationText(tag))).toEqual([
      'CREATE INDEX "sign_in_attempts_address_hash_failed_at_idx" ON "sign_in_attempts" USING btree ("address_hash","failed_at");',
      'CREATE INDEX "sign_in_attempts_failed_at_idx" ON "sign_in_attempts" USING btree ("failed_at");',
    ]);
  });
});

const libraryTables = ['exercises', 'exercise_favourites'];

describe('the library migrations', () => {
  it('create the two library tables, each with row-level security and one policy, for the application role, with the same reading and writing condition on organisation_id', () => {
    const { generated } = pairAt(8);
    const statements = statementsOf(generated);
    const created = statements
      .map((statement) => statement.match(/^CREATE TABLE "([a-z_]+)" \(/)?.[1])
      .filter((table) => table !== undefined);
    const policies = statements.filter((statement) => statement.startsWith('CREATE POLICY'));

    expect(created.sort()).toEqual([...libraryTables].sort());
    expect(policies).toHaveLength(libraryTables.length);
    for (const table of libraryTables) {
      expect(statements).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      const policy = policies.find((statement) => statement.includes(` ON "${table}" `));
      const match = policy?.match(
        /^CREATE POLICY "[a-z_]+" ON "[a-z_]+" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING \((.+)\) WITH CHECK \((.+)\);$/,
      );
      expect(match, `${table}: ${policy}`).not.toBeNull();
      const [, using, withCheck] = match ?? [];
      expect(using).toBe(`"${table}"."organisation_id" = ${isolationCondition}`);
      expect(withCheck).toBe(using);
    }
    expect(generated).not.toMatch(/\bGRANT\b|\bCREATE ROLE\b/i);
  });

  it('grant the application role exactly its rights on the library tables, no DELETE on exercises and every UPDATE per column', () => {
    expect(statementsOf(pairAt(8).grants)).toEqual([
      'GRANT SELECT, INSERT ON "exercises" TO "herstelcoach_app";',
      'GRANT UPDATE ("name", "measure", "instructions", "archived_at", "video_site", "video_ref", "video_key", "video_id", "video_state", "video_uploaded_at") ON "exercises" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT, DELETE ON "exercise_favourites" TO "herstelcoach_app";',
    ]);
  });
});

const trainingTables = [
  'schema_versions',
  'trainings',
  'training_lines',
  'training_sets',
  'client_updates_seen',
];

describe('the training migrations', () => {
  it('create the five training tables, each with row-level security and one policy, for the application role, with the same reading and writing condition on organisation_id', () => {
    const { generated } = pairAt(10);
    const statements = statementsOf(generated);
    const created = statements
      .map((statement) => statement.match(/^CREATE TABLE "([a-z_]+)" \(/)?.[1])
      .filter((table) => table !== undefined);
    const policies = statements.filter((statement) => statement.startsWith('CREATE POLICY'));

    expect(created.sort()).toEqual([...trainingTables].sort());
    expect(policies).toHaveLength(trainingTables.length);
    for (const table of trainingTables) {
      expect(statements).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      const policy = policies.find((statement) => statement.includes(` ON "${table}" `));
      const match = policy?.match(
        /^CREATE POLICY "[a-z_]+" ON "[a-z_]+" AS PERMISSIVE FOR ALL TO "herstelcoach_app" USING \((.+)\) WITH CHECK \((.+)\);$/,
      );
      expect(match, `${table}: ${policy}`).not.toBeNull();
      const [, using, withCheck] = match ?? [];
      expect(using).toBe(`"${table}"."organisation_id" = ${isolationCondition}`);
      expect(withCheck).toBe(using);
    }
    expect(generated).not.toMatch(/\bGRANT\b|\bCREATE ROLE\b/i);
  });

  it('grant the application role exactly its rights on the training tables, no DELETE on any and every UPDATE per column', () => {
    const grants = statementsOf(pairAt(10).grants);

    expect(grants).toEqual([
      'GRANT SELECT, INSERT ON "schema_versions" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "trainings" TO "herstelcoach_app";',
      'GRANT UPDATE ("note", "edited_at") ON "trainings" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "training_lines" TO "herstelcoach_app";',
      'GRANT UPDATE ("effort", "pain") ON "training_lines" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "training_sets" TO "herstelcoach_app";',
      'GRANT UPDATE ("amount", "weight_kg", "done", "as_prescribed") ON "training_sets" TO "herstelcoach_app";',
      'GRANT SELECT, INSERT ON "client_updates_seen" TO "herstelcoach_app";',
      'GRANT UPDATE ("seen_at") ON "client_updates_seen" TO "herstelcoach_app";',
    ]);
    expect(grants.join('\n')).not.toMatch(/\bDELETE\b/);
  });
});

describe('drizzle-kit generate, run after the last migration', () => {
  function snapshotOf(tag: string): DrizzleSnapshotJSON {
    const number = tag.split('_')[0] ?? '';
    const path = join(migrationsFolder, 'meta', `${number}_snapshot.json`);
    return JSON.parse(readFileSync(path, 'utf8')) as DrizzleSnapshotJSON;
  }

  function schemaNow(after: DrizzleSnapshotJSON): DrizzleSnapshotJSON {
    return generateDrizzleJson(schema as Record<string, unknown>, after.id);
  }

  it('finds nothing in the schema that the migrations do not already make', async () => {
    const last = journalEntries().at(-1);
    const snapshot = snapshotOf(last?.tag ?? '');

    await expect(generateMigration(snapshot, schemaNow(snapshot))).resolves.toEqual([]);
  });

  it('finds the sign-in tables missing when compared with the snapshot from before them', async () => {
    const before = snapshotOf(journalEntries()[1]?.tag ?? '');

    const statements = await generateMigration(before, schemaNow(before));

    expect(statements).toContainEqual(expect.stringMatching(/^CREATE TABLE "accounts" \(/));
  });
});

describe('isolationPolicy', () => {
  const dialect = new PgDialect();
  const things = pgTable('things', { organisationId: uuid('organisation_id').notNull() });

  it('compares the given column with the organisation setting, for reading and for writing', () => {
    const policy = isolationPolicy('things_isolation', things.organisationId);

    expect(policy.name).toBe('things_isolation');
    expect(policy.as).toBe('permissive');
    expect(policy.for).toBe('all');
    expect(policy.to).toBe(applicationRole);
    expect(applicationRole.name).toBe('herstelcoach_app');
    for (const condition of [policy.using, policy.withCheck]) {
      expect(condition && dialect.sqlToQuery(condition)).toEqual({
        sql: `"things"."organisation_id" = ${isolationCondition}`,
        params: [],
      });
    }
  });
});

describe('schema.ts', () => {
  it('imports nothing from the project, only drizzle-orm', () => {
    const text = readFileSync(join(import.meta.dirname, 'schema.ts'), 'utf8');
    const specifiers = [...text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);

    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) {
      expect(specifier).toMatch(/^drizzle-orm(\/|$)/);
    }
    expect(text).not.toMatch(/\bimport\s*\(|\brequire\s*\(|^\s*import\s+['"]/m);
  });
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
