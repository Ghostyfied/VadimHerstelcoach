import {
  APPLICATION_ROLE,
  E2E_DATABASE,
  e2eApiPort,
  LOCAL_HOST,
  localDatabasePort,
  localDatabaseUrl,
} from '@herstelcoach/api/test-support/local-settings.ts';
import { defineConfig } from '@playwright/test';

const apiPort = e2eApiPort(process.env);
const webPort = 4173;
const webOrigin = `http://localhost:${webPort}`;

/**
 * Recognisable values of the server's settings, given to the web app's build, which the built
 * files must not contain.
 */
export const BUILD_ENVIRONMENT_MARKERS = {
  DATABASE_URL: 'postgres://marker-role:marker-password@marker-host.invalid:1/marker_database',
  PUBLIC_BASE_URL: 'https://marker-public-base-url.invalid',
} as const;

function quoted(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

/**
 * A shell command that runs `program` with exactly `environment`: Playwright hands a server its
 * own environment, the developer's shell included, so the command starts from an empty one.
 */
function withOnly(environment: Record<string, string>, program: readonly string[]): string {
  const settings = Object.entries(environment).map(([name, value]) => `${name}=${value}`);
  return ['/usr/bin/env', '-i', ...settings, ...program].map(quoted).join(' ');
}

const node = process.execPath;
const vite = 'node_modules/vite/bin/vite.js';

export default defineConfig({
  testDir: '.',
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  use: { baseURL: webOrigin, browserName: 'chromium' },
  projects: [
    {
      name: 'phone',
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: 'nl-NL',
      },
    },
    {
      name: 'desktop',
      use: { viewport: { width: 1280, height: 800 }, locale: 'en-GB' },
    },
  ],
  webServer: [
    {
      name: 'api',
      command: withOnly(
        {
          DATABASE_URL: localDatabaseUrl(APPLICATION_ROLE, E2E_DATABASE, process.env),
          PUBLIC_BASE_URL: webOrigin,
          HOST: LOCAL_HOST,
          PORT: String(apiPort),
          // start-api.ts reaches the database as the owner role from the local settings too.
          LOCAL_DATABASE_PORT: String(localDatabasePort(process.env)),
        },
        [node, 'start-api.ts'],
      ),
      url: `http://${LOCAL_HOST}:${apiPort}/api/health`,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      stderr: 'pipe',
    },
    {
      name: 'web',
      cwd: '../apps/web',
      command: [
        withOnly(BUILD_ENVIRONMENT_MARKERS, [node, vite, 'build']),
        withOnly({ PORT: String(apiPort) }, [node, vite, 'preview', '--port', String(webPort)]),
      ].join(' && '),
      url: `${webOrigin}/`,
      reuseExistingServer: false,
      timeout: 120_000,
      stderr: 'pipe',
    },
  ],
});
