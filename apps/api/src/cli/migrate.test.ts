import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { failureCode, runMigrationCommand } from './migrate.ts';

const ownerUrl = 'postgres://herstelcoach_owner:marker-password@127.0.0.1:5432/herstelcoach_dev';

const folder = mkdtempSync(join(tmpdir(), 'migrate-test-'));

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** The path of a new file in the test's folder that holds `text`. */
function fileHolding(name: string, text: string): string {
  const path = join(folder, name);
  writeFileSync(path, text);
  return path;
}

// node-postgres rejects a failed statement with its DatabaseError, whose `code` is PostgreSQL's
// SQLSTATE (https://www.postgresql.org/docs/16/errcodes-appendix.html).
function databaseError(code: string): DatabaseError {
  const error = new DatabaseError('permission denied for table marker_table', 0, 'error');
  error.code = code;
  return error;
}

// A refused connection is Node.js's own system error, with its code on the error
// (https://nodejs.org/api/errors.html#common-system-errors).
function connectionError(): Error {
  return Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
}

function captureStandardError(): string[] {
  const written: string[] = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  return written;
}

function captureStandardOutput(): string[] {
  const written: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  return written;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('failureCode', () => {
  it("reads the database's code from the error drizzle wraps around it", () => {
    const error = new DrizzleQueryError(
      'insert into marker_table values ($1)',
      ['marker-value'],
      databaseError('42501'),
    );

    expect(failureCode(error)).toBe('42501');
  });

  it('reads the code of a connection error', () => {
    expect(failureCode(connectionError())).toBe('ECONNREFUSED');
  });

  it('answers "unknown" for an error without a code', () => {
    expect(failureCode(new Error('no code here'))).toBe('unknown');
    expect(failureCode('not an error')).toBe('unknown');
  });
});

describe('runMigrationCommand', () => {
  it('applies the migrations to the address in MIGRATION_DATABASE_URL', async () => {
    captureStandardOutput();
    const apply = vi.fn(async (_url: string) => {});

    const status = await runMigrationCommand({ MIGRATION_DATABASE_URL: ownerUrl }, apply);

    expect(status).toBe(0);
    expect(apply).toHaveBeenCalledExactlyOnceWith(ownerUrl);
  });

  it('fails, naming the variable, when MIGRATION_DATABASE_URL is not set', async () => {
    const errors = captureStandardError();
    const apply = vi.fn(async (_url: string) => {});

    const status = await runMigrationCommand({ DATABASE_URL: ownerUrl }, apply);

    expect(status).toBe(1);
    expect(apply).not.toHaveBeenCalled();
    expect(errors.join('')).toContain('MIGRATION_DATABASE_URL');
    expect(errors.join('')).not.toContain('marker-password');
  });

  it("fails with the database's error code, and nothing of the statement or the address", async () => {
    const errors = captureStandardError();
    const output = captureStandardOutput();
    const failure = new DrizzleQueryError(
      'insert into marker_table values ($1)',
      ['marker-value'],
      databaseError('42P07'),
    );

    const status = await runMigrationCommand({ MIGRATION_DATABASE_URL: ownerUrl }, async () => {
      throw failure;
    });

    expect(status).toBe(1);
    const printed = [...errors, ...output].join('');
    expect(printed).toContain('42P07');
    for (const marker of ['marker_table', 'marker-value', 'marker-password', 'permission denied']) {
      expect(printed).not.toContain(marker);
    }
  });
});

describe('runMigrationCommand, on MIGRATION_DATABASE_PASSWORD_FILE', () => {
  const bareOwnerUrl = 'postgres://herstelcoach_owner@db:5432/herstelcoach';
  const passwordMarker = 'MARKER-FILE-PASSWORD-90be';

  it('applies the migrations to the address with the password from the file', async () => {
    captureStandardOutput();
    const apply = vi.fn(async (_url: string) => {});
    const file = fileHolding('owner-password', `${passwordMarker}\n`);

    const status = await runMigrationCommand(
      { MIGRATION_DATABASE_URL: bareOwnerUrl, MIGRATION_DATABASE_PASSWORD_FILE: file },
      apply,
    );

    expect(status).toBe(0);
    expect(apply).toHaveBeenCalledExactlyOnceWith(
      `postgres://herstelcoach_owner:${passwordMarker}@db:5432/herstelcoach`,
    );
  });

  it.each([
    ['an empty file', bareOwnerUrl, () => fileHolding('owner-password-empty', '\n')],
    ['a file that cannot be read', bareOwnerUrl, () => join(folder, 'no-such-password-file')],
    [
      'an address that already carries a password',
      ownerUrl,
      () => fileHolding('owner-password-twice', passwordMarker),
    ],
  ])('refuses %s in one line naming the setting, and applies nothing', async (_what, url, file) => {
    const errors = captureStandardError();
    const output = captureStandardOutput();
    const apply = vi.fn(async (_url: string) => {});

    const status = await runMigrationCommand(
      { MIGRATION_DATABASE_URL: url, MIGRATION_DATABASE_PASSWORD_FILE: file() },
      apply,
    );

    expect(status).toBe(1);
    expect(apply).not.toHaveBeenCalled();
    expect(errors).toHaveLength(1);
    expect(errors.join('')).toMatch(/(?<![A-Z_])MIGRATION_DATABASE_PASSWORD_FILE(?![A-Z_])/);
    const printed = [...errors, ...output].join('');
    for (const marker of [passwordMarker, 'marker-password', 'herstelcoach_owner', folder]) {
      expect(printed).not.toContain(marker);
    }
  });
});

describe('the migration command, started as a process', () => {
  it('exits with a failure status and names the variable when MIGRATION_DATABASE_URL is not set', () => {
    const { MIGRATION_DATABASE_URL: _unset, ...env } = process.env;

    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'migrate.ts')], {
      env,
      encoding: 'utf8',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('MIGRATION_DATABASE_URL');
    expect(result.stdout).toBe('');
  });
});
