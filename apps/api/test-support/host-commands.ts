import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { workerOwnerUrl } from './databases.ts';
import { E2E_APP_ENV, localServerSettings } from './local-settings.ts';

/** The entry file the root `cli` script names. */
export const hostCommandsEntry = join(import.meta.dirname, '..', 'src', 'cli', 'host-commands.ts');

export const commandPublicBaseUrl = 'http://localhost:5173';

/** What a finished command left: its exit status and its two output streams, whole. */
export type CommandRun = {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
};

/**
 * The settings a host command runs with against this worker's database: the owner role's address,
 * the local address key, and emails written to `outbox`.
 */
export function commandSettings(outbox: string): Record<string, string> {
  return {
    APP_ENV: E2E_APP_ENV,
    MIGRATION_DATABASE_URL: workerOwnerUrl(),
    PUBLIC_BASE_URL: commandPublicBaseUrl,
    ...localServerSettings(outbox),
  };
}

/**
 * Runs the entry file with `node`, on the project's Node.js, as `pnpm cli` would, with only the
 * settings given, and resolves once the process has ended and its output is read.
 */
export function runCommand(
  args: readonly string[],
  env: Record<string, string>,
): Promise<CommandRun> {
  const child = spawn(process.execPath, [hostCommandsEntry, ...args], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk;
  });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}
