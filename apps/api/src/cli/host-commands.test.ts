import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectOutput } from '../../test-support/command-output.ts';
import { E2E_APP_ENV, localServerSettings } from '../../test-support/local-settings.ts';
import { neverAnsweringListener } from '../../test-support/test-servers.ts';
import { runHostCommand } from './host-commands.ts';

const usage = [
  'Usage: pnpm cli setup --org <name> --name <name> --email <address> --role <physio|strength_trainer|technique_analyst> --language <nl|en>',
  'Usage: pnpm cli owner-recovery [--email <address>]',
];

const entry = join(import.meta.dirname, 'host-commands.ts');
const throwOnSignal = pathToFileURL(
  join(import.meta.dirname, '..', '..', 'test-support', 'throw-on-signal.preload.ts'),
).href;

describe('runHostCommand', () => {
  it.each([
    ['no word', []],
    ['an unknown word', ['migrate']],
    ['a word in capitals', ['SETUP']],
    ['an option in place of the word', ['--email', 'marker@example.test']],
  ])('prints the two commands and exits with 2 for %s, reading no setting', async (_what, argv) => {
    const output = collectOutput();

    const status = await runHostCommand(argv, {}, output);

    expect(status).toBe(2);
    expect(output.out).toEqual([]);
    expect(output.err).toEqual(usage);
  });

  it.each([
    ['setup', usage[0]],
    ['owner-recovery', usage[1]],
  ])('hands the rest of the call to %s, which judges it', async (word, line) => {
    const output = collectOutput();

    const status = await runHostCommand([word, '--unknown'], {}, output);

    expect(status).toBe(2);
    expect(output.err).toEqual([line]);
  });
});

describe('the entry file, started as a process', () => {
  it('exits with 2 and prints the two commands for an unknown word, and nothing to the standard output', () => {
    const result = spawnSync(process.execPath, [entry, 'unknown'], {
      env: {},
      encoding: 'utf8',
    });

    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(`${usage.join('\n')}\n`);
  });

  it('exits with 1 and names the missing setting for a right call without settings', () => {
    const result = spawnSync(process.execPath, [entry, 'owner-recovery'], {
      env: {},
      encoding: 'utf8',
    });

    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('MIGRATION_DATABASE_URL');
  });
});

describe('the entry file, when an error is thrown where nothing catches it', () => {
  it.each([
    ['thrown', 'exception'],
    ['rejected', 'rejection'],
  ])(
    'prints the class of an error that is %s, never its message, and exits with 1',
    async (_how, how) => {
      const marker = `MARKER-UNCAUGHT-${how}-3d9e`;
      let connected = (): void => {};
      const reached = new Promise<void>((resolve) => {
        connected = resolve;
      });
      // A database that takes the connection and never answers: the command waits on it.
      const database = await neverAnsweringListener(connected);
      // The real entry file, with a preload that throws when it is signalled.
      const child = spawn(process.execPath, ['--import', throwOnSignal, entry, 'owner-recovery'], {
        env: {
          APP_ENV: E2E_APP_ENV,
          MIGRATION_DATABASE_URL: database.url,
          PUBLIC_BASE_URL: 'http://localhost:5173',
          ...localServerSettings(join(tmpdir(), 'not-used')),
          THROW_ON_SIGNAL: how,
          THROW_MARKER: marker,
        },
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
      const exited = new Promise<number | null>((resolve) => {
        child.on('close', resolve);
      });
      try {
        await Promise.race([reached, exited]);
        child.kill('SIGUSR2');

        expect(await exited).toBe(1);
      } finally {
        child.kill();
        await database.close();
      }
      expect(stderr).toBe('Failed with MarkerCarryingError.\n');
      expect(stdout).toBe('');
      expect(stdout + stderr).not.toContain(marker);
    },
  );
});
