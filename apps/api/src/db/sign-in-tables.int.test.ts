import { type SQL, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { escapeIdentifier } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  organisationSource,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type AccountOptions,
  makeAccount,
  makeInvitation,
  makeOrganisation,
  makePasswordReset,
  makeRecoveryCode,
  makeSecondStepLink,
  makeSession,
  type Organisation,
} from '../../test-support/factories.ts';
import {
  LOCAL_SECOND_STEP_KEY,
  LOCAL_SECOND_STEP_KEY_ID,
} from '../../test-support/local-settings.ts';
import { newToken, recoveryCodeHash, tokenHash } from '../accounts/hashing.ts';
import { verify } from '../accounts/passwords.ts';
import { decryptSecret } from '../accounts/second-step-secret.ts';
import type { Transaction } from './database.ts';
import {
  accounts,
  invitations,
  passwordResets,
  recoveryCodes,
  secondStepLinks,
  sessions,
} from './schema.ts';

const moment = new Date('2026-12-11T09:00:00.000Z');
const inAWeek = new Date('2026-12-18T09:00:00.000Z');
const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

/** What the database answered a refused statement with, read from the driver's error. */
async function refusal(work: Promise<unknown>): Promise<{ code?: string; constraint?: string }> {
  try {
    await work;
  } catch (error) {
    const driverError = (error as { cause?: unknown }).cause ?? error;
    const { code, constraint } = driverError as { code?: string; constraint?: string };
    return constraint === undefined ? { code } : { code, constraint };
  }
  throw new Error('The statement was not refused.');
}

function ownerDb() {
  return drizzle({ client: workerOwnerPool() });
}

function inOrganisation<T>(
  organisation: Organisation,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return workerDatabase().inOrganisation(organisationSource(organisation), ({ tx }) => fn(tx));
}

async function idsOf(tx: Transaction, table: string): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(
    sql`select id from ${sql.identifier(table)} order by id`,
  );
  return rows.map((row) => row.id);
}

/** One row of `table`, every column, read through the owner role. */
async function ownerRow(table: string, id: string): Promise<Record<string, unknown> | undefined> {
  const { rows } = await workerOwnerPool().query(
    `select * from ${escapeIdentifier(table)} where id = $1`,
    [id],
  );
  return rows[0];
}

let addresses = 0;
function uniqueEmail(): string {
  addresses += 1;
  return `new-${addresses}-${Math.random().toString(36).slice(2)}@example.test`;
}

type OrganisationTable = {
  table: string;
  /** A row of this table in `organisation`, made through the owner role. */
  make(organisation: Organisation): Promise<{ id: string }>;
  /**
   * Inserts a row of this table for `organisationId` and its account `accountId`, with the token
   * hash given or a new one.
   */
  insert(
    tx: Transaction,
    organisationId: string,
    accountId: string,
    hash?: Buffer,
  ): Promise<unknown>;
  /** An assignment to a column the application role may update. */
  change: SQL;
};

const linkTimes = { createdAt: moment, expiresAt: inAWeek };

