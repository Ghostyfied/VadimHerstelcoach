import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  APPLICATION_ROLE,
  E2E_APP_ENV,
  E2E_DATABASE,
  E2E_OUTBOX,
  E2E_VIDEO_DIR,
  E2E_WEB_ORIGIN,
  e2eApiPort,
  LOCAL_HOST,
  localDatabasePort,
  localDatabaseUrl,
  localServerSettings,
  localVideoSettings,
  OWNER_ROLE,
} from './local-settings.ts';

// Settings a developer's shell may hold, none of which a server of the browser tests may receive.
const POISONED = {
  DATABASE_URL: 'postgres://poisoned-role:poisoned-password@poisoned-host.invalid:1/poisoned_db',
  HOST: 'poisoned-host.invalid',
  PUBLIC_BASE_URL: 'https://poisoned-public-base-url.invalid',
  MIGRATION_DATABASE_URL: 'postgres://poisoned-owner:poisoned-password@poisoned-host.invalid:1/x',
  APP_ENV: 'poisoned-app-env',
  SECOND_STEP_KEY: 'poisoned-second-step-key',
  ADDRESS_HASH_KEY: 'poisoned-address-hash-key',
  MAIL_TRANSPORT: 'poisoned-mail-transport',
  MAIL_OUTBOX: '/poisoned-outbox',
} as const;

// The paths of the two programs, which the server of the browser tests takes from the shell.
const PROGRAMS = {
  FFMPEG_PATH: '/opt/browser-test/ffmpeg',
  FFPROBE_PATH: '/opt/browser-test/ffprobe',
} as const;

type WebServer = { name?: string; command: string; reuseExistingServer?: boolean };
type Project = {
  name?: string;
  testMatch?: unknown;
  testIgnore?: unknown;
  dependencies?: string[];
  use?: Record<string, unknown>;
};

const e2eFolder = join(import.meta.dirname, '..', '..', '..', 'e2e');

let webServers: WebServer[] = [];
let projects: Project[] = [];
let baseURL: unknown;
let buildMarkers: Record<string, string> = {};
let setupCommandSettings: (env: Record<string, string | undefined>) => Record<string, string>;

beforeAll(async () => {
  for (const [name, value] of Object.entries({ ...POISONED, ...PROGRAMS })) {
    vi.stubEnv(name, value);
  }
  // Loaded by their paths: the configuration and the markers belong to the browser tests' package.
  const config = (await import(join(e2eFolder, 'playwright.config.ts'))).default as {
    webServer: WebServer[];
    projects: Project[];
    use: { baseURL?: unknown };
  };
  webServers = config.webServer;
  projects = config.projects;
  baseURL = config.use.baseURL;
  const runner = (await import(join(e2eFolder, 'run-cli.ts'))) as {
    setupCommandSettings: typeof setupCommandSettings;
  };
  setupCommandSettings = runner.setupCommandSettings;
  const markers = (await import(join(e2eFolder, 'build-markers.ts'))) as {
    BUILD_ENVIRONMENT_MARKERS: Record<string, string>;
  };
  buildMarkers = markers.BUILD_ENVIRONMENT_MARKERS;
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
  expect(launcher, command).toBe('/usr/bin/env');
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

/**
 * The step receives exactly `expected`. The names are compared first, so that a step handed the
 * shell's environment fails on a list of names and never prints the shell's values.
 */
function expectGiven(step: Step | undefined, expected: Record<string, string>): void {
  const given = step?.given ?? {};
  expect(Object.keys(given).sort()).toEqual(Object.keys(expected).sort());
  expect(given).toEqual(expected);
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
        expectGiven(step, step.named);
        for (const value of Object.values(POISONED)) {
          expect(Object.values(step.given)).not.toContain(value);
        }
      }
      for (const value of Object.values(POISONED)) {
        expect(server(name).command).not.toContain(value);
      }
    },
  );

  it("prepare the database with its port only, then start the server's own program with the video folder of the browser tests and the shell's two programs", () => {
    const [prepare, serve] = stepsOf('api');

    expect(prepare?.program).toEqual(['prepare-database.ts']);
    expectGiven(prepare, { LOCAL_DATABASE_PORT: String(localDatabasePort(process.env)) });
    expect(serve?.program).toEqual(['../apps/api/src/server.ts']);
    expectGiven(serve, {
      APP_ENV: E2E_APP_ENV,
      DATABASE_URL: localDatabaseUrl(APPLICATION_ROLE, E2E_DATABASE, process.env),
      PUBLIC_BASE_URL: E2E_WEB_ORIGIN,
      HOST: LOCAL_HOST,
      PORT: String(e2eApiPort(process.env)),
      ...localServerSettings(E2E_OUTBOX),
      ...localVideoSettings(E2E_VIDEO_DIR, PROGRAMS),
    });
  });

  it("build the web app with the server's settings as markers, then preview it with the port only", () => {
    const [build, preview] = stepsOf('web');

    expect(Object.keys(buildMarkers).length).toBeGreaterThan(0);
    expectGiven(build, buildMarkers);
    expectGiven(preview, { PORT: String(e2eApiPort(process.env)) });
  });
});

function project(name: string): Project {
  const found = projects.find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`No project named ${name}.`);
  }
  return found;
}

describe('the projects of the browser tests', () => {
  it('are the first run, then the phone and the desktop', () => {
    expect(projects.map((candidate) => candidate.name)).toEqual(['first-run', 'phone', 'desktop']);
  });

  it("run the first run's file alone, with the desktop's settings", () => {
    const firstRun = project('first-run');

    expect(firstRun.testMatch).toBe('first-run.spec.ts');
    expect(firstRun.testIgnore).toBeUndefined();
    expect(firstRun.dependencies ?? []).toEqual([]);
    expect(firstRun.use).toEqual(project('desktop').use);
  });

  it.each(['phone', 'desktop'])(
    "leave the first run's file out of %s, which runs only once the first run has passed",
    (name) => {
      expect(project(name).testIgnore).toBe('first-run.spec.ts');
      expect(project(name).testMatch).toBeUndefined();
      expect(project(name).dependencies).toEqual(['first-run']);
    },
  );
});

describe('the setup command the first run runs', () => {
  it("is given the owner role's address of the browser-test database, the server's outbox and keys, and the address the tests open the web app at", () => {
    const [, serve] = stepsOf('api');

    expectGiven(
      { named: {}, given: setupCommandSettings(process.env), program: [] },
      {
        APP_ENV: E2E_APP_ENV,
        MIGRATION_DATABASE_URL: localDatabaseUrl(OWNER_ROLE, E2E_DATABASE, process.env),
        PUBLIC_BASE_URL: E2E_WEB_ORIGIN,
        ...localServerSettings(E2E_OUTBOX),
      },
    );
    expect(setupCommandSettings(process.env).PUBLIC_BASE_URL).toBe(serve?.named.PUBLIC_BASE_URL);
    expect(setupCommandSettings(process.env).PUBLIC_BASE_URL).toBe(baseURL);
  });

  it('takes nothing else from the shell', () => {
    const given = Object.values(setupCommandSettings(process.env));

    for (const value of Object.values(POISONED)) {
      expect(given).not.toContain(value);
    }
  });
});
