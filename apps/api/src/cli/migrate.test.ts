import { DrizzleQueryError } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureCode, runMigrationCommand } from './migrate.ts';

const ownerUrl = 'postgres://herstelcoach_owner:marker-password@127.0.0.1:5432/herstelcoach_dev';

function databaseError(code: string): Error {
  return Object.assign(new Error('permission denied for table marker_table'), { code });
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
    expect(failureCode(databaseError('ECONNREFUSED'))).toBe('ECONNREFUSED');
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
