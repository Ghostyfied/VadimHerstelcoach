import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { attemptsFor } from '../../test-support/attempts.ts';
import { ownerRows, workerAppPool, workerOwnerPool } from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeInvitation,
  makeOrganisation,
  makeRecoveryCode,
  makeSecondStepLink,
  makeSession,
  type Organisation,
} from '../../test-support/factories.ts';
import {
  type CommandRun,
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
import { tokenHash } from '../access/tokens.ts';
import { addressHash } from '../accounts/hashing.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { buildEmail } from '../mail/templates.ts';

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true });
  }
});

function newOutbox(): string {
  const folder = mkdtempSync(join(tmpdir(), 'owner-recovery-outbox-'));
  folders.push(folder);
  return folder;
}

const addressHashKey = Buffer.from(LOCAL_ADDRESS_HASH_KEY, 'base64');
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const longAgo = new Date('2026-12-01T09:00:00.000Z');
const farAhead = new Date('2027-12-01T09:00:00.000Z');

type Rows = Record<string, Record<string, unknown>[]>;

/** Every row of every table an account has rows in, every column, for one organisation. */
async function rowsOf(organisation: { readonly id: string }): Promise<Rows> {
  return {
    accounts: await ownerRows('accounts', organisation),
    invitations: await ownerRows('invitations', organisation),
    sessions: await ownerRows('sessions', organisation),
    recovery_codes: await ownerRows('recovery_codes', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    password_resets: await ownerRows('password_resets', organisation),
  };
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

function expectNoneOf(printed: string, forbidden: readonly string[]): void {
  for (const text of [
    LOCAL_PASSWORD,
    LOCAL_ADDRESS_HASH_KEY,
    LOCAL_SECOND_STEP_KEY,
    '#',
    ...forbidden,
  ]) {
    expect(printed).not.toContain(text);
  }
}

/** Records failed attempts for each address as the server does, on the application pool. */
async function recordAttempts(...emails: string[]): Promise<void> {
  const store = createAttemptStore(workerAppPool());
  for (const email of emails) {
    await store.recordFirst(addressHash(email, addressHashKey), new Date());
  }
}

/** The organisation the setup command makes, with its invited owner and that owner's first link. */
async function setUpByCommand(outbox: string, email = 'olga@example.test') {
  const run = await runCommand(
    [
      'setup',
      '--org',
      'Praktijk Proefstad',
      '--name',
      'Olga Eigenaar',
      '--email',
      email,
      '--role',
      'physio',
      '--language',
      'en',
    ],
    commandSettings(outbox),
  );
  expect(run.status).toBe(0);
  const { rows } = await workerOwnerPool().query<{ id: string }>('select id from organisations');
  const organisation = { id: rows[0]?.id ?? '' };
  const [owner] = await ownerRows('accounts', organisation);
  const [first] = await ownerRows('invitations', organisation);
  return { organisation, ownerId: String(owner?.id), firstInvitationId: first?.id };
}

/** An organisation with an owner made by the factories, and a practitioner beside them. */
async function organisationWithOwner(
  name: string,
  owner: Parameters<typeof makeAccount>[1] = {},
): Promise<{ organisation: Organisation; owner: Account; colleague: Account }> {
  const organisation = await makeOrganisation({ name });
  return {
    organisation,
    owner: await makeAccount(organisation, {
      role: 'practitioner',
      isOwner: true,
      name: 'Olga Eigenaar',
      ...owner,
    }),
    colleague: await makeAccount(organisation, { role: 'practitioner' }),
  };
}

/** Gives each account the open things a reset of the second step ends. */
async function withOpenThings(...people: Account[]): Promise<void> {
  for (const person of people) {
    await makeSession(person, { expiresAt: farAhead });
    await makeSession(person, { kind: 'second_step', expiresAt: farAhead });
    await makeRecoveryCode(person);
    await makeSecondStepLink(person, { createdAt: longAgo, expiresAt: farAhead });
  }
}

/** The email's token, read from its link. */
function tokenOf(link: string | undefined): string {
  return (link ?? '').slice(`${commandPublicBaseUrl}/invitation#`.length);
}

describe('pnpm cli owner-recovery, for an invited owner', { timeout: 30_000 }, () => {
  it('ends the earlier link, sends a new invitation, prints one line and exits with 0', async () => {
    const outbox = newOutbox();
    const { organisation, ownerId, firstInvitationId } = await setUpByCommand(outbox);
    const accountsBefore = await ownerRows('accounts', organisation);

    const run = await runCommand(['owner-recovery'], commandSettings(outbox));

    expect(run).toEqual({
      status: 0,
      stdout:
        'Made the owner a new invitation and sent it by email; the earlier link no longer works.\n',
      stderr: '',
    });
    const invitations = await ownerRows('invitations', organisation);
    expect(invitations).toHaveLength(2);
    expect(invitations.find((row) => row.id === firstInvitationId)?.ended_at).toBeInstanceOf(Date);
    const emails = await readOutbox(outbox);
    expect(emails).toHaveLength(2);
    const second = emails[1];
    const token = tokenOf(second?.link);
    const open = invitations.filter((row) => row.ended_at === null);
    expect(open).toEqual([
      expect.objectContaining({ account_id: ownerId, token_hash: tokenHash(token) }),
    ]);
    expect(second).toEqual({
      to: 'olga@example.test',
      toName: 'Olga Eigenaar',
      template: 'invitation',
      language: 'en',
      link: `${commandPublicBaseUrl}/invitation#${token}`,
      ...buildEmail('invitation', 'en', {
        name: 'Olga Eigenaar',
        link: `${commandPublicBaseUrl}/invitation#${token}`,
      }),
    });
    expect(await ownerRows('accounts', organisation)).toEqual(accountsBefore);
    expectNoneOf(run.stdout + run.stderr, [token, 'olga@', 'Olga']);
  });

  it('stores a corrected address in its one form and sends the invitation there, without printing it', async () => {
    const outbox = newOutbox();
    const { organisation, ownerId } = await setUpByCommand(outbox);

    const run = await runCommand(
      ['owner-recovery', '--email', ' Olga.Nieuw@Example.TEST '],
      commandSettings(outbox),
    );

    expect(run).toEqual({
      status: 0,
      stdout:
        "Corrected the owner's email address and made a new invitation and sent it by email; the earlier link no longer works.\n",
      stderr: '',
    });
    expect(
      (await ownerRows('accounts', organisation)).find((row) => row.id === ownerId)?.email,
    ).toBe('olga.nieuw@example.test');
    expect((await readOutbox(outbox)).map((email) => email.to)).toEqual([
      'olga@example.test',
      'olga.nieuw@example.test',
    ]);
    expectNoneOf(run.stdout + run.stderr, ['nieuw', 'Nieuw', 'olga@']);
  });

  it.each([
    [
      'an address the service refuses',
      'olgä@example.test',
      'Nothing changed: the email address was refused: it must be one plain address in ASCII, on a domain such as example.org.\n',
    ],
    [
      'an address another account of the organisation has',
      'colleague@example.test',
      'Nothing changed: that email address cannot be used: an account already has it.\n',
    ],
  ])(
    'refuses %s as the corrected address, without repeating it, and changes nothing',
    async (_what, email, said) => {
      const outbox = newOutbox();
      const { organisation } = await setUpByCommand(outbox);
      await makeAccount(organisation, { role: 'practitioner', email: 'colleague@example.test' });
      const before = await rowsOf(organisation);

      const run = await runCommand(['owner-recovery', '--email', email], commandSettings(outbox));

      expect(run).toEqual({ status: 1, stdout: '', stderr: said });
      expectNoneOf(run.stderr, [email, 'olg', 'colleague@']);
      expect(await rowsOf(organisation)).toEqual(before);
      expect(await readOutbox(outbox)).toHaveLength(1);
    },
  );

  it('keeps the new invitation when the email cannot be sent, prints "email not sent" and exits with 1', async () => {
    const { organisation, firstInvitationId } = await setUpByCommand(newOutbox());
    const folder = newOutbox();
    const aFile = join(folder, 'a-file');
    writeFileSync(aFile, '');

    const run = await runCommand(['owner-recovery'], commandSettings(join(aFile, 'outbox')));

    expect(run).toEqual({
      status: 1,
      stdout: 'Made the owner a new invitation; the earlier link no longer works.\n',
      stderr:
        'Invitation email not sent (Error, code ENOTDIR): run owner-recovery again to send a new invitation.\n',
    });
    const invitations = await ownerRows('invitations', organisation);
    expect(invitations.find((row) => row.id === firstInvitationId)?.ended_at).toBeInstanceOf(Date);
    expect(invitations.filter((row) => row.ended_at === null)).toHaveLength(1);
  });
});

const resetLine =
  "Reset the owner's second step and ended their sessions. Their next sign-in sends a setup link by email; if none arrives, one was made in the last 5 minutes: sign in again after that.";

describe('pnpm cli owner-recovery, for an active owner', { timeout: 30_000 }, () => {
  it("resets the second step, ends every session and setup link, clears the address's failed attempts, sends nothing, prints two lines and exits with 0", async () => {
    const { organisation, owner, colleague } = await organisationWithOwner('Praktijk Een', {
      email: 'olga@example.test',
      password: 'paars-konijn-zingt-41',
      secondStep: { secret, confirmedAt: longAgo, lastStep: 3 },
    });
    await withOpenThings(owner, colleague);
    await recordAttempts('olga@example.test', 'OLGA@example.test', 'other@example.test');
    const before = await rowsOf(organisation);
    const outbox = newOutbox();

    const run = await runCommand(['owner-recovery'], commandSettings(outbox));

    expect(run).toEqual({
      status: 0,
      stdout: `${resetLine}\nCleared the failed sign-in attempts for the owner's address.\n`,
      stderr: '',
    });
    const after = await rowsOf(organisation);
    expect(after.accounts?.find((row) => row.id === owner.id)).toEqual(
      expect.objectContaining({
        state: 'active',
        password_hash: owner.passwordHash,
        second_step_secret: null,
        second_step_key_id: null,
        second_step_confirmed_at: null,
        second_step_last_counter: null,
      }),
    );
    const ofOwner = (table: string) =>
      (after[table] ?? []).filter((row) => row.account_id === owner.id);
    expect(ofOwner('recovery_codes')).toEqual([]);
    expect(ofOwner('sessions')).toHaveLength(2);
    expect(ofOwner('sessions').every((row) => row.ended_at instanceof Date)).toBe(true);
    expect(ofOwner('second_step_links').every((row) => row.ended_at instanceof Date)).toBe(true);
    const ofColleague = (rows: Rows) =>
      Object.fromEntries(
        Object.entries(rows).map(([table, list]) => [
          table,
          list.filter((row) => row.id === colleague.id || row.account_id === colleague.id),
        ]),
      );
    expect(ofColleague(after)).toEqual(ofColleague(before));
    expect(await attemptsFor('olga@example.test', addressHashKey)).toEqual([]);
    expect(await attemptsFor('other@example.test', addressHashKey)).toHaveLength(1);
    expect(await readOutbox(outbox)).toEqual([]);
    expectNoneOf(run.stdout + run.stderr, ['olga@', 'Olga', secret]);
  });

  it('refuses a corrected address, and changes nothing, its failed attempts included', async () => {
    const { organisation, owner } = await organisationWithOwner('Praktijk Een', {
      email: 'olga@example.test',
      secondStep: { secret, confirmedAt: longAgo },
    });
    await withOpenThings(owner);
    await recordAttempts('olga@example.test');
    const before = await rowsOf(organisation);

    const run = await runCommand(
      ['owner-recovery', '--email', 'olga.nieuw@example.test'],
      commandSettings(newOutbox()),
    );

    expect(run).toEqual({
      status: 1,
      stdout: '',
      stderr:
        'Nothing changed: the owner has set a password, so their email address cannot be corrected here.\n',
    });
    expect(await rowsOf(organisation)).toEqual(before);
    expect(await attemptsFor('olga@example.test', addressHashKey)).toHaveLength(1);
  });
});

describe('pnpm cli owner-recovery, when the failed attempts cannot be cleared', {
  timeout: 30_000,
}, () => {
  it('says so by class and code, exits with 1 and leaves the reset standing; run again, it clears them', async () => {
    const { organisation, owner } = await organisationWithOwner('Praktijk Een', {
      email: 'olga@example.test',
      secondStep: { secret, confirmedAt: longAgo },
    });
    await recordAttempts('olga@example.test');
    const pool = workerOwnerPool();
    // A rule added for this test alone, and dropped first in case a stopped run left it behind:
    // no failed attempt can be removed while it stands.
    const dropRule = async (): Promise<void> => {
      await pool.query('drop trigger if exists test_no_clearing on sign_in_attempts');
      await pool.query('drop function if exists test_no_clearing()');
    };
    await dropRule();
    await pool.query(
      "create function test_no_clearing() returns trigger language plpgsql as $$ begin raise exception 'marker text of the test rule'; end $$",
    );
    await pool.query(
      'create trigger test_no_clearing before delete on sign_in_attempts for each row execute function test_no_clearing()',
    );
    let failed: CommandRun;
    try {
      failed = await runCommand(['owner-recovery'], commandSettings(newOutbox()));
    } finally {
      await dropRule();
    }

    expect(failed).toEqual({
      status: 1,
      stdout: `${resetLine}\n`,
      stderr:
        'Failed sign-in attempts not cleared (DatabaseError, code P0001); the reset stands. They lapse within 15 minutes; run owner-recovery again only while the owner has not signed in since, as it resets the second step again.\n',
    });
    expectNoneOf(failed.stdout + failed.stderr, ['marker text', 'olga@', 'Olga']);
    expect(
      (await ownerRows('accounts', organisation)).find((row) => row.id === owner.id),
    ).toMatchObject({ second_step_secret: null, second_step_confirmed_at: null });
    expect(await attemptsFor('olga@example.test', addressHashKey)).toHaveLength(1);

    const again = await runCommand(['owner-recovery'], commandSettings(newOutbox()));

    expect(again.status).toBe(0);
    expect(await attemptsFor('olga@example.test', addressHashKey)).toEqual([]);
  });
});

describe('pnpm cli owner-recovery, refusing', { timeout: 30_000 }, () => {
  it('refuses when no organisation exists', async () => {
    const run = await runCommand(['owner-recovery'], commandSettings(newOutbox()));

    expect(run).toEqual({
      status: 1,
      stdout: '',
      stderr: 'Nothing changed: no organisation exists; run setup first.\n',
    });
    expect(await rowCounts()).toEqual({});
  });

  it.each(['invited', 'active'] as const)(
    'refuses with two organisations, each with an %s owner, and changes no row of either',
    async (state) => {
      const one = await organisationWithOwner('Praktijk Een', { state });
      const two = await organisationWithOwner('Praktijk Twee', { state });
      for (const { owner } of [one, two]) {
        await makeInvitation(owner, { expiresAt: farAhead });
        await withOpenThings(owner);
      }
      await recordAttempts(one.owner.email, two.owner.email);
      const before = [await rowsOf(one.organisation), await rowsOf(two.organisation)];
      const outbox = newOutbox();

      const run = await runCommand(['owner-recovery'], commandSettings(outbox));

      expect(run).toEqual({
        status: 1,
        stdout: '',
        stderr:
          'Nothing changed: more than one organisation exists, so it is not clear whose owner to recover.\n',
      });
      expect([await rowsOf(one.organisation), await rowsOf(two.organisation)]).toEqual(before);
      expect(await attemptsFor(one.owner.email, addressHashKey)).toHaveLength(1);
      expect(await attemptsFor(two.owner.email, addressHashKey)).toHaveLength(1);
      expect(await readOutbox(outbox)).toEqual([]);
    },
  );

  // Each state that is refused is the service's to show; here, what the command says of one.
  it.each(['deactivated'] as const)(
    'refuses an owner who is %s, and changes nothing',
    async (state) => {
      const { organisation, owner } = await organisationWithOwner('Praktijk Een', { state });
      await makeInvitation(owner, { expiresAt: farAhead });
      await withOpenThings(owner);
      const before = await rowsOf(organisation);

      const run = await runCommand(['owner-recovery'], commandSettings(newOutbox()));

      expect(run).toEqual({
        status: 1,
        stdout: '',
        stderr: "Nothing changed: the organisation's owner is neither invited nor active.\n",
      });
      expect(await rowsOf(organisation)).toEqual(before);
    },
  );

  it('refuses a call it does not know with how to call it and exit status 2, and changes nothing', async () => {
    const { organisation, owner } = await organisationWithOwner('Praktijk Een', {
      state: 'invited',
    });
    await makeInvitation(owner, { expiresAt: farAhead });
    const before = await rowsOf(organisation);

    const run = await runCommand(
      ['owner-recovery', '--account', owner.id],
      commandSettings(newOutbox()),
    );

    expect(run).toEqual({
      status: 2,
      stdout: '',
      stderr: 'Usage: pnpm cli owner-recovery [--email <address>]\n',
    });
    expect(await rowsOf(organisation)).toEqual(before);
  });
});