const organisationTables: OrganisationTable[] = [
  {
    table: 'accounts',
    make: (organisation) => makeAccount(organisation),
    insert: (tx, organisationId) =>
      tx.insert(accounts).values({
        organisationId,
        email: uniqueEmail(),
        name: 'Nieuwe Cliënt',
        role: 'client',
        language: 'nl',
        state: 'invited',
      }),
    change: sql`name = 'Andere Naam'`,
  },
  {
    table: 'invitations',
    make: async (organisation) =>
      makeInvitation(await makeAccount(organisation, { state: 'invited' }), {
        expiresAt: inAWeek,
      }),
    insert: (tx, organisationId, accountId, hash = tokenHash(newToken())) =>
      tx.insert(invitations).values({
        organisationId,
        accountId,
        tokenHash: hash,
        expiresAt: inAWeek,
      }),
    change: sql`ended_at = ${moment}`,
  },
  {
    table: 'password_resets',
    make: async (organisation) => makePasswordReset(await makeAccount(organisation), linkTimes),
    insert: (tx, organisationId, accountId, hash = tokenHash(newToken())) =>
      tx.insert(passwordResets).values({
        organisationId,
        accountId,
        tokenHash: hash,
        ...linkTimes,
      }),
    change: sql`used_at = ${moment}`,
  },
  {
    table: 'second_step_links',
    make: async (organisation) =>
      makeSecondStepLink(await makeAccount(organisation, { role: 'practitioner' }), linkTimes),
    insert: (tx, organisationId, accountId, hash = tokenHash(newToken())) =>
      tx.insert(secondStepLinks).values({
        organisationId,
        accountId,
        tokenHash: hash,
        ...linkTimes,
      }),
    change: sql`ended_at = ${moment}`,
  },
  {
    table: 'sessions',
    make: async (organisation) =>
      makeSession(await makeAccount(organisation), { expiresAt: inAWeek }),
    insert: (tx, organisationId, accountId, hash = tokenHash(newToken())) =>
      tx.insert(sessions).values({
        organisationId,
        accountId,
        tokenHash: hash,
        kind: 'full',
        expiresAt: inAWeek,
      }),
    change: sql`failed_checks = failed_checks + 1`,
  },
  {
    table: 'recovery_codes',
    make: async (organisation) =>
      makeRecoveryCode(await makeAccount(organisation, { role: 'practitioner' })),
    insert: (tx, organisationId, accountId) =>
      tx.insert(recoveryCodes).values({
        organisationId,
        accountId,
        codeHash: recoveryCodeHash('ABCDEFGHJKMNPQRS'),
      }),
    change: sql`used_at = ${moment}`,
  },
];

const tablesReferringToAnAccount = organisationTables.filter(({ table }) => table !== 'accounts');

async function twoOrganisations(): Promise<[Organisation, Organisation]> {
  return [
    await makeOrganisation({ name: 'Praktijk Een' }),
    await makeOrganisation({ name: 'Praktijk Twee' }),
  ];
}

describe.each(organisationTables)('$table, with two organisations', (spec) => {
  it('gives the application role no row outside inOrganisation', async () => {
    const [first, second] = await twoOrganisations();
    await spec.make(first);
    await spec.make(second);

    const { rows } = await workerAppPool().query(`select id from ${escapeIdentifier(spec.table)}`);

    expect(rows).toEqual([]);
  });

  it("gives the application role inside one organisation's context that organisation's rows only", async () => {
    const [first, second] = await twoOrganisations();
    const own = await spec.make(first);
    await spec.make(second);

    await expect(inOrganisation(first, (tx) => idsOf(tx, spec.table))).resolves.toEqual([own.id]);
  });

  it("changes, by an update aimed at the other organisation's row, nothing, while the same update changes its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await spec.make(first);
    const other = await spec.make(second);
    const before = await ownerRow(spec.table, other.id);

    const updated = await inOrganisation(first, async (tx) => {
      const update = (id: string) =>
        tx.execute(
          sql`update ${sql.identifier(spec.table)} set ${spec.change} where id = ${id} returning id`,
        );
      return { other: (await update(other.id)).rows, own: (await update(own.id)).rows };
    });

    expect(updated).toEqual({ other: [], own: [{ id: own.id }] });
    expect(await ownerRow(spec.table, other.id)).toEqual(before);
  });

  it("refuses, by its policy, an insert for the other organisation from inside one organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    const otherAccount = await makeAccount(second);

    const refused = await refusal(
      inOrganisation(first, (tx) => spec.insert(tx, second.id, otherAccount.id)),
    );

    expect(refused).toEqual({ code: '42501' });
    const { rows } = await workerOwnerPool().query(
      `select count(*)::int as count from ${escapeIdentifier(spec.table)} where organisation_id = $1`,
      [second.id],
    );
    expect(rows).toEqual([{ count: spec.table === 'accounts' ? 1 : 0 }]);
  });
});

