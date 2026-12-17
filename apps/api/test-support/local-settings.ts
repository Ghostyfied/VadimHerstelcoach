import { join } from 'node:path';
import { z } from 'zod';
import {
  DEVELOPMENT_ADDRESS_HASH_KEY,
  DEVELOPMENT_SECOND_STEP_KEY,
  LOCAL_DEVELOPMENT_PASSWORD,
} from '../src/config.ts';
import { applicationRole } from '../src/db/schema.ts';

// The fixed names of a developer's machine. These passwords guard only local test data.
export const LOCAL_HOST = '127.0.0.1';
export const DEFAULT_LOCAL_PORT = 5432;
export const DEFAULT_E2E_API_PORT = 3100;
/**
 * Where the browser tests open the web app, which their server and the setup command they run
 * also build their links from.
 */
export const E2E_WEB_ORIGIN = 'http://localhost:4173';
export const OWNER_ROLE = 'herstelcoach_owner';
export const APPLICATION_ROLE = applicationRole.name;
export const LOCAL_PASSWORD = LOCAL_DEVELOPMENT_PASSWORD;
export const WORKER_DATABASES: readonly string[] = [
  'herstelcoach_test_1',
  'herstelcoach_test_2',
  'herstelcoach_test_3',
  'herstelcoach_test_4',
];
export const E2E_DATABASE = 'herstelcoach_e2e';
export const DEV_DATABASE = 'herstelcoach_dev';
/** The backup test's two databases: the one it backs up, and the one it restores into. */
export const BACKUP_SOURCE_DATABASE = 'herstelcoach_backup_source';
export const BACKUP_TARGET_DATABASE = 'herstelcoach_backup_target';
/** Roles that cannot log in, each differing from the hosted roles in one way, for the restore's refusals. */
export const CHECK_NOLOGIN_ROLE = 'herstelcoach_check_nologin';
/** A member of `CHECK_NOLOGIN_ROLE`. */
export const CHECK_MEMBER_ROLE = 'herstelcoach_check_member';
/** A role with a role-level setting. */
export const CHECK_SETTING_ROLE = 'herstelcoach_check_setting';

// The keys of a developer's machine. Like the password, they guard only local test data.
export const LOCAL_SECOND_STEP_KEY = DEVELOPMENT_SECOND_STEP_KEY;
export const LOCAL_ADDRESS_HASH_KEY = DEVELOPMENT_ADDRESS_HASH_KEY;
export const LOCAL_SECOND_STEP_KEY_ID = 'local-1';
export const DEV_APP_ENV = 'development';
export const E2E_APP_ENV = 'test';
/** Where the development server writes its emails: relative to `apps/api`, where it runs. */
export const DEV_OUTBOX = '.outbox';
/** Where the server of the browser tests writes its emails. */
export const E2E_OUTBOX = join(import.meta.dirname, '..', '..', '..', 'e2e', '.outbox');
/** The video directory of the server of the browser tests, made empty before it starts. */
export const E2E_VIDEO_DIR = join(import.meta.dirname, '..', '..', '..', 'e2e', '.videos');

/** The settings every local server shares: the local keys, and emails written to `outbox`. */
export function localServerSettings(outbox: string): Record<string, string> {
  return {
    SECOND_STEP_KEY: LOCAL_SECOND_STEP_KEY,
    SECOND_STEP_KEY_ID: LOCAL_SECOND_STEP_KEY_ID,
    ADDRESS_HASH_KEY: LOCAL_ADDRESS_HASH_KEY,
    MAIL_TRANSPORT: 'file',
    MAIL_OUTBOX: outbox,
  };
}

export type Environment = Readonly<Record<string, string | undefined>>;

export type VideoSettings = {
  readonly VIDEO_DIR: string;
  readonly FFMPEG_PATH: string;
  readonly FFPROBE_PATH: string;
};

/**
 * The video settings of a server the tests start: `videoDir`, and the paths of ffmpeg and ffprobe
 * from `FFMPEG_PATH` and `FFPROBE_PATH` of `env`, which differ per machine and so are written in
 * no file of the repository. Throws, naming the one that is not set, when either is not.
 */
export function localVideoSettings(videoDir: string, env: Environment): VideoSettings {
  const program = (name: string): string => {
    const path = env[name];
    if (path === undefined || path === '') {
      throw new Error(
        `${name} is not set. The tests start the server, which needs ffmpeg and ffprobe: install ` +
          'them and set FFMPEG_PATH and FFPROBE_PATH, as the README says ("Install the tools").',
      );
    }
    return path;
  };
  return {
    VIDEO_DIR: videoDir,
    FFMPEG_PATH: program('FFMPEG_PATH'),
    FFPROBE_PATH: program('FFPROBE_PATH'),
  };
}

const portSchema = z
  .string()
  .regex(/^[0-9]{1,5}$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(65535));

function portSetting(env: Environment, name: string, fallback: number): number {
  const value = env[name];
  if (value === undefined) {
    return fallback;
  }
  const result = portSchema.safeParse(value);
  if (!result.success) {
    throw new Error(`${name} must be a port number from 1 to 65535.`);
  }
  return result.data;
}

/**
 * The port of the project's own PostgreSQL. Not `PGPORT`: that is every database client's
 * setting, and would also move the developer's other tools to this database.
 */
export function localDatabasePort(env: Environment): number {
  return portSetting(env, 'LOCAL_DATABASE_PORT', DEFAULT_LOCAL_PORT);
}

/** The port of the server the browser tests start, for a machine where the default is taken. */
export function e2eApiPort(env: Environment): number {
  return portSetting(env, 'LOCAL_E2E_API_PORT', DEFAULT_E2E_API_PORT);
}

export function localDatabaseUrl(role: string, database: string, env: Environment): string {
  const password = encodeURIComponent(LOCAL_PASSWORD);
  return `postgres://${role}:${password}@${LOCAL_HOST}:${localDatabasePort(env)}/${database}`;
}
