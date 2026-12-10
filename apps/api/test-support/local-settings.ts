import { z } from 'zod';
import { LOCAL_DEVELOPMENT_PASSWORD } from '../src/config.ts';
import { applicationRole } from '../src/db/schema.ts';

// The fixed names of a developer's machine. These passwords guard only local test data.
export const LOCAL_HOST = '127.0.0.1';
export const DEFAULT_LOCAL_PORT = 5432;
export const DEFAULT_E2E_API_PORT = 3100;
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

export type Environment = Readonly<Record<string, string | undefined>>;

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