describe.each(tablesReferringToAnAccount)('$table, referring to an account', (spec) => {
  it("refuses a row of one organisation that names the other organisation's account, through the owner role", async () => {
    const [first, second] = await twoOrganisations();
    const otherAccount = await makeAccount(second);

    const refused = await refusal(
      ownerDb().transaction((tx) => spec.insert(tx, first.id, otherAccount.id)),
    );

    expect(refused).toEqual({ code: '23503', constraint: `${spec.table}_account_fk` });
  });

  it("refuses the same row from inside the first organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    const otherAccount = await makeAccount(second);

    const refused = await refusal(
      inOrganisation(first, (tx) => spec.insert(tx, first.id, otherAccount.id)),
    );

    expect(refused).toEqual({ code: '23503', constraint: `${spec.table}_account_fk` });
  });

  it('accepts the row when it names an account of its own organisation', async () => {
    const [first] = await twoOrganisations();
    const ownAccount = await makeAccount(first, { role: 'practitioner' });

    await inOrganisation(first, (tx) => spec.insert(tx, first.id, ownAccount.id));

    await expect(inOrganisation(first, (tx) => idsOf(tx, spec.table))).resolves.toHaveLength(1);
  });
});

describe('accounts, inserted by the application role', () => {
  const invitedClient = (organisationId: string) => ({
    organisationId,
    email: uniqueEmail(),
    name: 'Nieuwe Cliënt',
    role: 'client' as const,
    language: 'nl' as const,
    state: 'invited' as const,
  });

  it("accepts an account for the context's own organisation", async () => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, (tx) => tx.insert(accounts).values(invitedClient(first.id)));

    await expect(inOrganisation(first, (tx) => idsOf(tx, 'accounts'))).resolves.toHaveLength(1);
  });

  it('cannot make an owner in an organisation that has one', async () => {
    const [first] = await twoOrganisations();
    await makeAccount(first, { role: 'practitioner', isOwner: true });

    const refused = await refusal(
      inOrganisation(first, (tx) =>
        tx.insert(accounts).values({
          ...invitedClient(first.id),
          role: 'practitioner',
          roleLabel: 'physio',
          isOwner: true,
        }),
      ),
    );

    expect(refused).toEqual({ code: '23505', constraint: 'accounts_one_owner' });
  });
});

