import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEVELOPMENT_ADDRESS_HASH_KEY,
  DEVELOPMENT_SECOND_STEP_KEY,
  LOCAL_DEVELOPMENT_PASSWORD,
  loadConfig,
} from '../src/config.ts';
import { applicationRole } from '../src/db/schema.ts';
import {
  APPLICATION_ROLE,
  BACKUP_SOURCE_DATABASE,
  BACKUP_TARGET_DATABASE,
  CHECK_MEMBER_ROLE,
  CHECK_NOLOGIN_ROLE,
  CHECK_SETTING_ROLE,
  DEV_APP_ENV,
  DEV_DATABASE,
  DEV_OUTBOX,
  E2E_APP_ENV,
  E2E_DATABASE,
  E2E_OUTBOX,
  E2E_VIDEO_DIR,
  E2E_WEB_ORIGIN,
  e2eApiPort,
  LOCAL_ADDRESS_HASH_KEY,
  LOCAL_PASSWORD,
  LOCAL_SECOND_STEP_KEY,
  LOCAL_SECOND_STEP_KEY_ID,
  localDatabasePort,
  localDatabaseUrl,
  localServerSettings,
  localVideoSettings,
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

describe('e2eApiPort', () => {
  it('is 3100 for an environment without LOCAL_E2E_API_PORT', () => {
    expect(e2eApiPort({})).toBe(3100);
  });

  it('is the port LOCAL_E2E_API_PORT names', () => {
    expect(e2eApiPort({ LOCAL_E2E_API_PORT: '3400' })).toBe(3400);
    expect(e2eApiPort({ LOCAL_E2E_API_PORT: '1' })).toBe(1);
    expect(e2eApiPort({ LOCAL_E2E_API_PORT: '65535' })).toBe(65535);
  });

  it('does not read the database port, nor the server port of local development', () => {
    expect(e2eApiPort({ LOCAL_DATABASE_PORT: '5433', PORT: '3300' })).toBe(3100);
  });

  it.each(['', 'abc', '0', '65536', '34.00', '-3400', ' 3400', '3400x', '1e3'])(
    'throws, naming the variable, for %j',
    (value) => {
      expect(() => e2eApiPort({ LOCAL_E2E_API_PORT: value })).toThrow(/LOCAL_E2E_API_PORT/);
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

  it("are the backup test's two databases and three check roles", () => {
    expect(BACKUP_SOURCE_DATABASE).toBe('herstelcoach_backup_source');
    expect(BACKUP_TARGET_DATABASE).toBe('herstelcoach_backup_target');
    expect(CHECK_NOLOGIN_ROLE).toBe('herstelcoach_check_nologin');
    expect(CHECK_MEMBER_ROLE).toBe('herstelcoach_check_member');
    expect(CHECK_SETTING_ROLE).toBe('herstelcoach_check_setting');
  });

  it('take the local password from the constant config.ts exports', () => {
    expect(LOCAL_PASSWORD).toBe(LOCAL_DEVELOPMENT_PASSWORD);
  });

  it('take the local keys from the constants config.ts exports', () => {
    expect(LOCAL_SECOND_STEP_KEY).toBe(DEVELOPMENT_SECOND_STEP_KEY);
    expect(LOCAL_ADDRESS_HASH_KEY).toBe(DEVELOPMENT_ADDRESS_HASH_KEY);
  });

  it('run the development server as development and the browser tests as test', () => {
    expect(DEV_APP_ENV).toBe('development');
    expect(E2E_APP_ENV).toBe('test');
  });

  it('open the web app of the browser tests at port 4173 on localhost', () => {
    expect(E2E_WEB_ORIGIN).toBe('http://localhost:4173');
  });

  it("keep the development outbox in the server's own folder and the browser tests' outbox in e2e", () => {
    expect(DEV_OUTBOX).toBe('.outbox');
    expect(E2E_OUTBOX).toBe(join(import.meta.dirname, '..', '..', '..', 'e2e', '.outbox'));
  });

  it("keep the browser tests' video folder in e2e", () => {
    expect(E2E_VIDEO_DIR).toBe(join(import.meta.dirname, '..', '..', '..', 'e2e', '.videos'));
  });

  it('are written in no other test-support source file, nor where the browser tests start their servers', () => {
    const others = readdirSync(import.meta.dirname)
      .filter(
        (name) =>
          name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'local-settings.ts',
      )
      .map((name) => join(import.meta.dirname, name));
    const browserTests = join(import.meta.dirname, '..', '..', '..', 'e2e');
    others.push(
      join(browserTests, 'playwright.config.ts'),
      join(browserTests, 'prepare-database.ts'),
      join(browserTests, 'run-cli.ts'),
    );

    expect(others.length).toBeGreaterThan(2);
    for (const path of others) {
      const text = readFileSync(path, 'utf8');
      expect(text, path).not.toMatch(/herstelcoach_|5432|3100|4173|127\.0\.0\.1|\.outbox|\.videos/);
      expect(text, path).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
      expect(text, path).not.toContain(DEVELOPMENT_SECOND_STEP_KEY);
      expect(text, path).not.toContain(DEVELOPMENT_ADDRESS_HASH_KEY);
      expect(text, path).not.toContain(LOCAL_SECOND_STEP_KEY_ID);
    }
  });
});

describe('localServerSettings', () => {
  it('names the local keys and the file outbox it is given', () => {
    expect(localServerSettings('/some/outbox')).toEqual({
      SECOND_STEP_KEY: DEVELOPMENT_SECOND_STEP_KEY,
      SECOND_STEP_KEY_ID: LOCAL_SECOND_STEP_KEY_ID,
      ADDRESS_HASH_KEY: DEVELOPMENT_ADDRESS_HASH_KEY,
      MAIL_TRANSPORT: 'file',
      MAIL_OUTBOX: '/some/outbox',
    });
  });

  it.each([DEV_APP_ENV, E2E_APP_ENV])(
    'makes, with localVideoSettings and APP_ENV %s, settings loadConfig accepts',
    (appEnv) => {
      const config = loadConfig({
        APP_ENV: appEnv,
        DATABASE_URL: localDatabaseUrl(APPLICATION_ROLE, DEV_DATABASE, {}),
        PUBLIC_BASE_URL: 'http://localhost:5173',
        ...localServerSettings(E2E_OUTBOX),
        ...localVideoSettings(E2E_VIDEO_DIR, {
          FFMPEG_PATH: '/opt/ffmpeg/bin/ffmpeg',
          FFPROBE_PATH: '/opt/ffmpeg/bin/ffprobe',
        }),
      });

      expect(config.secondStepKey.id).toBe(LOCAL_SECOND_STEP_KEY_ID);
      expect(config.mail).toEqual({ transport: 'file', outbox: E2E_OUTBOX });
      expect(config.video.dir).toBe(E2E_VIDEO_DIR);
    },
  );
});

describe('localVideoSettings', () => {
  const programs = {
    FFMPEG_PATH: '/opt/ffmpeg/bin/ffmpeg',
    FFPROBE_PATH: '/opt/ffmpeg/bin/ffprobe',
  };

  it('names the video folder it is given and the two programs of the environment', () => {
    expect(localVideoSettings('/some/videos', { ...programs, VIDEO_DIR: '/elsewhere' })).toEqual({
      VIDEO_DIR: '/some/videos',
      FFMPEG_PATH: '/opt/ffmpeg/bin/ffmpeg',
      FFPROBE_PATH: '/opt/ffmpeg/bin/ffprobe',
    });
  });

  it.each([
    ['FFMPEG_PATH', 'unset', undefined],
    ['FFMPEG_PATH', 'empty', ''],
    ['FFPROBE_PATH', 'unset', undefined],
    ['FFPROBE_PATH', 'empty', ''],
  ])('throws when %s is %s, naming it first, and the README', (name, _what, value) => {
    expect(() => localVideoSettings('/some/videos', { ...programs, [name]: value })).toThrow(
      new RegExp(`^${name} is not set\\..*README`, 's'),
    );
  });
});
