import { describe, expect, it } from 'vitest';
import { LOCAL_DEVELOPMENT_PASSWORD, loadConfig } from './config.ts';

const validEnv = {
  DATABASE_URL: 'postgres://herstelcoach_app:host-secret@db.internal:5432/herstelcoach',
  PUBLIC_BASE_URL: 'https://coach.example.nl',
};

function messageOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected loadConfig to throw');
}

describe('loadConfig with a valid environment', () => {
  it('returns the settings, with the default port and host', () => {
    expect(loadConfig(validEnv)).toEqual({
      databaseUrl: 'postgres://herstelcoach_app:host-secret@db.internal:5432/herstelcoach',
      publicBaseUrl: 'https://coach.example.nl',
      port: 3000,
      host: '127.0.0.1',
    });
  });

  it('takes the port and host when they are set', () => {
    const config = loadConfig({ ...validEnv, PORT: '3100', HOST: '0.0.0.0' });

    expect(config.port).toBe(3100);
    expect(config.host).toBe('0.0.0.0');
  });

  it.each([
    ['a trailing slash', 'https://coach.example.nl/', 'https://coach.example.nl'],
    ['a port', 'http://localhost:5173', 'http://localhost:5173'],
    ['capitals in the host', 'https://Coach.Example.NL', 'https://coach.example.nl'],
  ])('reduces a public address with %s to its origin', (_name, value, origin) => {
    expect(loadConfig({ ...validEnv, PUBLIC_BASE_URL: value }).publicBaseUrl).toBe(origin);
  });

  it('accepts the local development password outside production', () => {
    const databaseUrl = `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@localhost:5432/herstelcoach_dev`;

    expect(loadConfig({ ...validEnv, DATABASE_URL: databaseUrl }).databaseUrl).toBe(databaseUrl);
  });
});

describe('loadConfig with a wrong environment', () => {
  it.each([
    ['DATABASE_URL is missing', { PUBLIC_BASE_URL: validEnv.PUBLIC_BASE_URL }, 'DATABASE_URL'],
    [
      'DATABASE_URL is not an address',
      { ...validEnv, DATABASE_URL: 'herstelcoach' },
      'DATABASE_URL',
    ],
    [
      'DATABASE_URL is not a PostgreSQL address',
      { ...validEnv, DATABASE_URL: 'https://db.internal/herstelcoach' },
      'DATABASE_URL',
    ],
    ['PUBLIC_BASE_URL is missing', { DATABASE_URL: validEnv.DATABASE_URL }, 'PUBLIC_BASE_URL'],
    ['PUBLIC_BASE_URL is malformed', { ...validEnv, PUBLIC_BASE_URL: 'coach' }, 'PUBLIC_BASE_URL'],
    [
      'PUBLIC_BASE_URL is not http or https',
      { ...validEnv, PUBLIC_BASE_URL: 'ftp://coach.example.nl' },
      'PUBLIC_BASE_URL',
    ],
    [
      'PUBLIC_BASE_URL has a path',
      { ...validEnv, PUBLIC_BASE_URL: 'https://coach.example.nl/app' },
      'PUBLIC_BASE_URL',
    ],
    [
      'PUBLIC_BASE_URL has a query',
      { ...validEnv, PUBLIC_BASE_URL: 'https://coach.example.nl/?from=mail' },
      'PUBLIC_BASE_URL',
    ],
    [
      'PUBLIC_BASE_URL has a fragment',
      { ...validEnv, PUBLIC_BASE_URL: 'https://coach.example.nl/#start' },
      'PUBLIC_BASE_URL',
    ],
    [
      'PUBLIC_BASE_URL has a user and a password',
      { ...validEnv, PUBLIC_BASE_URL: 'https://coach:site-secret@coach.example.nl' },
      'PUBLIC_BASE_URL',
    ],
    ['PORT is not a port', { ...validEnv, PORT: 'eighty' }, 'PORT'],
    ['PORT is zero', { ...validEnv, PORT: '0' }, 'PORT'],
    ['PORT is above 65535', { ...validEnv, PORT: '65536' }, 'PORT'],
    ['PORT is not a whole number', { ...validEnv, PORT: '3000.5' }, 'PORT'],
    ['HOST is empty', { ...validEnv, HOST: '' }, 'HOST'],
    [
      'MIGRATION_DATABASE_URL is present',
      {
        ...validEnv,
        MIGRATION_DATABASE_URL:
          'postgres://herstelcoach_owner:owner-secret@db.internal/herstelcoach',
      },
      'MIGRATION_DATABASE_URL',
    ],
    [
      'MIGRATION_DATABASE_URL is present but empty',
      { ...validEnv, MIGRATION_DATABASE_URL: '' },
      'MIGRATION_DATABASE_URL',
    ],
  ])('throws naming the variable and no value when %s', (_name, env, variable) => {
    const message = messageOf(() => loadConfig(env));

    expect(message).toContain(variable);
    for (const secret of ['host-secret', 'owner-secret', 'site-secret', 'db.internal']) {
      expect(message).not.toContain(secret);
    }
    for (const value of Object.values(env)) {
      if (value !== '') {
        expect(message).not.toContain(value);
      }
    }
  });

  it('names every wrong variable at once', () => {
    const message = messageOf(() => loadConfig({}));

    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('PUBLIC_BASE_URL');
  });

  it('never repeats a malformed database address or its password', () => {
    const marker = 'marker-password-5e1c';
    const databaseUrl = `postgres://herstelcoach_app:${marker}@[db.internal/herstelcoach`;

    const message = messageOf(() => loadConfig({ ...validEnv, DATABASE_URL: databaseUrl }));

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(marker);
    expect(message).not.toContain('db.internal');
  });
});