describe('the application role, on the columns and rows its grants leave out', () => {
  it.each([
    ['id', '11111111-1111-4111-8111-111111111111'],
    ['role', 'client'],
    ['is_owner', true],
    ['organisation_id', null],
  ])("cannot update accounts.%s, also on its own organisation's account", async (column, value) => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });
    const assigned = value ?? first.id;

    const refused = await refusal(
      inOrganisation(first, (tx) =>
        tx.execute(
          sql`update accounts set ${sql.identifier(column)} = ${assigned} where id = ${account.id}`,
        ),
      ),
    );

    expect(refused).toEqual({ code: '42501' });
  });

  it.each([
    ['invitations', 'token_hash'],
    ['password_resets', 'token_hash'],
    ['second_step_links', 'token_hash'],
    ['sessions', 'token_hash'],
    ['recovery_codes', 'code_hash'],
  ])('cannot update %s.%s', async (table, column) => {
    const [first] = await twoOrganisations();
    const spec = organisationTables.find((candidate) => candidate.table === table);
    const row = await spec?.make(first);

    const refused = await refusal(
      inOrganisation(first, (tx) =>
        tx.execute(
          sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${tokenHash(newToken())}
              where id = ${row?.id}`,
        ),
      ),
    );

    expect(refused).toEqual({ code: '42501' });
  });

  it.each(['accounts', 'invitations', 'password_resets', 'second_step_links', 'sessions'])(
    'cannot delete a row of %s, also of its own organisation',
    async (table) => {
      const [first] = await twoOrganisations();
      const spec = organisationTables.find((candidate) => candidate.table === table);
      const row = await spec?.make(first);

      const refused = await refusal(
        inOrganisation(first, (tx) =>
          tx.execute(sql`delete from ${sql.identifier(table)} where id = ${row?.id}`),
        ),
      );

      expect(refused).toEqual({ code: '42501' });
      expect(await ownerRow(table, row?.id ?? '')).toBeDefined();
    },
  );

  it("deletes a recovery code of its own organisation, and not the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeRecoveryCode(await makeAccount(first, { role: 'practitioner' }));
    const other = await makeRecoveryCode(await makeAccount(second, { role: 'practitioner' }));

    const deleted = await inOrganisation(first, async (tx) => {
      const remove = async (id: string) =>
        (await tx.execute(sql`delete from recovery_codes where id = ${id} returning id`)).rows;
      return { other: await remove(other.id), own: await remove(own.id) };
    });

    expect(deleted).toEqual({ other: [], own: [{ id: own.id }] });
    expect(await ownerRow('recovery_codes', own.id)).toBeUndefined();
    expect(await ownerRow('recovery_codes', other.id)).toBeDefined();
  });
});

describe('sign_in_attempts, which holds no organisation', () => {
  const addressHash = Buffer.alloc(32, 7);

  it('takes, gives back and removes an attempt for the application role outside any organisation', async () => {
    const pool = workerAppPool();

    const inserted = await pool.query<{ id: string }>(
      'insert into sign_in_attempts (address_hash, failed_at) values ($1, $2) returning id',
      [addressHash, moment],
    );
    const id = inserted.rows[0]?.id;
    const read = await pool.query('select address_hash, failed_at from sign_in_attempts');
    const removed = await pool.query('delete from sign_in_attempts where id = $1', [id]);

    expect(read.rows).toEqual([{ address_hash: addressHash, failed_at: moment }]);
    expect(removed.rowCount).toBe(1);
  });

  it('holds only an id, the address hash and the time of the failure', async () => {
    const { rows } = await workerOwnerPool().query(
      `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = 'sign_in_attempts' order by ordinal_position`,
    );

    expect(rows.map((row) => row.column_name)).toEqual(['id', 'address_hash', 'failed_at']);
  });

  it('refuses the application role an update', async () => {
    await expect(
      workerAppPool().query('update sign_in_attempts set failed_at = $1', [moment]),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('the checks and unique indexes of the sign-in tables', () => {
  async function accountIn(organisation: Organisation, fields: AccountOptions = {}) {
    return refusal(makeAccount(organisation, fields));
  }

  it('refuses an address that is not in its lower-cased form', async () => {
    const [first] = await twoOrganisations();

    await expect(accountIn(first, { email: 'Anna@example.test' })).resolves.toEqual({
      code: '23514',
      constraint: 'accounts_email_lower_case',
    });
  });

  it('refuses an address that already has an account, in the same organisation or another', async () => {
    const [first, second] = await twoOrganisations();
    await makeAccount(first, { email: 'anna@example.test' });

    for (const organisation of [first, second]) {
      await expect(accountIn(organisation, { email: 'anna@example.test' })).resolves.toEqual({
        code: '23505',
        constraint: 'accounts_email_unique',
      });
    }
  });

  it('accepts a name of 100 characters and refuses one of 101', async () => {
    const [first] = await twoOrganisations();

    const accepted = await makeAccount(first, { name: 'é'.repeat(100) });

    expect(accepted.name).toHaveLength(100);
    await expect(accountIn(first, { name: 'a'.repeat(101) })).resolves.toEqual({
      code: '23514',
      constraint: 'accounts_name_length',
    });
  });

  it.each([
    ['a line break', 'Anna\nKlik hier'],
    ['a carriage return', 'Anna\rKlik hier'],
    ['a tab', 'Anna\tde Vries'],
    ['a bell', 'Anna\u0007'],
    ['the first control character', 'Anna\u0001'],
    ['the last C0 control character', 'Anna\u001f'],
    ['a delete', 'Anna\u007f'],
    ['the first C1 control character', 'Anna\u0080'],
    ['a next-line control character', 'Anna\u0085Klik hier'],
    ['the last C1 control character', 'Anna\u009f'],
    ['a line separator', 'Anna\u2028Klik hier'],
    ['a paragraph separator', 'Anna\u2029Klik hier'],
    ['a left-to-right embedding', 'Anna\u202a'],
    ['a right-to-left override', 'Anna\u202e'],
    ['a direction isolate', 'Anna\u2066'],
    ['the end of a direction isolate', 'Anna\u2069'],
    ['a left-to-right mark', 'Anna\u200e'],
    ['a right-to-left mark', 'Anna\u200f'],
    ['an Arabic letter mark', 'Anna\u061c'],
  ])('refuses a name with %s', async (_what, name) => {
    const [first] = await twoOrganisations();

    await expect(accountIn(first, { name })).resolves.toEqual({
      code: '23514',
      constraint: 'accounts_name_no_control',
    });
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
  ])('refuses a name that is %s', async (_what, name) => {
    const [first] = await twoOrganisations();

    await expect(accountIn(first, { name })).resolves.toEqual({
      code: '23514',
      constraint: 'accounts_name_not_blank',
    });
  });

  it.each([
    ['letters beyond ASCII', 'Zoë Ølstad-Çelik Jr.'],
    ['a space, the first character past the C0 control characters', 'Anna de Vries'],
    ['a tilde, the last character before the delete', 'Anna~'],
    ['a no-break space, the first character past the C1 control characters', 'Anna\u00a0de Vries'],
    ['a zero-width joiner', 'Anna\u200dB'],
    ['the character before the line separator', 'Anna\u2027B'],
    ['the character past the right-to-left override', 'Anna\u202fB'],
  ])('accepts a name with %s', async (_what, name) => {
    const [first] = await twoOrganisations();

    const account = await makeAccount(first, { name });

    expect(account.name).toBe(name);
  });

  it.each([
    ['a client', { role: 'client' }],
    ['a physio', { role: 'practitioner', roleLabel: 'physio' }],
    ['a strength trainer', { role: 'practitioner', roleLabel: 'strength_trainer' }],
    ['a technique analyst', { role: 'practitioner', roleLabel: 'technique_analyst' }],
    ['Dutch', { language: 'nl' }],
    ['English', { language: 'en' }],
    ['the state invited', { state: 'invited' }],
    ['the state active', { state: 'active' }],
    ['the state withdrawn', { state: 'withdrawn' }],
    ['the state deactivated', { state: 'deactivated' }],
  ] as const)('accepts an account that is %s', async (_what, fields) => {
    const [first] = await twoOrganisations();

    const account = await makeAccount(first, fields);

    expect(account).toMatchObject(fields);
  });

  it.each(['full', 'second_step', 'setup'] as const)(
    'accepts a session of the kind %s',
    async (kind) => {
      const [first] = await twoOrganisations();

      const session = await makeSession(await makeAccount(first), { expiresAt: inAWeek, kind });

      expect(session.kind).toBe(kind);
    },
  );

  it.each([
    ['role', { role: 'admin' }, 'accounts_role_values'],
    ['language', { language: 'de' }, 'accounts_language_values'],
    ['state', { state: 'gone' }, 'accounts_state_values'],
    ['role label', { role: 'practitioner', roleLabel: 'surgeon' }, 'accounts_role_label_values'],
  ])('refuses a %s outside its values', async (_what, fields, constraint) => {
    const [first] = await twoOrganisations();

    await expect(accountIn(first, fields as AccountOptions)).resolves.toEqual({
      code: '23514',
      constraint,
    });
  });

  it('refuses a role label on a client and a practitioner without one', async () => {
    const [first] = await twoOrganisations();

    for (const fields of [
      { role: 'client', roleLabel: 'physio' },
      { role: 'practitioner', roleLabel: null },
    ] as const) {
      await expect(accountIn(first, fields)).resolves.toEqual({
        code: '23514',
        constraint: 'accounts_role_label_practitioners',
      });
    }
  });

  it('refuses the owner mark on a client', async () => {
    const [first] = await twoOrganisations();

    await expect(accountIn(first, { role: 'client', isOwner: true })).resolves.toEqual({
      code: '23514',
      constraint: 'accounts_owner_practitioner',
    });
  });

  it('refuses a second owner in an organisation, and accepts an owner in each of two', async () => {
    const [first, second] = await twoOrganisations();
    await makeAccount(first, { role: 'practitioner', isOwner: true });
    await makeAccount(second, { role: 'practitioner', isOwner: true });

    await expect(accountIn(first, { role: 'practitioner', isOwner: true })).resolves.toEqual({
      code: '23505',
      constraint: 'accounts_one_owner',
    });
  });

  const stored = { secondStepSecret: Buffer.alloc(60, 1), secondStepKeyId: 'local-1' };

  it.each([
    ['a secret without its key id', { secondStepSecret: stored.secondStepSecret }, 'key'],
    ['a key id without a secret', { secondStepKeyId: stored.secondStepKeyId }, 'key'],
    ['a confirmation without a secret', { secondStepConfirmedAt: moment }, 'confirmed'],
    ['a last accepted step without a secret', { secondStepLastCounter: 58_846_667 }, 'counter'],
    ['a last accepted step below zero', { ...stored, secondStepLastCounter: -1 }, 'counter'],
  ])('refuses %s', async (_what, fields, check) => {
    const [first] = await twoOrganisations();

    await expect(accountIn(first, { role: 'practitioner', ...fields })).resolves.toEqual({
      code: '23514',
      constraint: `accounts_second_step_${check}`,
    });
  });

  it.each([
    ['a secret with its key id, not yet confirmed', stored],
    ['a confirmed secret', { ...stored, secondStepConfirmedAt: moment }],
    [
      'a confirmed secret with the step zero',
      { ...stored, secondStepConfirmedAt: moment, secondStepLastCounter: 0 },
    ],
    [
      'a confirmed secret with a later step',
      { ...stored, secondStepConfirmedAt: moment, secondStepLastCounter: 58_846_667 },
    ],
  ])('accepts %s', async (_what, fields) => {
    const [first] = await twoOrganisations();

    const account = await makeAccount(first, { role: 'practitioner', ...fields });

    expect(account).toMatchObject(fields);
  });

  it('takes the last accepted step away with the secret, in one statement', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, {
      role: 'practitioner',
      ...stored,
      secondStepConfirmedAt: moment,
      secondStepLastCounter: 58_846_667,
    });
    const clear = (columns: SQL) =>
      inOrganisation(first, (tx) =>
        tx.execute(sql`update accounts set ${columns} where id = ${account.id}`),
      );

    await expect(
      refusal(
        clear(
          sql`second_step_secret = null, second_step_key_id = null, second_step_confirmed_at = null`,
        ),
      ),
    ).resolves.toEqual({ code: '23514', constraint: 'accounts_second_step_counter' });
    await clear(
      sql`second_step_secret = null, second_step_key_id = null, second_step_confirmed_at = null, second_step_last_counter = null`,
    );

    expect(await ownerRow('accounts', account.id)).toMatchObject({
      second_step_secret: null,
      second_step_last_counter: null,
    });
  });

  it.each(['invitations', 'password_resets', 'second_step_links', 'sessions'])(
    'refuses on %s a token hash that is not 32 bytes, and one that is already stored',
    async (table) => {
      const [first] = await twoOrganisations();
      const account = await makeAccount(first, { role: 'practitioner' });
      const spec = organisationTables.find((candidate) => candidate.table === table);
      const insert = (hash: Buffer) =>
        ownerDb().transaction(
          (tx) => spec?.insert(tx, first.id, account.id, hash) ?? Promise.resolve(),
        );
      const stored = tokenHash(newToken());
      await insert(stored);

      await expect(refusal(insert(Buffer.alloc(31, 1)))).resolves.toEqual({
        code: '23514',
        constraint: `${table}_token_hash_length`,
      });
      await expect(refusal(insert(stored))).resolves.toEqual({
        code: '23505',
        constraint: `${table}_token_hash_unique`,
      });
    },
  );

  it('refuses a recovery code hash and an address hash that are not 32 bytes', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });

    await expect(
      refusal(
        workerOwnerPool().query(
          'insert into recovery_codes (organisation_id, account_id, code_hash) values ($1, $2, $3)',
          [first.id, account.id, Buffer.alloc(33, 1)],
        ),
      ),
    ).resolves.toEqual({ code: '23514', constraint: 'recovery_codes_code_hash_length' });
    await expect(
      refusal(
        workerOwnerPool().query(
          'insert into sign_in_attempts (address_hash, failed_at) values ($1, $2)',
          [Buffer.alloc(31, 1), moment],
        ),
      ),
    ).resolves.toEqual({ code: '23514', constraint: 'sign_in_attempts_address_hash_length' });
  });

  it('refuses a session of another kind and a negative count of failed checks', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);

    await expect(
      refusal(makeSession(account, { expiresAt: inAWeek, kind: 'other' as 'full' })),
    ).resolves.toEqual({ code: '23514', constraint: 'sessions_kind_values' });
    await expect(
      refusal(makeSession(account, { expiresAt: inAWeek, failedChecks: -1 })),
    ).resolves.toEqual({ code: '23514', constraint: 'sessions_failed_checks_not_negative' });
  });

  it('gives a new session no failed checks, and no table a time the database chose', async () => {
    const [first] = await twoOrganisations();
    const session = await makeSession(await makeAccount(first), { expiresAt: inAWeek });
    const { rows } = await workerOwnerPool().query(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public' and column_default is not null
          and data_type like 'timestamp%'`,
    );

    expect(session.failedChecks).toBe(0);
    expect(rows).toEqual([]);
  });
});

