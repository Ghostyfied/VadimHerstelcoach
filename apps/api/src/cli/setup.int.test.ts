import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  inHostContext,
  ownerRows,
  untilALockIsAwaited,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeAccount, makeOrganisation } from '../../test-support/factories.ts';
import {
  commandPublicBaseUrl,
  commandSettings,
  runCommand,
} from '../../test-support/host-commands.ts';
import {
  LOCAL_ADDRESS_HASH_KEY,
  LOCAL_PASSWORD,
  LOCAL_SECOND_STEP_KEY,
} from '../../test-support/local-settings.ts';
import { readOutbox } from '../../test-support/outbox.ts';
import { unusedPortUrl } from '../../test-support/test-servers.ts';
import { tokenHash } from '../access/tokens.ts';
import { buildEmail } from '../mail/templates.ts';

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/** A new, empty folder for the command's outbox. */
function newOutbox(): string {
  const folder = mkdtempSync(join(tmpdir(), 'setup-command-outbox-'));
  folders.push(folder);
  return folder;
}

const usage =
  'Usage: pnpm cli setup --org <name> --name <name> --email <address> --role <physio|strength_trainer|technique_analyst> --language <nl|en>';

type Call = {
  org?: string;
  name?: string;
  email?: string;
  role?: string;
  language?: string;
};

function setupArgs(call: Call = {}): string[] {
  const {
    org = 'Praktijk Proefstad',
    name = 'Olga Eigenaar',
    email = 'olga@example.test',
    role = 'physio',
    language = 'nl',
  } = call;
  return [
    'setup',
    '--org',
    org,
    '--name',
    name,
    '--email',
    email,
    '--role',
    role,
    '--language',
    language,
  ];
}

/** Every organisation, every column, through the owner role, by name. */
async function allOrganisations(): Promise<Record<string, unknown>[]> {
  const { rows } = await workerOwnerPool().query('select * from organisations order by name');
  return rows;
}

/** How many rows each table of the application's schema holds, for the tables that hold any. */
async function rowCounts(): Promise<Record<string, number>> {
  const { rows: tables } = await workerOwnerPool().query<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = 'public' order by tablename",
  );
  const counts: Record<string, number> = {};
  for (const { name } of tables) {
    const { rows } = await workerOwnerPool().query<{ count: number }>(
      `select count(*)::int as count from public."${name}"`,
    );
    const count = rows[0]?.count ?? 0;
    if (count > 0) {
      counts[name] = count;
    }
  }
  return counts;
}

/** Texts no line a command prints may hold: secrets, and whatever was typed. */
function secretsAnd(...typed: string[]): string[] {
  return [LOCAL_PASSWORD, LOCAL_ADDRESS_HASH_KEY, LOCAL_SECOND_STEP_KEY, '#', ...typed];
}

function expectNoneOf(printed: string, forbidden: readonly string[]): void {
  for (const text of forbidden) {
    expect(printed).not.toContain(text);
  }
}

