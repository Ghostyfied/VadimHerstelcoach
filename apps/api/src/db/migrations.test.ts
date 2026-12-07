import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PgDialect, pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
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

// The first two migrations; later ones are added after them and never change these.
function migrations(): { generated: string; grants: string } {
  const [first, second] = journalEntries();
  expect([first?.idx, second?.idx]).toEqual([0, 1]);
  return { generated: migrationText(first?.tag ?? ''), grants: migrationText(second?.tag ?? '') };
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
    const { generated, grants } = migrations();

    for (const text of [generated, grants]) {
      expect(text).not.toMatch(/FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
    }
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
