import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectOutput } from '../../test-support/command-output.ts';
import { runHostCommand } from './host-commands.ts';

const usage = [
  'Usage: pnpm cli setup --org <name> --name <name> --email <address> --role <physio|strength_trainer|technique_analyst> --language <nl|en>',
  'Usage: pnpm cli owner-recovery [--email <address>]',
];

const entry = join(import.meta.dirname, 'host-commands.ts');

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

describe('the host commands, read as text', () => {
  const files = ['host-commands.ts', 'setup.ts', 'owner-recovery.ts', 'command-io.ts'];
  // What the commands may import from the server's source: the host service, which reaches the
  // database through the data files it calls; the context and the pool it runs on; the settings,
  // the mailer they choose, the clock, the log's helpers and the error classes; and each other.
  const allowed = new Set([
    '../accounts/host.service.ts',
    '../db/host-context.ts',
    '../db/owner-pool.ts',
    '../config.ts',
    '../mail/mailer.ts',
    '../clock.ts',
    '../log.ts',
    '../errors.ts',
    './setup.ts',
    './owner-recovery.ts',
    './command-io.ts',
  ]);

  it.each(files)(
    '%s imports nothing of the server beyond that, and no database library',
    (name) => {
      const text = readFileSync(join(import.meta.dirname, name), 'utf8');
      const imported = [...text.matchAll(/\bfrom\s+'([^']+)'/g)].map((match) => match[1] ?? '');

      expect(imported.filter((module) => module.startsWith('.') && !allowed.has(module))).toEqual(
        [],
      );
      expect(imported.filter((module) => /^(?:pg|drizzle-orm)(?:\/|$)/.test(module))).toEqual([]);
      expect(text).not.toMatch(/\bsql`|\.query\(|\.tx\b/);
    },
  );

  it('the commands open the host context and hand it to the host service, which alone holds the steps', () => {
    for (const [name, service] of [
      ['setup.ts', 'createOrganisationWithOwner'],
      ['owner-recovery.ts', 'recoverOwner'],
    ]) {
      const text = readFileSync(join(import.meta.dirname, name ?? ''), 'utf8');
      expect(text, name).toMatch(
        new RegExp(`openHostContext\\(ownerPool, \\(ctx\\) =>\\s*${service}\\(ctx, `),
      );
    }
  });
});
