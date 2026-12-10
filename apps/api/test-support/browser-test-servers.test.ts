import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  APPLICATION_ROLE,
  E2E_DATABASE,
  e2eApiPort,
  LOCAL_HOST,
  localDatabasePort,
  localDatabaseUrl,
} from './local-settings.ts';

// Settings a developer's shell may hold, none of which a server of the browser tests may receive.
const POISONED = {
  DATABASE_URL: 'postgres://poisoned-role:poisoned-password@poisoned-host.invalid:1/poisoned_db',
  HOST: 'poisoned-host.invalid',
  PUBLIC_BASE_URL: 'https://poisoned-public-base-url.invalid',
  MIGRATION_DATABASE_URL: 'postgres://poisoned-owner:poisoned-password@poisoned-host.invalid:1/x',
} as const;

type WebServer = { name?: string; command: string; reuseExistingServer?: boolean };

const configPath = join(import.meta.dirname, '..', '..', '..', 'e2e', 'playwright.config.ts');

let webServers: WebServer[] = [];

beforeAll(async () => {
  for (const [name, value] of Object.entries(POISONED)) {
    vi.stubEnv(name, value);
  }
  // Loaded by its path: the configuration belongs to the browser tests' package.
  const config = (await import(configPath)).default as { webServer: WebServer[] };
  webServers = config.webServer;
});

afterAll(() => {
  vi.unstubAllEnvs();
});

function server(name: string): WebServer {
  const found = webServers.find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`No web server named ${name}.`);
  }
  return found;
}

/** The words of a shell command, as the shell reads them. */
function wordsOf(command: string): string[] {
  const listed = spawnSync('/bin/sh', ['-c', `set -- ${command}; printf '%s\\0' "$@"`], {
    encoding: 'utf8',
    env: {},
  });
  return listed.stdout.split('\0').slice(0, -1);
}

type Step = {
  /** The variables the step names in its own command. */
  named: Record<string, string>;
  /** The environment the step's program would be given, run from this poisoned process. */
  given: Record<string, string>;
  program: string[];
};

function settingsIn(lines: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    lines.map((line) => {
      const at = line.indexOf('=');
      return [line.slice(0, at), line.slice(at + 1)];
    }),
  );
}

/** One step of a server's command: what it names, and what its program would really receive. */
function stepOf(command: string): Step {
  const [launcher = '', ...rest] = wordsOf(command);
  const programAt = rest.indexOf(process.execPath);
  expect(programAt, command).toBeGreaterThanOrEqual(0);
  const prefix = rest.slice(0, programAt);
  // The step without its program: the launcher then prints the environment it built.
  const printed = spawnSync(launcher, prefix, { encoding: 'utf8', env: process.env });
  return {
    named: settingsIn(prefix.filter((word) => word.includes('='))),
    given: settingsIn(printed.stdout.split('\n').filter((line) => line !== '')),
    program: rest.slice(programAt + 1),
  };
}

function stepsOf(name: string): Step[] {
  return server(name).command.split(' && ').map(stepOf);
}

describe('the servers of the browser tests', () => {
  it('are the API and the web app, neither reusing a server that already runs', () => {
    expect(webServers.map((candidate) => candidate.name)).toEqual(['api', 'web']);
    for (const candidate of webServers) {
      expect(candidate.reuseExistingServer, candidate.name).toBe(false);
    }
  });

  it.each(['api', 'web'])(
    'give each step of %s only the settings its command names, and nothing from the shell',
    (name) => {
      const steps = stepsOf(name);

      expect(steps).toHaveLength(2);
      for (const step of steps) {
        expect(step.given).toEqual(step.named);
        for (const value of Object.values(POISONED)) {
          expect(Object.values(step.given)).not.toContain(value);
        }
      }
      for (const value of Object.values(POISONED)) {
        expect(server(name).command).not.toContain(value);
      }
    },
  );

  it("prepare the database with its port only, then start the server's own program", () => {
    const [prepare, serve] = stepsOf('api');

    expect(prepare?.program).toEqual(['prepare-database.ts']);
    expect(prepare?.given).toEqual({ LOCAL_DATABASE_PORT: String(localDatabasePort(process.env)) });
    expect(serve?.program).toEqual(['../apps/api/src/server.ts']);
    expect(serve?.given).toEqual({
      DATABASE_URL: localDatabaseUrl(APPLICATION_ROLE, E2E_DATABASE, process.env),
      PUBLIC_BASE_URL: 'http://localhost:4173',
      HOST: LOCAL_HOST,
      PORT: String(e2eApiPort(process.env)),
    });
  });
});