describe('the factories', () => {
  it('make each row kind in the organisation given', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });

    const rows = [
      account,
      await makeInvitation(account, { expiresAt: inAWeek }),
      await makePasswordReset(account, linkTimes),
      await makeSecondStepLink(account, linkTimes),
      await makeSession(account, { expiresAt: inAWeek }),
      await makeRecoveryCode(account),
    ];

    expect(rows.map((row) => row.organisationId)).toEqual(rows.map(() => first.id));
    expect(rows.slice(1).map((row) => (row as { accountId: string }).accountId)).toEqual(
      rows.slice(1).map(() => account.id),
    );
  });

  it('store a real hash of the password given, or the hash given', async () => {
    const [first] = await twoOrganisations();

    const hashed = await makeAccount(first, { password: 'een lange zin als wachtwoord' });
    const given = await makeAccount(first, { passwordHash: hashed.passwordHash ?? '' });

    expect(hashed.passwordHash).toMatch(/^\$argon2id\$/);
    await expect(verify(hashed.passwordHash, 'een lange zin als wachtwoord')).resolves.toBe(true);
    expect(given.passwordHash).toBe(hashed.passwordHash);
    expect((await makeAccount(first)).passwordHash).toBeNull();
  });

  it('store a confirmed second step whose secret the local key opens for that account', async () => {
    const [first] = await twoOrganisations();

    const account = await makeAccount(first, {
      role: 'practitioner',
      secondStep: { secret, confirmedAt: moment, lastStep: 59_000_000 },
    });

    const key = Buffer.from(LOCAL_SECOND_STEP_KEY, 'base64');
    expect(decryptSecret(account.secondStepSecret ?? Buffer.alloc(0), key, account.id)).toBe(
      secret,
    );
    expect(account.secondStepKeyId).toBe(LOCAL_SECOND_STEP_KEY_ID);
    expect(account.secondStepConfirmedAt).toEqual(moment);
    expect(account.secondStepLastCounter).toBe(59_000_000);
  });

  it('store the hash of the token or code they return, never its text', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { role: 'practitioner' });

    const links = [
      await makeInvitation(account, { expiresAt: inAWeek }),
      await makePasswordReset(account, linkTimes),
      await makeSecondStepLink(account, linkTimes),
      await makeSession(account, { expiresAt: inAWeek }),
    ];
    const code = await makeRecoveryCode(account, { code: 'ABCD-EFGH-JKMN-PQRS' });

    for (const link of links) {
      expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(link.tokenHash).toEqual(tokenHash(link.token));
    }
    expect(code.codeHash).toEqual(recoveryCodeHash('ABCD-EFGH-JKMN-PQRS'));
  });

  it('write the times they are given and leave the others empty', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first);

    const reset = await makePasswordReset(account, { ...linkTimes, usedAt: moment });
    const session = await makeSession(account, { expiresAt: inAWeek, secondStepAt: moment });

    expect(reset).toMatchObject({ createdAt: moment, expiresAt: inAWeek, usedAt: moment });
    expect(reset.endedAt).toBeNull();
    expect(session).toMatchObject({ kind: 'full', expiresAt: inAWeek, secondStepAt: moment });
    expect(session.endedAt).toBeNull();
  });
});
