import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DEVELOPMENT_ADDRESS_HASH_KEY,
  DEVELOPMENT_SECOND_STEP_KEY,
  LOCAL_DEVELOPMENT_PASSWORD,
  loadConfig,
  loadHostConfig,
  withPasswordFromFile,
} from './config.ts';

type Env = Record<string, string | undefined>;

/** A key of 32 bytes, each `byte`, in base64. */
function keyOf(byte: number, length = 32): string {
  return Buffer.alloc(length, byte).toString('base64');
}

const secondStepKey = keyOf(0x11);
const addressHashKey = keyOf(0x22);

const validEnv: Env = {
  APP_ENV: 'development',
  DATABASE_URL: 'postgres://herstelcoach_app:host-secret@db.internal:5432/herstelcoach',
  PUBLIC_BASE_URL: 'https://coach.example.nl',
  SECOND_STEP_KEY: secondStepKey,
  SECOND_STEP_KEY_ID: 'key-1',
  ADDRESS_HASH_KEY: addressHashKey,
  MAIL_TRANSPORT: 'file',
  MAIL_OUTBOX: '/srv/outbox',
  VIDEO_DIR: '/srv/herstelcoach/videos',
  FFMPEG_PATH: '/usr/bin/ffmpeg',
  FFPROBE_PATH: '/usr/bin/ffprobe',
};

const { MAIL_OUTBOX: _outbox, ...withoutMail } = validEnv;
const smtpEnv: Env = {
  ...withoutMail,
  MAIL_TRANSPORT: 'smtp',
  SMTP_HOST: 'mail.example.nl',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  MAIL_FROM: 'noreply@example.nl',
};

const productionEnv: Env = { ...smtpEnv, APP_ENV: 'production' };

const folder = mkdtempSync(join(tmpdir(), 'config-test-'));

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** The path of a new file in the test's folder that holds `text`. */
function fileHolding(name: string, text: string): string {
  const path = join(folder, name);
  writeFileSync(path, text);
  return path;
}

function messageOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected the settings to be refused');
}

/** The message names the setting `name` itself, not a longer setting that starts with it. */
function expectNamed(message: string, name: string): void {
  expect(message).toMatch(new RegExp(`(?<![A-Z0-9_])${name}(?![A-Z0-9_])`));
}

/** The message names each of `names` and holds none of the values in `env`. */
function expectNamesOnly(message: string, env: Env, names: readonly string[]): void {
  for (const name of names) {
    expectNamed(message, name);
  }
  for (const secret of ['host-secret', 'owner-secret', 'site-secret', 'db.internal']) {
    expect(message).not.toContain(secret);
  }
  for (const value of Object.values(env)) {
    if (value !== undefined && value.length > 2) {
      expect(message).not.toContain(value);
    }
  }
}

