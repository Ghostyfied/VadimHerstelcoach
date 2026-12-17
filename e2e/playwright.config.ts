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
} from '@herstelcoach/api/test-support/local-settings.ts';
import { defineConfig } from '@playwright/test';
import { BUILD_ENVIRONMENT_MARKERS } from './build-markers.ts';

const apiPort = e2eApiPort(process.env);
const webOrigin = E2E_WEB_ORIGIN;
const webPort = new URL(webOrigin).port;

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

const firstRun = 'first-run.spec.ts';
const desktop = { viewport: { width: 1280, height: 800 }, locale: 'en-GB' };

const node = process.execPath;
// Vite's entry file, run by this Node.js from the web app's folder: the emptied environment has
// no PATH through which to find a `vite` command.
const vite = 'node_modules/vite/bin/vite.js';

export default defineConfig({
  testDir: '.',
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  use: { baseURL: webOrigin, browserName: 'chromium' },
  // The owner's first run needs a database with no organisation in it, so it runs alone and before
  // every other test; when it fails, Playwright runs none of the others.
  projects: [
    { name: 'first-run', testMatch: firstRun, use: desktop },
    {
      name: 'phone',
      testIgnore: firstRun,
      dependencies: ['first-run'],
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: 'nl-NL',
      },
    },
    { name: 'desktop', testIgnore: firstRun, dependencies: ['first-run'], use: desktop },
  ],
  webServer: [
    {
      name: 'api',
      command: [
        withOnly({ LOCAL_DATABASE_PORT: String(localDatabasePort(process.env)) }, [
          node,
          'prepare-database.ts',
        ]),
        withOnly(
          {
            APP_ENV: E2E_APP_ENV,
            DATABASE_URL: localDatabaseUrl(APPLICATION_ROLE, E2E_DATABASE, process.env),
            PUBLIC_BASE_URL: webOrigin,
            HOST: LOCAL_HOST,
            PORT: String(apiPort),
            ...localServerSettings(E2E_OUTBOX),
            // The paths of ffmpeg and ffprobe are the machine's, from the shell.
            ...localVideoSettings(E2E_VIDEO_DIR, process.env),
          },
          [node, '../apps/api/src/server.ts'],
        ),
      ].join(' && '),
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
        withOnly({ PORT: String(apiPort) }, [node, vite, 'preview', '--port', webPort]),
      ].join(' && '),
      url: `${webOrigin}/`,
      reuseExistingServer: false,
      timeout: 120_000,
      stderr: 'pipe',
    },
  ],
});
