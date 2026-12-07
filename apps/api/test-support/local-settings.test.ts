import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCAL_DEVELOPMENT_PASSWORD } from '../src/config.ts';
import { applicationRole } from '../src/db/schema.ts';
import {
  APPLICATION_ROLE,
  DEV_DATABASE,
  E2E_DATABASE,
  LOCAL_PASSWORD,
  localDatabasePort,
  localDatabaseUrl,
  OWNER_ROLE,
  WORKER_DATABASES,
} from './local-settings.ts';

describe('localDatabasePort', () => {
  it('is 5432 for an environment without LOCAL_DATABASE_PORT', () => {
    expect(localDatabasePort({})).toBe(5432);
  });

  it('is the port LOCAL_DATABASE_PORT names', () => {
    expect(localDatabasePort({ LOCAL_DATABASE_PORT: '5433' })).toBe(5433);
    expect(localDatabasePort({ LOCAL_DATABASE_PORT: '1' })).toBe(1);
    expect(localDatabasePort({ LOCAL_DATABASE_PORT: '65535' })).toBe(65535);
  });

  it.each(['', 'abc', '0', '65536', '54.33', '-5432', ' 5433', '5433x', '1e3'])(
    'throws, naming the variable, for %j',
    (value) => {
      expect(() => localDatabasePort({ LOCAL_DATABASE_PORT: value })).toThrow(
        /LOCAL_DATABASE_PORT/,
      );
    },
  );
});

describe('localDatabaseUrl', () => {
  it('reaches the database at 127.0.0.1 on the default port, with the local password', () => {
    const url = new URL(localDatabaseUrl(OWNER_ROLE, DEV_DATABASE, {}));

    expect(url.protocol).toBe('postgres:');
    expect(url.hostname).toBe('127.0.0.1');
    expect(url.port).toBe('5432');
    expect(url.username).toBe('herstelcoach_owner');
    expect(decodeURIComponent(url.password)).toBe(LOCAL_DEVELOPMENT_PASSWORD);
    expect(url.pathname).toBe('/herstelcoach_dev');
  });

  it('uses the port LOCAL_DATABASE_PORT names', () => {
    const url = new URL(
      localDatabaseUrl(APPLICATION_ROLE, E2E_DATABASE, { LOCAL_DATABASE_PORT: '5433' }),
    );

    expect(url.port).toBe('5433');
    expect(url.username).toBe('herstelcoach_app');
    expect(url.pathname).toBe('/herstelcoach_e2e');
  });
});

describe('the local names', () => {
  it('are the fixed roles and databases of a developer machine', () => {
    expect(OWNER_ROLE).toBe('herstelcoach_owner');
    expect(APPLICATION_ROLE).toBe('herstelcoach_app');
    expect(APPLICATION_ROLE).toBe(applicationRole.name);
    expect(WORKER_DATABASES).toEqual([
      'herstelcoach_test_1',
      'herstelcoach_test_2',
      'herstelcoach_test_3',
      'herstelcoach_test_4',
    ]);
    expect(E2E_DATABASE).toBe('herstelcoach_e2e');
    expect(DEV_DATABASE).toBe('herstelcoach_dev');
  });

  it('take the local password from the constant config.ts exports', () => {
    expect(LOCAL_PASSWORD).toBe(LOCAL_DEVELOPMENT_PASSWORD);
  });

  it('are written in no other test-support source file', () => {
    const others = readdirSync(import.meta.dirname).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'local-settings.ts',
    );

    expect(others.length).toBeGreaterThan(0);
    for (const name of others) {
      const text = readFileSync(join(import.meta.dirname, name), 'utf8');
      expect(text, name).not.toMatch(/herstelcoach_|5432|127\.0\.0\.1/);
      expect(text, name).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
    }
  });
});