describe('loadConfig with a valid environment', () => {
  it('returns the settings, with the default port and host', () => {
    expect(loadConfig(validEnv)).toEqual({
      appEnv: 'development',
      databaseUrl: 'postgres://herstelcoach_app:host-secret@db.internal:5432/herstelcoach',
      publicBaseUrl: 'https://coach.example.nl',
      port: 3000,
      host: '127.0.0.1',
      secondStepKey: { id: 'key-1', key: Buffer.alloc(32, 0x11) },
      addressHashKey: Buffer.alloc(32, 0x22),
      mail: { transport: 'file', outbox: '/srv/outbox' },
      video: {
        dir: '/srv/herstelcoach/videos',
        ffmpegPath: '/usr/bin/ffmpeg',
        ffprobePath: '/usr/bin/ffprobe',
      },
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

  it.each(['development', 'test', 'production'])('accepts APP_ENV "%s"', (appEnv) => {
    expect(loadConfig({ ...productionEnv, APP_ENV: appEnv }).appEnv).toBe(appEnv);
  });

  it('accepts the local development password, the development keys and the file outbox outside production', () => {
    const databaseUrl = `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@localhost:5432/herstelcoach_dev`;

    const config = loadConfig({
      ...validEnv,
      DATABASE_URL: databaseUrl,
      PUBLIC_BASE_URL: 'http://localhost:5173',
      SECOND_STEP_KEY: DEVELOPMENT_SECOND_STEP_KEY,
      ADDRESS_HASH_KEY: DEVELOPMENT_ADDRESS_HASH_KEY,
    });

    expect(config.databaseUrl).toBe(databaseUrl);
    expect(config.secondStepKey.key).toEqual(Buffer.from(DEVELOPMENT_SECOND_STEP_KEY, 'base64'));
    expect(config.addressHashKey).toEqual(Buffer.from(DEVELOPMENT_ADDRESS_HASH_KEY, 'base64'));
    expect(config.mail).toEqual({ transport: 'file', outbox: '/srv/outbox' });
  });

  it('does not read NODE_ENV: production is what APP_ENV says', () => {
    const databaseUrl = `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@db.internal/herstelcoach`;

    const config = loadConfig({ ...validEnv, NODE_ENV: 'production', DATABASE_URL: databaseUrl });

    expect(config.appEnv).toBe('development');
  });
});

describe('loadConfig, on the keys', () => {
  it.each(['SECOND_STEP_KEY', 'ADDRESS_HASH_KEY'] as const)(
    'reads %s from the file its _FILE setting names, without the line end',
    (name) => {
      const path = fileHolding(`${name}-good`, `${keyOf(0x33)}\n`);
      const { [name]: _value, ...env } = validEnv;

      const config = loadConfig({ ...env, [`${name}_FILE`]: path });

      const key = name === 'SECOND_STEP_KEY' ? config.secondStepKey.key : config.addressHashKey;
      expect(key).toEqual(Buffer.alloc(32, 0x33));
    },
  );

  describe.each(['SECOND_STEP_KEY', 'ADDRESS_HASH_KEY'])('%s', (name) => {
    const fileName = `${name}_FILE`;
    const { [name]: _value, ...withoutKey } = validEnv;

    it.each([
      ['31 bytes', keyOf(0x44, 31)],
      ['33 bytes', keyOf(0x44, 33)],
      ['64 bytes', keyOf(0x44, 64)],
      ['not base64', 'not a key at all, not base64!'],
      ['base64url in place of base64', Buffer.alloc(32, 0xfb).toString('base64url')],
      ['all zeros', keyOf(0)],
      ['empty', ''],
    ])('refuses a value of %s, naming the setting and not the value', (_what, value) => {
      const env = { ...validEnv, [name]: value };

      expectNamesOnly(
        messageOf(() => loadConfig(env)),
        env,
        [name],
      );
    });

    it.each([
      ['31 bytes', keyOf(0x44, 31)],
      ['all zeros', keyOf(0)],
      ['not base64', 'not a key at all, not base64!'],
    ])('refuses a file holding %s, naming the file setting', (what, value) => {
      const env = { ...withoutKey, [fileName]: fileHolding(`${name}-${what}`, value) };

      const message = messageOf(() => loadConfig(env));

      expectNamed(message, fileName);
      expect(message).not.toContain(value);
    });

    it('refuses a malformed key holding a marker, and the message holds no part of it', () => {
      const marker = 'MARKER-KEY-VALUE-c41e';
      const env = { ...validEnv, [name]: `${marker}${keyOf(0x55)}` };

      const message = messageOf(() => loadConfig(env));

      expectNamed(message, name);
      expect(message).not.toContain(marker);
      expect(message).not.toContain(keyOf(0x55));
    });

    it('refuses a file holding a malformed key with a marker, and the message holds no part of it', () => {
      const marker = 'MARKER-KEY-FILE-9b07';
      const env = { ...withoutKey, [fileName]: fileHolding(`${name}-marker`, marker) };

      const message = messageOf(() => loadConfig(env));

      expectNamed(message, fileName);
      expect(message).not.toContain(marker);
    });

    it('refuses the key missing in both forms, naming the setting', () => {
      expectNamed(
        messageOf(() => loadConfig(withoutKey)),
        name,
      );
    });

    it('refuses the key given both as a value and as a file', () => {
      const env = { ...validEnv, [fileName]: fileHolding(`${name}-both`, keyOf(0x66)) };

      const message = messageOf(() => loadConfig(env));

      expectNamed(message, name);
      expectNamed(message, fileName);
    });

    it('refuses a file that cannot be read, naming the file setting', () => {
      const env = { ...withoutKey, [fileName]: join(folder, 'no-such-file') };

      expectNamed(
        messageOf(() => loadConfig(env)),
        fileName,
      );
    });
  });

  it('refuses two equal keys, naming both settings and neither value', () => {
    const env = { ...validEnv, ADDRESS_HASH_KEY: secondStepKey };

    expectNamesOnly(
      messageOf(() => loadConfig(env)),
      env,
      ['SECOND_STEP_KEY', 'ADDRESS_HASH_KEY'],
    );
  });

  it('refuses two equal keys when one is given as a file', () => {
    const { ADDRESS_HASH_KEY: _key, ...env } = validEnv;
    const path = fileHolding('equal-key', `${secondStepKey}\n`);

    const message = messageOf(() => loadConfig({ ...env, ADDRESS_HASH_KEY_FILE: path }));

    expectNamed(message, 'SECOND_STEP_KEY');
    expectNamed(message, 'ADDRESS_HASH_KEY_FILE');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['holding a space', 'key 1'],
  ])('refuses SECOND_STEP_KEY_ID %s', (_what, value) => {
    expect(messageOf(() => loadConfig({ ...validEnv, SECOND_STEP_KEY_ID: value }))).toContain(
      'SECOND_STEP_KEY_ID',
    );
  });
});

describe('loadConfig, on the video settings', () => {
  const videoSettings = ['VIDEO_DIR', 'FFMPEG_PATH', 'FFPROBE_PATH'] as const;

  it.each(videoSettings)('refuses %s missing, naming it', (name) => {
    const env = { ...validEnv, [name]: undefined };

    expectNamesOnly(
      messageOf(() => loadConfig(env)),
      env,
      [name],
    );
  });

  it.each(
    videoSettings.flatMap((name) => [
      [name, 'empty', ''],
      [name, 'a relative path', 'marker-relative-7f3a/videos'],
      [name, 'a path from the current folder', './marker-dot-relative-7f3a'],
      [name, 'a path from the home folder', '~/marker-home-7f3a'],
    ]),
  )('refuses %s given as %s, naming the setting and not its value', (name, _what, value) => {
    const env = { ...validEnv, [name]: value };

    const message = messageOf(() => loadConfig(env));

    expectNamesOnly(message, env, [name]);
    expect(message).not.toContain('marker');
  });

  it('names every missing video setting at once', () => {
    const message = messageOf(() =>
      loadConfig({
        ...validEnv,
        VIDEO_DIR: undefined,
        FFMPEG_PATH: undefined,
        FFPROBE_PATH: undefined,
      }),
    );

    for (const name of videoSettings) {
      expectNamed(message, name);
    }
  });

  it('accepts the three in production too, where they are required alike', () => {
    expect(loadConfig(productionEnv).video).toEqual({
      dir: '/srv/herstelcoach/videos',
      ffmpegPath: '/usr/bin/ffmpeg',
      ffprobePath: '/usr/bin/ffprobe',
    });
  });

  it('are not settings of the host commands, which run without them', () => {
    const {
      DATABASE_URL: _url,
      SECOND_STEP_KEY: _key,
      SECOND_STEP_KEY_ID: _id,
      VIDEO_DIR: _dir,
      FFMPEG_PATH: _ffmpeg,
      FFPROBE_PATH: _ffprobe,
      ...shared
    } = productionEnv;

    expect(
      loadHostConfig({ ...shared, MIGRATION_DATABASE_URL: 'postgres://o:p@db.internal/x' }),
    ).not.toHaveProperty('video');
  });
});

describe('loadConfig, on the mail settings', () => {
  it('reads an SMTP setup, without a login', () => {
    expect(loadConfig(smtpEnv).mail).toEqual({
      transport: 'smtp',
      host: 'mail.example.nl',
      port: 587,
      secure: false,
      requireTls: false,
      from: 'noreply@example.nl',
    });
  });

  it('accepts a sender on a host without a dot', () => {
    const config = loadConfig({ ...smtpEnv, MAIL_FROM: 'herstelcoach@localhost' });

    expect(config.mail).toMatchObject({ from: 'herstelcoach@localhost' });
  });

  it('reads an SMTP login', () => {
    const config = loadConfig({ ...smtpEnv, SMTP_USER: 'coach', SMTP_PASSWORD: 'mail-secret' });

    expect(config.mail).toMatchObject({ auth: { user: 'coach', password: 'mail-secret' } });
  });

  it('reads SMTP_SECURE "true" as a connection that starts with TLS', () => {
    expect(loadConfig({ ...smtpEnv, SMTP_SECURE: 'true', SMTP_PORT: '465' }).mail).toMatchObject({
      secure: true,
      requireTls: false,
      port: 465,
    });
  });

  it.each([
    ['MAIL_TRANSPORT is missing', { ...validEnv, MAIL_TRANSPORT: undefined }, ['MAIL_TRANSPORT']],
    ['MAIL_TRANSPORT is unknown', { ...validEnv, MAIL_TRANSPORT: 'sendmail' }, ['MAIL_TRANSPORT']],
    ['the file transport has no MAIL_OUTBOX', withoutMail, ['MAIL_OUTBOX']],
    ['MAIL_OUTBOX is empty', { ...validEnv, MAIL_OUTBOX: '' }, ['MAIL_OUTBOX']],
    ['SMTP_HOST is missing', { ...smtpEnv, SMTP_HOST: undefined }, ['SMTP_HOST']],
    ['SMTP_PORT is missing', { ...smtpEnv, SMTP_PORT: undefined }, ['SMTP_PORT']],
    ['SMTP_PORT is not a port', { ...smtpEnv, SMTP_PORT: '70000' }, ['SMTP_PORT']],
    ['SMTP_SECURE is missing', { ...smtpEnv, SMTP_SECURE: undefined }, ['SMTP_SECURE']],
    ['SMTP_SECURE is neither true nor false', { ...smtpEnv, SMTP_SECURE: 'yes' }, ['SMTP_SECURE']],
    ['MAIL_FROM is missing', { ...smtpEnv, MAIL_FROM: undefined }, ['MAIL_FROM']],
    ['MAIL_FROM is not an address', { ...smtpEnv, MAIL_FROM: 'herstelcoach' }, ['MAIL_FROM']],
    [
      'MAIL_FROM carries a display name',
      { ...smtpEnv, MAIL_FROM: 'Herstelcoach <noreply@example.nl>' },
      ['MAIL_FROM'],
    ],
    [
      'MAIL_FROM carries a line break',
      { ...smtpEnv, MAIL_FROM: 'noreply@example.nl\r\nBcc: other@example.nl' },
      ['MAIL_FROM'],
    ],
    ['MAIL_FROM has two at signs', { ...smtpEnv, MAIL_FROM: 'a@b@example.nl' }, ['MAIL_FROM']],
    ['MAIL_FROM holds a space', { ...smtpEnv, MAIL_FROM: 'no reply@example.nl' }, ['MAIL_FROM']],
    [
      'MAIL_FROM holds a line break',
      { ...smtpEnv, MAIL_FROM: 'noreply@example.nl\nx' },
      ['MAIL_FROM'],
    ],
    [
      'MAIL_FROM holds angle brackets',
      { ...smtpEnv, MAIL_FROM: 'noreply<x>@example.nl' },
      ['MAIL_FROM'],
    ],
    [
      'MAIL_FROM holds a comma',
      { ...smtpEnv, MAIL_FROM: 'noreply@example.nl,other' },
      ['MAIL_FROM'],
    ],
    [
      'MAIL_FROM holds a semicolon',
      { ...smtpEnv, MAIL_FROM: 'noreply@example.nl;other' },
      ['MAIL_FROM'],
    ],
    [
      'MAIL_FROM holds a colon',
      { ...smtpEnv, MAIL_FROM: 'group:noreply@example.nl' },
      ['MAIL_FROM'],
    ],
    ['MAIL_FROM holds a quote', { ...smtpEnv, MAIL_FROM: '"no"reply@example.nl' }, ['MAIL_FROM']],
    [
      'MAIL_FROM holds a NUL character',
      { ...smtpEnv, MAIL_FROM: 'noreply@example.nl\u0000' },
      ['MAIL_FROM'],
    ],
    [
      'SMTP_USER has no SMTP_PASSWORD',
      { ...smtpEnv, SMTP_USER: 'coach' },
      ['SMTP_USER', 'SMTP_PASSWORD'],
    ],
    [
      'SMTP_PASSWORD has no SMTP_USER',
      { ...smtpEnv, SMTP_PASSWORD: 'mail-secret' },
      ['SMTP_USER', 'SMTP_PASSWORD'],
    ],
  ])('throws naming the setting and no value when %s', (_what, env, names) => {
    expectNamesOnly(
      messageOf(() => loadConfig(env)),
      env,
      names,
    );
  });
});

describe('loadConfig with a wrong environment', () => {
  it.each([
    ['APP_ENV is missing', { ...validEnv, APP_ENV: undefined }, 'APP_ENV'],
    ['APP_ENV is empty', { ...validEnv, APP_ENV: '' }, 'APP_ENV'],
    ['APP_ENV is not one of the three', { ...validEnv, APP_ENV: 'staging' }, 'APP_ENV'],
    ['APP_ENV is in capitals', { ...validEnv, APP_ENV: 'Production' }, 'APP_ENV'],
    ['APP_ENV has spaces around it', { ...validEnv, APP_ENV: ' production ' }, 'APP_ENV'],
    ['DATABASE_URL is missing', { ...validEnv, DATABASE_URL: undefined }, 'DATABASE_URL'],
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
    ['PUBLIC_BASE_URL is missing', { ...validEnv, PUBLIC_BASE_URL: undefined }, 'PUBLIC_BASE_URL'],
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
    expectNamesOnly(
      messageOf(() => loadConfig(env)),
      env,
      [variable],
    );
  });

  it('names every wrong variable at once', () => {
    const message = messageOf(() => loadConfig({}));

    for (const name of [
      'APP_ENV',
      'DATABASE_URL',
      'PUBLIC_BASE_URL',
      'SECOND_STEP_KEY',
      'SECOND_STEP_KEY_ID',
      'ADDRESS_HASH_KEY',
      'MAIL_TRANSPORT',
    ]) {
      expectNamed(message, name);
    }
  });

  it('never repeats a malformed database address or its password', () => {
    const marker = 'marker-password-5e1c';
    const databaseUrl = `postgres://herstelcoach_app:${marker}@[db.internal/herstelcoach`;

    const message = messageOf(() => loadConfig({ ...validEnv, DATABASE_URL: databaseUrl }));

    expectNamed(message, 'DATABASE_URL');
    expect(message).not.toContain(marker);
    expect(message).not.toContain('db.internal');
  });
});

describe('loadConfig in production', () => {
  it('accepts settings of its own, with https and SMTP', () => {
    const config = loadConfig(productionEnv);

    expect(config.appEnv).toBe('production');
    expect(config.databaseUrl).toBe(validEnv.DATABASE_URL);
  });

  it('requires TLS on an SMTP connection that does not start with it', () => {
    expect(loadConfig(productionEnv).mail).toMatchObject({ secure: false, requireTls: true });
  });

  it('does not ask for an upgrade on a connection that starts with TLS', () => {
    expect(loadConfig({ ...productionEnv, SMTP_SECURE: 'true' }).mail).toMatchObject({
      secure: true,
      requireTls: false,
    });
  });

  it.each([
    [
      'the development second-step key',
      { SECOND_STEP_KEY: DEVELOPMENT_SECOND_STEP_KEY },
      'SECOND_STEP_KEY',
    ],
    [
      'the development address key',
      { ADDRESS_HASH_KEY: DEVELOPMENT_ADDRESS_HASH_KEY },
      'ADDRESS_HASH_KEY',
    ],
    [
      "the address key's development value given as the second-step key",
      { SECOND_STEP_KEY: DEVELOPMENT_ADDRESS_HASH_KEY },
      'SECOND_STEP_KEY',
    ],
    [
      "the second-step key's development value given as the address key",
      { ADDRESS_HASH_KEY: DEVELOPMENT_SECOND_STEP_KEY },
      'ADDRESS_HASH_KEY',
    ],
    [
      'the file mail transport',
      { MAIL_TRANSPORT: 'file', MAIL_OUTBOX: '/srv/outbox' },
      'MAIL_TRANSPORT',
    ],
    [
      'a public address without https',
      { PUBLIC_BASE_URL: 'http://coach.example.nl' },
      'PUBLIC_BASE_URL',
    ],
    [
      'a database address carrying the local development password',
      {
        DATABASE_URL: `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@db.internal/herstelcoach`,
      },
      'DATABASE_URL',
    ],
    [
      'the local development password given as a query parameter',
      {
        DATABASE_URL: `postgres://herstelcoach_app@db.internal/herstelcoach?password=${LOCAL_DEVELOPMENT_PASSWORD}`,
      },
      'DATABASE_URL',
    ],
    [
      'the local development password written with a percent-escape',
      {
        DATABASE_URL: `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD.replace('-', '%2D')}@db.internal/herstelcoach`,
      },
      'DATABASE_URL',
    ],
  ])('refuses %s, naming the setting and not its value', (_what, change, variable) => {
    const env = { ...productionEnv, ...change };

    const message = messageOf(() => loadConfig(env));

    expectNamesOnly(message, env, [variable]);
    expect(message).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
  });

  it('refuses a development key given as a file', () => {
    const { SECOND_STEP_KEY: _key, ...env } = productionEnv;
    const path = fileHolding('development-key', `${DEVELOPMENT_SECOND_STEP_KEY}\n`);

    const message = messageOf(() => loadConfig({ ...env, SECOND_STEP_KEY_FILE: path }));

    expectNamed(message, 'SECOND_STEP_KEY_FILE');
    expect(message).not.toContain(DEVELOPMENT_SECOND_STEP_KEY);
  });

  it.each(['development', 'test'])(
    'accepts with APP_ENV "%s" what production refuses',
    (appEnv) => {
      const config = loadConfig({
        ...validEnv,
        APP_ENV: appEnv,
        PUBLIC_BASE_URL: 'http://localhost:5173',
        DATABASE_URL: `postgres://herstelcoach_app:${LOCAL_DEVELOPMENT_PASSWORD}@localhost:5432/herstelcoach_dev`,
        SECOND_STEP_KEY: DEVELOPMENT_SECOND_STEP_KEY,
        ADDRESS_HASH_KEY: DEVELOPMENT_ADDRESS_HASH_KEY,
      });

      expect(config.appEnv).toBe(appEnv);
    },
  );
});

describe('the development keys', () => {
  it('are two different keys of 32 bytes in base64, not all zeros', () => {
    const keys = [DEVELOPMENT_SECOND_STEP_KEY, DEVELOPMENT_ADDRESS_HASH_KEY].map((text) =>
      Buffer.from(text, 'base64'),
    );

    for (const [index, key] of keys.entries()) {
      expect(key).toHaveLength(32);
      expect(key.toString('base64')).toBe(
        [DEVELOPMENT_SECOND_STEP_KEY, DEVELOPMENT_ADDRESS_HASH_KEY][index],
      );
      expect(key.some((byte) => byte !== 0)).toBe(true);
    }
    expect(keys[0]?.equals(keys[1] ?? Buffer.alloc(0))).toBe(false);
  });
});

describe('loadHostConfig', () => {
  const ownerUrl = 'postgres://herstelcoach_owner:owner-secret@db.internal:5432/herstelcoach';
  const {
    DATABASE_URL: _url,
    SECOND_STEP_KEY: _key,
    SECOND_STEP_KEY_ID: _id,
    ...shared
  } = productionEnv;
  const hostEnv: Env = { ...shared, MIGRATION_DATABASE_URL: ownerUrl };

  it("reads the commands' settings, without the second-step key or the server's database address", () => {
    expect(loadHostConfig(hostEnv)).toEqual({
      appEnv: 'production',
      migrationDatabaseUrl: ownerUrl,
      publicBaseUrl: 'https://coach.example.nl',
      addressHashKey: Buffer.alloc(32, 0x22),
      mail: {
        transport: 'smtp',
        host: 'mail.example.nl',
        port: 587,
        secure: false,
        requireTls: true,
        from: 'noreply@example.nl',
      },
    });
  });

  it('reads the address key from a file', () => {
    const { ADDRESS_HASH_KEY: _value, ...env } = hostEnv;
    const path = fileHolding('host-address-key', `${keyOf(0x77)}\n`);

    expect(loadHostConfig({ ...env, ADDRESS_HASH_KEY_FILE: path }).addressHashKey).toEqual(
      Buffer.alloc(32, 0x77),
    );
  });

  it('accepts the file outbox and the development address key outside production', () => {
    const config = loadHostConfig({
      ...hostEnv,
      APP_ENV: 'test',
      MAIL_TRANSPORT: 'file',
      MAIL_OUTBOX: '/srv/outbox',
      ADDRESS_HASH_KEY: DEVELOPMENT_ADDRESS_HASH_KEY,
      PUBLIC_BASE_URL: 'http://localhost:4173',
    });

    expect(config.mail).toEqual({ transport: 'file', outbox: '/srv/outbox' });
  });

  it.each([
    ['APP_ENV is missing', { APP_ENV: undefined }, 'APP_ENV'],
    [
      'MIGRATION_DATABASE_URL is missing',
      { MIGRATION_DATABASE_URL: undefined },
      'MIGRATION_DATABASE_URL',
    ],
    [
      'MIGRATION_DATABASE_URL is not a PostgreSQL address',
      { MIGRATION_DATABASE_URL: 'https://db.internal/x' },
      'MIGRATION_DATABASE_URL',
    ],
    ['PUBLIC_BASE_URL is missing', { PUBLIC_BASE_URL: undefined }, 'PUBLIC_BASE_URL'],
    ['ADDRESS_HASH_KEY is all zeros', { ADDRESS_HASH_KEY: keyOf(0) }, 'ADDRESS_HASH_KEY'],
    ['ADDRESS_HASH_KEY is not 32 bytes', { ADDRESS_HASH_KEY: keyOf(0x22, 16) }, 'ADDRESS_HASH_KEY'],
    ['MAIL_TRANSPORT is missing', { MAIL_TRANSPORT: undefined }, 'MAIL_TRANSPORT'],
    [
      'in production, the file mail transport',
      { MAIL_TRANSPORT: 'file', MAIL_OUTBOX: '/srv/outbox' },
      'MAIL_TRANSPORT',
    ],
    [
      'in production, the development address key',
      { ADDRESS_HASH_KEY: DEVELOPMENT_ADDRESS_HASH_KEY },
      'ADDRESS_HASH_KEY',
    ],
    [
      'in production, a public address without https',
      { PUBLIC_BASE_URL: 'http://coach.example.nl' },
      'PUBLIC_BASE_URL',
    ],
    [
      'in production, the local development password in the owner address',
      {
        MIGRATION_DATABASE_URL: `postgres://herstelcoach_owner:${LOCAL_DEVELOPMENT_PASSWORD}@db.internal/herstelcoach`,
      },
      'MIGRATION_DATABASE_URL',
    ],
  ])('throws naming the setting and no value when %s', (_what, change, variable) => {
    const env = { ...hostEnv, ...change };

    const message = messageOf(() => loadHostConfig(env));

    expectNamesOnly(message, env, [variable]);
    expect(message).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
  });
});

describe('withPasswordFromFile', () => {
  const address = 'postgres://herstelcoach_app@db:5432/herstelcoach?sslmode=disable';

  it("sets the file's text, without the white space around it, as the address's password", () => {
    const file = fileHolding('password-plain', '  file-secret-0a1b\n');

    expect(withPasswordFromFile(address, file)).toBe(
      'postgres://herstelcoach_app:file-secret-0a1b@db:5432/herstelcoach?sslmode=disable',
    );
  });

  it('keeps a password holding @, :, / and % whole, and the rest of the address as it was', () => {
    const password = 'p@ss:w/rd%41?#';
    const file = fileHolding('password-marked', password);

    const result = new URL(withPasswordFromFile(address, file) ?? 'missing:');

    // A PostgreSQL client reads the password back with decodeURIComponent (pg-connection-string).
    expect(decodeURIComponent(result.password)).toBe(password);
    expect(result.username).toBe('herstelcoach_app');
    expect(result.host).toBe('db:5432');
    expect(result.pathname).toBe('/herstelcoach');
    expect(result.search).toBe('?sslmode=disable');
  });

  it.each([
    ['an empty file', () => fileHolding('password-empty', '')],
    ['a file of white space only', () => fileHolding('password-blank', ' \n\t\n')],
    ['a file that cannot be read', () => join(folder, 'no-such-password-file')],
  ])('refuses %s', (_what, file) => {
    expect(withPasswordFromFile(address, file())).toBeUndefined();
  });

  it.each([
    ['in the address', 'postgres://herstelcoach_app:other-secret@db:5432/herstelcoach'],
    ['as a query parameter', 'postgres://herstelcoach_app@db:5432/herstelcoach?password=other'],
  ])('refuses an address that already carries a password %s', (_where, url) => {
    expect(
      withPasswordFromFile(url, fileHolding('password-for-carried', 'file-secret')),
    ).toBeUndefined();
  });

  it('refuses an address that cannot be read as one', () => {
    expect(
      withPasswordFromFile('herstelcoach', fileHolding('password-bad-url', 'x')),
    ).toBeUndefined();
  });

  it.each(['postgres:///herstelcoach', 'postgres:///herstelcoach?host=/run/postgresql'])(
    'refuses the address without a host "%s", which can carry no password',
    (url) => {
      expect(
        withPasswordFromFile(url, fileHolding('password-no-host', 'file-secret')),
      ).toBeUndefined();
    },
  );
});

describe('loadConfig, on DATABASE_PASSWORD_FILE', () => {
  const bareUrl = 'postgres://herstelcoach_app@db.internal:5432/herstelcoach';
  const passwordMarker = 'MARKER-DB-PASSWORD-7c2d';

  it('returns DATABASE_URL with the password from the file', () => {
    const file = fileHolding('db-password', `${passwordMarker}\n`);

    const config = loadConfig({ ...validEnv, DATABASE_URL: bareUrl, DATABASE_PASSWORD_FILE: file });

    expect(config.databaseUrl).toBe(
      `postgres://herstelcoach_app:${passwordMarker}@db.internal:5432/herstelcoach`,
    );
  });

  it.each([
    ['an empty file', bareUrl, () => fileHolding('db-password-empty', '\n')],
    ['a file that cannot be read', bareUrl, () => join(folder, 'no-such-db-password')],
    [
      'an address that already carries a password',
      validEnv.DATABASE_URL,
      () => fileHolding('db-password-twice', passwordMarker),
    ],
  ])('refuses %s, naming the setting and not its value', (_what, url, file) => {
    const env = { ...validEnv, DATABASE_URL: url, DATABASE_PASSWORD_FILE: file() };

    const message = messageOf(() => loadConfig(env));

    expectNamesOnly(message, env, ['DATABASE_PASSWORD_FILE']);
    expect(message).not.toContain(passwordMarker);
  });

  it('refuses in production the local development password from the file', () => {
    const file = fileHolding('db-password-local', `${LOCAL_DEVELOPMENT_PASSWORD}\n`);
    const env = { ...productionEnv, DATABASE_URL: bareUrl, DATABASE_PASSWORD_FILE: file };

    const message = messageOf(() => loadConfig(env));

    expectNamesOnly(message, env, ['DATABASE_PASSWORD_FILE']);
    expect(message).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
  });

  it('accepts the local development password from the file outside production', () => {
    const file = fileHolding('db-password-local-dev', LOCAL_DEVELOPMENT_PASSWORD);

    const config = loadConfig({ ...validEnv, DATABASE_URL: bareUrl, DATABASE_PASSWORD_FILE: file });

    expect(config.databaseUrl).toContain(`:${LOCAL_DEVELOPMENT_PASSWORD}@`);
  });

  it('refuses MIGRATION_DATABASE_PASSWORD_FILE, as it refuses MIGRATION_DATABASE_URL', () => {
    const file = fileHolding('server-owner-password', passwordMarker);
    const env = { ...validEnv, MIGRATION_DATABASE_PASSWORD_FILE: file };

    const message = messageOf(() => loadConfig(env));

    expectNamesOnly(message, env, ['MIGRATION_DATABASE_PASSWORD_FILE']);
    expect(message).not.toContain(passwordMarker);
  });
});

describe('the SMTP password given as a file', () => {
  const passwordMarker = 'MARKER-SMTP-PASSWORD-31f9';
  const ownerUrl = 'postgres://herstelcoach_owner:owner-secret@db.internal:5432/herstelcoach';
  const { DATABASE_URL: _url, SECOND_STEP_KEY: _key, SECOND_STEP_KEY_ID: _id, ...shared } = smtpEnv;
  const loaders = [
    ['loadConfig', loadConfig, smtpEnv],
    ['loadHostConfig', loadHostConfig, { ...shared, MIGRATION_DATABASE_URL: ownerUrl }],
  ] as const;

  describe.each(loaders)('%s', (_name, load, baseEnv) => {
    it('reads SMTP_PASSWORD_FILE as the password beside SMTP_USER', () => {
      const file = fileHolding('smtp-password', `${passwordMarker}\n`);

      const config = load({ ...baseEnv, SMTP_USER: 'coach', SMTP_PASSWORD_FILE: file });

      expect(config.mail).toMatchObject({ auth: { user: 'coach', password: passwordMarker } });
    });

    it.each([
      [
        'SMTP_PASSWORD and SMTP_PASSWORD_FILE are both given',
        () => ({
          SMTP_USER: 'coach',
          SMTP_PASSWORD: 'mail-secret',
          SMTP_PASSWORD_FILE: fileHolding('smtp-password-both', passwordMarker),
        }),
        ['SMTP_PASSWORD', 'SMTP_PASSWORD_FILE'],
      ],
      [
        'SMTP_PASSWORD_FILE has no SMTP_USER',
        () => ({ SMTP_PASSWORD_FILE: fileHolding('smtp-password-alone', passwordMarker) }),
        ['SMTP_USER', 'SMTP_PASSWORD_FILE'],
      ],
      [
        'SMTP_PASSWORD_FILE is empty',
        () => ({
          SMTP_USER: 'coach',
          SMTP_PASSWORD_FILE: fileHolding('smtp-password-empty', ' \n'),
        }),
        ['SMTP_PASSWORD_FILE'],
      ],
      [
        'SMTP_PASSWORD_FILE cannot be read',
        () => ({ SMTP_USER: 'coach', SMTP_PASSWORD_FILE: join(folder, 'no-such-smtp-password') }),
        ['SMTP_PASSWORD_FILE'],
      ],
    ])('refuses when %s, naming the settings and no value', (_what, change, names) => {
      const env = { ...baseEnv, ...change() };

      const message = messageOf(() => load(env));

      expectNamesOnly(message, env, names);
      expect(message).not.toContain(passwordMarker);
    });
  });
});

describe('loadHostConfig, on MIGRATION_DATABASE_PASSWORD_FILE', () => {
  const bareOwnerUrl = 'postgres://herstelcoach_owner@db.internal:5432/herstelcoach';
  const passwordMarker = 'MARKER-OWNER-PASSWORD-e48a';
  const {
    DATABASE_URL: _url,
    SECOND_STEP_KEY: _key,
    SECOND_STEP_KEY_ID: _id,
    ...shared
  } = productionEnv;
  const hostEnv: Env = { ...shared, MIGRATION_DATABASE_URL: bareOwnerUrl };

  it('returns MIGRATION_DATABASE_URL with the password from the file', () => {
    const file = fileHolding('owner-password', `${passwordMarker}\n`);

    const config = loadHostConfig({ ...hostEnv, MIGRATION_DATABASE_PASSWORD_FILE: file });

    expect(config.migrationDatabaseUrl).toBe(
      `postgres://herstelcoach_owner:${passwordMarker}@db.internal:5432/herstelcoach`,
    );
  });

  it.each([
    ['an empty file', bareOwnerUrl, () => fileHolding('owner-password-empty', '')],
    ['a file that cannot be read', bareOwnerUrl, () => join(folder, 'no-such-owner-password')],
    [
      'an address that already carries a password',
      'postgres://herstelcoach_owner:owner-secret@db.internal:5432/herstelcoach',
      () => fileHolding('owner-password-twice', passwordMarker),
    ],
  ])('refuses %s, naming the setting and not its value', (_what, url, file) => {
    const env = {
      ...hostEnv,
      MIGRATION_DATABASE_URL: url,
      MIGRATION_DATABASE_PASSWORD_FILE: file(),
    };

    const message = messageOf(() => loadHostConfig(env));

    expectNamesOnly(message, env, ['MIGRATION_DATABASE_PASSWORD_FILE']);
    expect(message).not.toContain(passwordMarker);
  });

  it('refuses in production the local development password from the file', () => {
    const file = fileHolding('owner-password-local', LOCAL_DEVELOPMENT_PASSWORD);
    const env = { ...hostEnv, MIGRATION_DATABASE_PASSWORD_FILE: file };

    const message = messageOf(() => loadHostConfig(env));

    expectNamesOnly(message, env, ['MIGRATION_DATABASE_PASSWORD_FILE']);
    expect(message).not.toContain(LOCAL_DEVELOPMENT_PASSWORD);
  });
});

describe("production refuses the example's .invalid addresses", () => {
  const ownerUrl = 'postgres://herstelcoach_owner:owner-secret@db.internal:5432/herstelcoach';
  const {
    DATABASE_URL: _url,
    SECOND_STEP_KEY: _key,
    SECOND_STEP_KEY_ID: _id,
    ...shared
  } = productionEnv;
  const loaders = [
    ['loadConfig', loadConfig, productionEnv],
    ['loadHostConfig', loadHostConfig, { ...shared, MIGRATION_DATABASE_URL: ownerUrl }],
  ] as const;
  const placeholders = {
    PUBLIC_BASE_URL: 'https://app.example.invalid',
    SMTP_HOST: 'smtp.example.invalid',
    MAIL_FROM: 'herstelcoach@example.invalid',
  };

  describe.each(loaders)('%s', (_name, load, baseEnv) => {
    it.each([
      ['PUBLIC_BASE_URL', 'https://app.example.invalid'],
      ['PUBLIC_BASE_URL', 'https://APP.EXAMPLE.INVALID'],
      ['PUBLIC_BASE_URL', 'https://invalid'],
      ['SMTP_HOST', 'smtp.example.invalid'],
      ['SMTP_HOST', 'SMTP.Example.Invalid.'],
      ['SMTP_HOST', 'smtp.example.invalid..'],
      ['SMTP_HOST', ' smtp.example.invalid '],
      ['MAIL_FROM', 'herstelcoach@example.invalid'],
      ['MAIL_FROM', 'herstelcoach@Example.INVALID'],
    ])('refuses %s "%s", naming the setting and not its value', (name, value) => {
      const env = { ...baseEnv, [name]: value };

      const message = messageOf(() => load(env));

      expectNamesOnly(message, env, [name]);
      expect(message.toLowerCase()).not.toContain('example.invalid');
    });

    it('names all three settings when all three hold placeholders', () => {
      const env = { ...baseEnv, ...placeholders };

      const message = messageOf(() => load(env));

      expectNamesOnly(message, env, ['PUBLIC_BASE_URL', 'SMTP_HOST', 'MAIL_FROM']);
    });

    it('accepts an address that only mentions invalid outside the reserved domain', () => {
      const config = load({
        ...baseEnv,
        PUBLIC_BASE_URL: 'https://invalid.example.nl',
        SMTP_HOST: 'invalid-mail.example.nl',
        MAIL_FROM: 'invalid@example.nl',
      });

      expect(config.publicBaseUrl).toBe('https://invalid.example.nl');
    });

    it.each(['development', 'test'])('accepts the placeholders with APP_ENV "%s"', (appEnv) => {
      const config = load({ ...baseEnv, ...placeholders, APP_ENV: appEnv });

      expect(config.publicBaseUrl).toBe('https://app.example.invalid');
      expect(config.mail).toMatchObject({
        host: 'smtp.example.invalid',
        from: 'herstelcoach@example.invalid',
      });
    });
  });
});
