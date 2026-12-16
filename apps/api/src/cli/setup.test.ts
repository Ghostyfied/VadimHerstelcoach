import { describe, expect, it } from 'vitest';
import { collectOutput } from '../../test-support/command-output.ts';
import { LOCAL_ADDRESS_HASH_KEY } from '../../test-support/local-settings.ts';
import { unusedPortUrl } from '../../test-support/test-servers.ts';
import { parseSetupArguments, runSetup } from './setup.ts';

const valid = [
  '--org',
  'Praktijk Een',
  '--name',
  'Olga Eigenaar',
  '--email',
  'olga@example.test',
  '--role',
  'technique_analyst',
  '--language',
  'en',
];

/** `valid` without the option `name` and its value. */
function without(name: string): string[] {
  const at = valid.indexOf(`--${name}`);
  return [...valid.slice(0, at), ...valid.slice(at + 2)];
}

/** `valid` with the value of the option `name` replaced. */
function withValue(name: string, value: string): string[] {
  const args = [...valid];
  args[args.indexOf(`--${name}`) + 1] = value;
  return args;
}

describe('parseSetupArguments', () => {
  it('reads the organisation, and the owner as an invited practitioner with the role label and language', () => {
    expect(parseSetupArguments(valid)).toEqual({
      organisationName: 'Praktijk Een',
      owner: {
        email: 'olga@example.test',
        name: 'Olga Eigenaar',
        role: 'practitioner',
        roleLabel: 'technique_analyst',
        language: 'en',
      },
    });
  });

  it.each(['physio', 'strength_trainer', 'technique_analyst'])(
    'takes the role label %s',
    (role) => {
      expect(parseSetupArguments(withValue('role', role))?.owner.roleLabel).toBe(role);
    },
  );

  it.each(['nl', 'en'])('takes the language %s', (language) => {
    expect(parseSetupArguments(withValue('language', language))?.owner.language).toBe(language);
  });

  it('passes the address and the name on as typed, for the service to judge', () => {
    const args = withValue('email', ' Olga@Example.TEST ');
    args[args.indexOf('--name') + 1] = '  Olga  Eigenaar ';
    const parsed = parseSetupArguments(args);

    expect(parsed?.owner.email).toBe(' Olga@Example.TEST ');
    expect(parsed?.owner.name).toBe('  Olga  Eigenaar ');
  });

  it.each(['org', 'name', 'email', 'role', 'language'])('refuses a call without --%s', (name) => {
    expect(parseSetupArguments(without(name))).toBeUndefined();
  });

  it.each([
    ['a role label outside the three', withValue('role', 'trainer')],
    ['a role label in capitals', withValue('role', 'PHYSIO')],
    ['a role that is no label', withValue('role', 'client')],
    ['a language outside the two', withValue('language', 'de')],
    ['a language in capitals', withValue('language', 'NL')],
    ['an option it does not know', [...valid, '--owner', 'yes']],
    ['an option given twice', [...valid, '--email', 'other@example.test']],
    ['a blank organisation name', withValue('org', ' ')],
  ])('refuses %s', (_what, args) => {
    expect(parseSetupArguments(args)).toBeUndefined();
  });
});

describe('runSetup, before it connects', () => {
  const settings = {
    APP_ENV: 'test',
    PUBLIC_BASE_URL: 'http://localhost:5173',
    ADDRESS_HASH_KEY: LOCAL_ADDRESS_HASH_KEY,
    MAIL_TRANSPORT: 'file',
    MAIL_OUTBOX: '.outbox-of-no-test',
  };

  it('prints how to call it and exits with 2 for a wrong call, before reading the settings or connecting', async () => {
    const output = collectOutput();

    const status = await runSetup(withValue('role', 'trainer'), {}, output);

    expect(status).toBe(2);
    expect(output.out).toEqual([]);
    expect(output.err).toEqual([
      'Usage: pnpm cli setup --org <name> --name <name> --email <address> --role <physio|strength_trainer|technique_analyst> --language <nl|en>',
    ]);
  });

  it('prints no value it was given in a wrong call', async () => {
    const output = collectOutput();

    await runSetup([...without('role'), '--marker', 'marker-value@example.test'], {}, output);

    expect([...output.out, ...output.err].join('\n')).not.toContain('marker');
  });

  it('names the setting that is missing, and none of the values, and exits with 1 without connecting', async () => {
    const output = collectOutput();

    const status = await runSetup(valid, settings, output);

    expect(status).toBe(1);
    expect(output.out).toEqual([]);
    expect(output.err).toEqual([
      'Invalid command settings: MIGRATION_DATABASE_URL. Values are not shown.',
    ]);
  });

  it('answers a database it cannot reach with the class and code of the failure, and nothing typed', async () => {
    const output = collectOutput();

    const status = await runSetup(
      valid,
      { ...settings, MIGRATION_DATABASE_URL: await unusedPortUrl() },
      output,
    );

    expect(status).toBe(1);
    expect(output.out).toEqual([]);
    expect(output.err).toEqual(['Failed with Error, code ECONNREFUSED.']);
  });
});
