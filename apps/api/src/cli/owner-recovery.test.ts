import { describe, expect, it } from 'vitest';
import { collectOutput } from '../../test-support/command-output.ts';
import { LOCAL_ADDRESS_HASH_KEY } from '../../test-support/local-settings.ts';
import { unusedPortUrl } from '../../test-support/test-servers.ts';
import { parseOwnerRecoveryArguments, runOwnerRecovery } from './owner-recovery.ts';

describe('parseOwnerRecoveryArguments', () => {
  it('reads no corrected address when none is given', () => {
    expect(parseOwnerRecoveryArguments([])).toEqual({});
  });

  it('reads a corrected address as typed, in either form', () => {
    expect(parseOwnerRecoveryArguments(['--email', ' Olga@Example.TEST '])).toEqual({
      correctedEmail: ' Olga@Example.TEST ',
    });
    expect(parseOwnerRecoveryArguments(['--email=olga@example.test'])).toEqual({
      correctedEmail: 'olga@example.test',
    });
  });

  it.each([
    ['an option it does not know', ['--account', 'some-id']],
    ['an address given twice', ['--email', 'a@example.test', '--email', 'b@example.test']],
    ['an address option without its value', ['--email']],
    ['a blank address', ['--email', ' ']],
    ['a word that is no option', ['olga@example.test']],
  ])('refuses %s', (_what, args) => {
    expect(parseOwnerRecoveryArguments(args)).toBeUndefined();
  });
});

describe('runOwnerRecovery, before it connects', () => {
  const settings = {
    APP_ENV: 'test',
    PUBLIC_BASE_URL: 'http://localhost:5173',
    ADDRESS_HASH_KEY: LOCAL_ADDRESS_HASH_KEY,
    MAIL_TRANSPORT: 'file',
    MAIL_OUTBOX: '.outbox-of-no-test',
  };

  it('prints how to call it and exits with 2 for a wrong call, before reading the settings or connecting', async () => {
    const output = collectOutput();

    const status = await runOwnerRecovery(['--account', 'marker-id'], {}, output);

    expect(status).toBe(2);
    expect(output.out).toEqual([]);
    expect(output.err).toEqual(['Usage: pnpm cli owner-recovery [--email <address>]']);
  });

  it('names the setting that is missing, and exits with 1 without connecting', async () => {
    const output = collectOutput();

    const status = await runOwnerRecovery([], settings, output);

    expect(status).toBe(1);
    expect(output.err).toEqual([
      'Invalid command settings: MIGRATION_DATABASE_URL. Values are not shown.',
    ]);
  });

  it('answers a database it cannot reach with the class and code of the failure', async () => {
    const output = collectOutput();

    const status = await runOwnerRecovery(
      ['--email', 'marker@example.test'],
      { ...settings, MIGRATION_DATABASE_URL: await unusedPortUrl() },
      output,
    );

    expect(status).toBe(1);
    expect(output.out).toEqual([]);
    expect(output.err).toEqual(['Failed with Error, code ECONNREFUSED.']);
  });
});