describe('pnpm cli setup', { timeout: 30_000 }, () => {
  it.each([
    ['nl', 'physio'],
    ['en', 'technique_analyst'],
  ] as const)(
    'makes the organisation and its owner, sends the invitation in %s, prints one line holding nothing typed or secret, and exits with 0',
    async (language, role) => {
      const outbox = newOutbox();

      const run = await runCommand(
        setupArgs({ email: ' Olga@Example.TEST ', language, role }),
        commandSettings(outbox),
      );

      expect(run).toEqual({
        status: 0,
        stdout: 'Created the organisation and its owner, and sent the owner an invitation email.\n',
        stderr: '',
      });
      const [organisation] = await allOrganisations();
      expect(await allOrganisations()).toEqual([
        {
          id: expect.any(String),
          name: 'Praktijk Proefstad',
          time_zone: 'Europe/Amsterdam',
          inactivity_days: 7,
        },
      ]);
      const id = String(organisation?.id);
      const [owner] = await ownerRows('accounts', { id });
      expect(await ownerRows('accounts', { id })).toEqual([
        expect.objectContaining({
          email: 'olga@example.test',
          name: 'Olga Eigenaar',
          role: 'practitioner',
          is_owner: true,
          role_label: role,
          language,
          state: 'invited',
        }),
      ]);
      const [invitation] = await ownerRows('invitations', { id });
      expect(await ownerRows('invitations', { id })).toEqual([
        expect.objectContaining({ account_id: owner?.id, used_at: null, ended_at: null }),
      ]);
      expect(await rowCounts()).toEqual({ accounts: 1, invitations: 1, organisations: 1 });

      const emails = await readOutbox(outbox);
      expect(emails).toHaveLength(1);
      const link = emails[0]?.link ?? '';
      const token = link.slice(`${commandPublicBaseUrl}/invitation#`.length);
      expect(link).toBe(`${commandPublicBaseUrl}/invitation#${token}`);
      expect(tokenHash(token)).toEqual(invitation?.token_hash);
      // The template, the owner's name and stored address, and the link: nothing else.
      expect(emails).toEqual([
        {
          to: 'olga@example.test',
          toName: 'Olga Eigenaar',
          template: 'invitation',
          language,
          link,
          ...buildEmail('invitation', language, { name: 'Olga Eigenaar', link }),
        },
      ]);
      expectNoneOf(
        run.stdout + run.stderr,
        secretsAnd(token, 'olga@', 'Olga', 'Proefstad', 'invitation#'),
      );
    },
  );

  it('changes nothing when run again, and exits with 1 saying why', async () => {
    const outbox = newOutbox();
    expect((await runCommand(setupArgs(), commandSettings(outbox))).status).toBe(0);
    const before = { organisations: await allOrganisations(), counts: await rowCounts() };

    const again = await runCommand(
      setupArgs({ org: 'Praktijk Twee', email: 'other@example.test' }),
      commandSettings(outbox),
    );

    expect(again).toEqual({
      status: 1,
      stdout: '',
      stderr: 'Nothing changed: an organisation already exists, so setup has been run before.\n',
    });
    expect({ organisations: await allOrganisations(), counts: await rowCounts() }).toEqual(before);
    expect(await readOutbox(outbox)).toHaveLength(1);
  });

  it('refuses when an organisation made otherwise exists, and changes none of its rows', async () => {
    const existing = await makeOrganisation({ name: 'Praktijk Bestaand' });
    await makeAccount(existing, { role: 'practitioner', isOwner: true });
    const before = { counts: await rowCounts(), accounts: await ownerRows('accounts', existing) };
    const outbox = newOutbox();

    const run = await runCommand(setupArgs(), commandSettings(outbox));

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('an organisation already exists');
    expect({ counts: await rowCounts(), accounts: await ownerRows('accounts', existing) }).toEqual(
      before,
    );
    expect(await readOutbox(outbox)).toEqual([]);
  });

  it('makes one organisation when two runs start at once: each waits for the host lock, and the second finds what the first made', async () => {
    const outbox = newOutbox();
    let settled = false;
    const start = (org: string, email: string) =>
      runCommand(setupArgs({ org, email }), commandSettings(outbox)).finally(() => {
        settled = true;
      });

    // The test holds the host lock until both runs wait for it, so that neither goes on alone.
    let waitedForBoth = false;
    const started = await inHostContext(async () => {
      const both = [
        start('Praktijk Een', 'een@example.test'),
        start('Praktijk Twee', 'twee@example.test'),
      ];
      await untilALockIsAwaited(() => settled, 2);
      // The wait also ends when a run has ended: a run that took no lock would end without it.
      waitedForBoth = !settled;
      return both;
    });
    const runs = await Promise.all(started);

    expect(waitedForBoth).toBe(true);
    expect(runs.map((run) => run.status).sort()).toEqual([0, 1]);
    expect(runs.find((run) => run.status === 1)?.stderr).toBe(
      'Nothing changed: an organisation already exists, so setup has been run before.\n',
    );
    expect(await allOrganisations()).toHaveLength(1);
    expect(await rowCounts()).toEqual({ accounts: 1, invitations: 1, organisations: 1 });
    expect(await readOutbox(outbox)).toHaveLength(1);
  });

  // Which addresses and names are refused is the service's to show; here, what the command says.
  it.each([['a letter outside ASCII', 'olgä@example.test']])(
    'refuses an address with %s, says the address was refused without repeating it, and keeps nothing',
    async (_what, email) => {
      const outbox = newOutbox();

      const run = await runCommand(setupArgs({ email }), commandSettings(outbox));

      expect(run).toEqual({
        status: 1,
        stdout: '',
        stderr:
          'Nothing changed: the email address was refused: it must be one plain address in ASCII, on a domain such as example.org.\n',
      });
      expectNoneOf(run.stderr, secretsAnd(email, 'olga', 'Olga', 'Proefstad'));
      expect(await rowCounts()).toEqual({});
      expect(await readOutbox(outbox)).toEqual([]);
    },
  );

  it.each([['without a letter or digit', '.. ..']])(
    'refuses a name %s, says the name was refused without repeating it, and keeps nothing',
    async (_what, name) => {
      const outbox = newOutbox();

      const run = await runCommand(setupArgs({ name }), commandSettings(outbox));

      expect(run).toEqual({
        status: 1,
        stdout: '',
        stderr:
          "Nothing changed: the owner's name was refused: it must hold a letter or digit, and at most 100 characters with no line breaks or control characters.\n",
      });
      expectNoneOf(run.stderr, secretsAnd(name, 'olga@', 'Olga', 'Proefstad'));
      expect(await rowCounts()).toEqual({});
    },
  );

  it("refuses an organisation's name without a letter or digit, says which name was refused without repeating it, and keeps nothing", async () => {
    const run = await runCommand(setupArgs({ org: '.. ..' }), commandSettings(newOutbox()));

    expect(run).toEqual({
      status: 1,
      stdout: '',
      stderr:
        "Nothing changed: the organisation's name was refused: it must hold a letter or digit, and at most 100 characters with no line breaks or control characters.\n",
    });
    expectNoneOf(run.stderr, secretsAnd('olga@', 'Olga'));
    expect(await rowCounts()).toEqual({});
  });

  it.each([
    ['a role label outside the three', setupArgs({ role: 'chiropractor' })],
    ['a language outside the two', setupArgs({ language: 'de' })],
    ['a missing address', setupArgs().slice(0, 5).concat(setupArgs().slice(7))],
    ['an unknown option', [...setupArgs(), '--owner-id', 'marker-id']],
  ])(
    'refuses %s with how to call it and exit status 2, before it connects',
    async (_what, args) => {
      // An address nothing answers at: a command that connected would fail differently.
      const settings = {
        ...commandSettings(newOutbox()),
        MIGRATION_DATABASE_URL: await unusedPortUrl(),
      };

      const run = await runCommand(args, settings);

      expect(run).toEqual({ status: 2, stdout: '', stderr: `${usage}\n` });
    },
  );

  it("prints of a refusal by a table's rule its class and code alone, without the address or the name the statement held, and keeps no organisation", async () => {
    // A rule the services cannot know of, added for this test alone: the owner's insert fails as
    // it would on the one-owner rule, and the database's error carries the statement's values.
    // Dropped first as well, in case a run that was stopped left it behind.
    await workerOwnerPool().query(
      'alter table accounts drop constraint if exists accounts_test_refusal',
    );
    await workerOwnerPool().query(
      "alter table accounts add constraint accounts_test_refusal check (email <> 'olga@example.test') not valid",
    );
    try {
      const outbox = newOutbox();

      const run = await runCommand(setupArgs(), commandSettings(outbox));

      expect(run).toEqual({
        status: 1,
        stdout: '',
        stderr: 'Failed with DrizzleQueryError, code 23514.\n',
      });
      expectNoneOf(run.stderr, secretsAnd('olga', 'Olga', 'Eigenaar', 'Proefstad', 'accounts'));
      expect(await rowCounts()).toEqual({});
      expect(await readOutbox(outbox)).toEqual([]);
    } finally {
      await workerOwnerPool().query('alter table accounts drop constraint accounts_test_refusal');
    }
  });

  it('keeps the invitation when the email cannot be sent, prints "email not sent" and exits with 1', async () => {
    const folder = newOutbox();
    const aFile = join(folder, 'a-file');
    writeFileSync(aFile, '');

    const run = await runCommand(setupArgs(), commandSettings(join(aFile, 'outbox')));

    expect(run).toEqual({
      status: 1,
      stdout: 'Created the organisation and its owner; the invitation is stored.\n',
      stderr:
        'Invitation email not sent (Error, code ENOTDIR): run owner-recovery to send a new invitation.\n',
    });
    expect(run.stderr).toContain('email not sent');
    expect(await rowCounts()).toEqual({ accounts: 1, invitations: 1, organisations: 1 });
  });

  it('exits with 1 naming the setting that is missing, and connects to nothing', async () => {
    const { MIGRATION_DATABASE_URL: _left, ...settings } = commandSettings(newOutbox());

    const run = await runCommand(setupArgs(), settings);

    expect(run).toEqual({
      status: 1,
      stdout: '',
      stderr: 'Invalid command settings: MIGRATION_DATABASE_URL. Values are not shown.\n',
    });
    expect(await rowCounts()).toEqual({});
  });
});
