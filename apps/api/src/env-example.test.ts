import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  APPLICATION_ROLE,
  DEV_APP_ENV,
  DEV_DATABASE,
  DEV_OUTBOX,
  localDatabaseUrl,
  localServerSettings,
  OWNER_ROLE,
} from '../test-support/local-settings.ts';
import { loadConfig } from './config.ts';

// Read with Node.js's own parser, the one `node --env-file` uses to load the copied `.env`.
const text = readFileSync(join(import.meta.dirname, '..', '..', '..', '.env.example'), 'utf8');
const settings = parseEnv(text);

describe('.env.example', () => {
  it("holds the server's settings and nothing else", () => {
    expect(Object.keys(settings).sort()).toEqual([
      'ADDRESS_HASH_KEY',
      'APP_ENV',
      'DATABASE_URL',
      'FFMPEG_PATH',
      'FFPROBE_PATH',
      'MAIL_OUTBOX',
      'MAIL_TRANSPORT',
      'PORT',
      'PUBLIC_BASE_URL',
      'SECOND_STEP_KEY',
      'SECOND_STEP_KEY_ID',
      'VIDEO_DIR',
    ]);
  });

  it("parses with loadConfig, as a development server, with Ubuntu's ffmpeg and ffprobe", () => {
    const config = loadConfig(settings);

    expect(config.appEnv).toBe('development');
    expect(config.publicBaseUrl).toBe('http://localhost:5173');
    expect(config.port).toBe(3000);
    expect(config.mail).toEqual({ transport: 'file', outbox: '.outbox' });
    expect(config.video).toEqual({
      dir: '/var/tmp/herstelcoach-videos',
      ffmpegPath: '/usr/bin/ffmpeg',
      ffprobePath: '/usr/bin/ffprobe',
    });
  });

  it("names the application role on the development database, at local-settings.ts's default port", () => {
    expect(settings.DATABASE_URL).toBe(localDatabaseUrl(APPLICATION_ROLE, DEV_DATABASE, {}));
  });

  it("names the web app's development address and the server's port", () => {
    expect(settings.PUBLIC_BASE_URL).toBe('http://localhost:5173');
    expect(settings.PORT).toBe('3000');
  });

  it("names local-settings.ts's development mode, keys and outbox", () => {
    expect(settings.APP_ENV).toBe(DEV_APP_ENV);
    expect(settings).toMatchObject(localServerSettings(DEV_OUTBOX));
  });

  it("does not name the owner role's address", () => {
    expect(text).not.toContain('MIGRATION_DATABASE_URL');
    expect(text).not.toContain(OWNER_ROLE);
  });
});
