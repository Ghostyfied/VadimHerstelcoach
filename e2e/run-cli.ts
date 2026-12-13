import { type CommandRun, runCommand } from '@herstelcoach/api/test-support/host-commands.ts';
import {
  E2E_APP_ENV,
  E2E_DATABASE,
  E2E_OUTBOX,
  E2E_WEB_ORIGIN,
  type Environment,
  localDatabaseUrl,
  localServerSettings,
  OWNER_ROLE,
} from '@herstelcoach/api/test-support/local-settings.ts';

/**
 * Every setting the setup command runs with for the browser tests, and nothing from the shell but
 * the database's port: the owner role's address of the browser-test database, the server's outbox
 * and keys, and as the public address the one at which the browser tests open the web app, so that
 * the invitation's link leads to it. Not `pnpm cli`, which fills what it is not given from a
 * developer's `.env`.
 */
export function setupCommandSettings(env: Environment): Record<string, string> {
  return {
    APP_ENV: E2E_APP_ENV,
    MIGRATION_DATABASE_URL: localDatabaseUrl(OWNER_ROLE, E2E_DATABASE, env),
    PUBLIC_BASE_URL: E2E_WEB_ORIGIN,
    ...localServerSettings(E2E_OUTBOX),
  };
}

/** Runs the setup command with `args` against the browser-test database, and what it left. */
export function runSetupCommand(args: readonly string[]): Promise<CommandRun> {
  return runCommand(['setup', ...args], setupCommandSettings(process.env));
}
