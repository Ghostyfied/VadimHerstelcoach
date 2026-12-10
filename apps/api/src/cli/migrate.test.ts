import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureCode, runMigrationCommand } from './migrate.ts';

const ownerUrl = 'postgres://herstelcoach_owner:marker-password@127.0.0.1:5432/herstelcoach_dev';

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