describe('loadConfig in production', () => {
  const production = { ...validEnv, NODE_ENV: 'production' };

  it('accepts a database address with another password', () => {
    expect(loadConfig(production).databaseUrl).toBe(validEnv.DATABASE_URL);
  });

  it('throws when the database address carries the local development password', () => {
    const databaseUrl = `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@db.internal/herstelcoach`;

    const message = messageOf(() => loadConfig({ ...production, DATABASE_URL: databaseUrl }));

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
  });

  it('throws when the local development password is given as a query parameter', () => {
    const databaseUrl = `postgres://herstelcoach_app@db.internal/herstelcoach?password=${LOCAL_DEVELOPMENT_PASSWORD}`;

    const message = messageOf(() => loadConfig({ ...production, DATABASE_URL: databaseUrl }));

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
  });

  it('throws when the local development password is written with a percent-escape', () => {
    const escaped = LOCAL_DEVELOPMENT_PASSWORD.replace('-', '%2D');
    const databaseUrl = `postgres://herstelcoach_app:${escaped}@db.internal/herstelcoach`;

    const message = messageOf(() => loadConfig({ ...production, DATABASE_URL: databaseUrl }));

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(escaped);
  });

  it.each(['Production', 'PRODUCTION', ' production '])(
    'treats NODE_ENV "%s" as production',
    (nodeEnv) => {
      const databaseUrl = `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@db.internal/herstelcoach`;

      const message = messageOf(() =>
        loadConfig({ ...validEnv, NODE_ENV: nodeEnv, DATABASE_URL: databaseUrl }),
      );

      expect(message).toContain('DATABASE_URL');
    },
  );

  it.each(['development', 'test', ''])(
    'accepts the local development password with NODE_ENV "%s"',
    (nodeEnv) => {
      const databaseUrl = `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@localhost:5432/herstelcoach_dev`;

      const config = loadConfig({ ...validEnv, NODE_ENV: nodeEnv, DATABASE_URL: databaseUrl });

      expect(config.databaseUrl).toBe(databaseUrl);
    },
  );
});
