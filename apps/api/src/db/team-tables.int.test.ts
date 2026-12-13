import { type SQL, sql } from 'drizzle-orm';
import { escapeIdentifier } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  inOrganisation,
  ownerRows,
  workerAppPool,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeAuditEntry,
  makeMembership,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { APPLICATION_ROLE } from '../../test-support/local-settings.ts';
import type { Transaction } from './database.ts';
import { auditLog, teamMemberships } from './schema.ts';

const start = new Date('2026-12-13T09:00:00.000Z');
const later = new Date('2026-12-13T10:00:00.000Z');
const earlier = new Date('2026-12-13T08:00:00.000Z');

/** The error the database answered a refused statement with, read from the driver's error. */
async function refusal(work: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await work;
  } catch (error) {
    return ((error as { cause?: unknown }).cause ?? error) as Record<string, unknown>;
  }
  throw new Error('The statement was not refused.');
}

/** Runs `fn` as the application role, bound to `organisation`. */
function asApplication<T>(
  organisation: Organisation,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return inOrganisation(organisation, ({ tx }) => fn(tx));
}

/** One row of `table`, every column, read through the owner role. */
async function ownerRow(table: string, id: string): Promise<Record<string, unknown> | undefined> {
  const { rows } = await workerOwnerPool().query(
    `select * from ${escapeIdentifier(table)} where id = $1`,
    [id],
  );
  return rows[0];
}

async function idsOf(tx: Transaction, table: string): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(
    sql`select id from ${sql.identifier(table)} order by id`,
  );
  return rows.map((row) => row.id);
}

/** A client and two practitioners of `organisation`, the first of them its owner. */
async function people(organisation: Organisation) {
  return {
    client: await makeAccount(organisation, { role: 'client' }),
    owner: await makeAccount(organisation, { role: 'practitioner', isOwner: true }),
    practitioner: await makeAccount(organisation, { role: 'practitioner' }),
  };
}

type People = Awaited<ReturnType<typeof people>>;

function membershipValues(organisation: Organisation, { client, practitioner }: People) {
  return {
    organisationId: organisation.id,
    clientAccountId: client.id,
    practitionerAccountId: practitioner.id,
    startedAt: start,
    addedBy: practitioner.id,
  };
}

function entryValues(organisation: Organisation, { client, owner, practitioner }: People) {
  return {
    organisationId: organisation.id,
    action: 'team_member_added' as const,
    actorAccountId: owner.id,
    clientAccountId: client.id,
    subjectAccountId: practitioner.id,
    createdAt: start,
  };
}

type TeamTable = {
  table: 'team_memberships' | 'audit_log';
  /** A row of this table in `organisation`, made through the owner role. */
  make(organisation: Organisation): Promise<{ id: string }>;
  /** Inserts a row for `organisation` about `who`, with `change` applied to its values. */
  insert(
    tx: Transaction,
    organisation: Organisation,
    who: People,
    change?: Record<string, string>,
  ): Promise<unknown>;
  /** Each reference to an account: its constraint and the column that holds the account. */
  references: { constraint: string; column: string }[];
};

const teamTables: TeamTable[] = [
  {
    table: 'team_memberships',
    make: async (organisation) => {
      const { client, practitioner } = await people(organisation);
      return makeMembership(client, practitioner);
    },
    insert: (tx, organisation, who, change = {}) =>
      tx.insert(teamMemberships).values({ ...membershipValues(organisation, who), ...change }),
    references: [
      { constraint: 'team_memberships_client_fk', column: 'clientAccountId' },
      { constraint: 'team_memberships_practitioner_fk', column: 'practitionerAccountId' },
      { constraint: 'team_memberships_added_by_fk', column: 'addedBy' },
    ],
  },
  {
    table: 'audit_log',
    make: async (organisation) => {
      const { client, owner, practitioner } = await people(organisation);
      return makeAuditEntry(owner, {
        createdAt: start,
        clientAccountId: client.id,
        subjectAccountId: practitioner.id,
      });
    },
    insert: (tx, organisation, who, change = {}) =>
      tx.insert(auditLog).values({ ...entryValues(organisation, who), ...change }),
    references: [
      { constraint: 'audit_log_actor_fk', column: 'actorAccountId' },
      { constraint: 'audit_log_client_fk', column: 'clientAccountId' },
      { constraint: 'audit_log_subject_fk', column: 'subjectAccountId' },
    ],
  },
];

describe.each(teamTables)('$table, with two organisations', (spec) => {
  it('gives the application role no row outside an organisation context', async () => {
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

    await expect(asApplication(first, (tx) => idsOf(tx, spec.table))).resolves.toEqual([own.id]);
  });

  it("refuses, by its policy, a row for the other organisation from inside one organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    const others = await people(second);
    const before = await ownerRows(spec.table, second);

    const refused = await refusal(asApplication(first, (tx) => spec.insert(tx, second, others)));

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRows(spec.table, second)).toEqual(before);
  });

  it.each(spec.references)(
    "refuses a row of one organisation whose $column names the other organisation's account",
    async ({ constraint, column }) => {
      const [first, second] = await twoOrganisations();
      const own = await people(first);
      const other = (await people(second))[
        column === 'clientAccountId' ? 'client' : 'practitioner'
      ];

      const refused = await refusal(
        asApplication(first, (tx) => spec.insert(tx, first, own, { [column]: other.id })),
      );

      expect(refused).toMatchObject({ code: '23503', constraint });
      expect(await ownerRows(spec.table, first)).toEqual([]);
    },
  );

  it('accepts the row when every account it names is of its own organisation', async () => {
    const [first] = await twoOrganisations();

    await asApplication(first, async (tx) => spec.insert(tx, first, await people(first)));

    await expect(asApplication(first, (tx) => idsOf(tx, spec.table))).resolves.toHaveLength(1);
  });
});

describe('team_memberships, with two organisations, changed by the application role', () => {
  it("ends, by an update aimed at the other organisation's membership, nothing, while the same update ends its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await people(first);
    const ownMembership = await makeMembership(own.client, own.practitioner);
    const others = await people(second);
    const otherMembership = await makeMembership(others.client, others.practitioner);
    const before = await ownerRows('team_memberships', second);

    const ended = await asApplication(first, async (tx) => {
      const end = async (id: string) =>
        (
          await tx.execute(
            sql`update team_memberships set ended_at = ${later}, ended_by = ${own.owner.id}
                 where id = ${id} returning id`,
          )
        ).rows;
      return { other: await end(otherMembership.id), own: await end(ownMembership.id) };
    });

    expect(ended).toEqual({ other: [], own: [{ id: ownMembership.id }] });
    expect(await ownerRows('team_memberships', second)).toEqual(before);
  });

  it("refuses an end written by the other organisation's account", async () => {
    const [first, second] = await twoOrganisations();
    const own = await people(first);
    const membership = await makeMembership(own.client, own.practitioner);
    const other = (await people(second)).owner;

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(
          sql`update team_memberships set ended_at = ${later}, ended_by = ${other.id}
               where id = ${membership.id}`,
        ),
      ),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'team_memberships_ended_by_fk' });
    expect(await ownerRow('team_memberships', membership.id)).toMatchObject({
      ended_at: null,
      ended_by: null,
    });
  });
});

describe('team_memberships, written by the application role', () => {
  it('stores a membership with the role of each account in its role column', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const [row] = await asApplication(first, (tx) =>
      tx.insert(teamMemberships).values(membershipValues(first, who)).returning(),
    );

    expect(row).toMatchObject({
      clientAccountId: who.client.id,
      clientRole: 'client',
      practitionerAccountId: who.practitioner.id,
      practitionerRole: 'practitioner',
      startedAt: start,
      endedAt: null,
      endedBy: null,
    });
  });

  it('refuses a membership that names a practitioner as its client', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const refused = await refusal(
      asApplication(first, (tx) => insertMembership(tx, first, who, { client: who.owner })),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'team_memberships_client_fk' });
  });

  it('refuses a membership that names a client as its practitioner', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const otherClient = await makeAccount(first, { role: 'client' });

    const refused = await refusal(
      asApplication(first, (tx) => insertMembership(tx, first, who, { practitioner: otherClient })),
    );

    expect(refused).toMatchObject({
      code: '23503',
      constraint: 'team_memberships_practitioner_fk',
    });
  });

  it.each([
    ['clientRole', 'practitioner', 'team_memberships_client_role_value'],
    ['practitionerRole', 'client', 'team_memberships_practitioner_role_value'],
  ] as const)('refuses %s set to %s', async (column, role, constraint) => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(teamMemberships).values({ ...membershipValues(first, who), [column]: role }),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint });
  });

  it('refuses a second open membership of the same practitioner on the same team', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    await makeMembership(who.client, who.practitioner);

    const refused = await refusal(asApplication(first, (tx) => insertMembership(tx, first, who)));

    expect(refused).toMatchObject({ code: '23505', constraint: 'team_memberships_one_open' });
    expect(await ownerRows('team_memberships', first)).toHaveLength(1);
  });

  it('accepts a new membership of a pair whose earlier one has ended, and the same practitioner on another team', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    await makeMembership(who.client, who.practitioner, { endedAt: earlier, startedAt: earlier });
    const otherClient = await makeAccount(first, { role: 'client' });

    await asApplication(first, async (tx) => {
      await insertMembership(tx, first, who);
      await insertMembership(tx, first, who, { client: otherClient });
    });

    expect(await ownerRows('team_memberships', first)).toHaveLength(3);
  });

  it.each([
    ['a time without who', (_who: People) => sql`ended_at = ${later}`],
    ['who without a time', (who: People) => sql`ended_by = ${who.owner.id}`],
  ])('refuses an end with %s', async (_what, assignment: (who: People) => SQL) => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const membership = await makeMembership(who.client, who.practitioner, { startedAt: start });

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(sql`update team_memberships set ${assignment(who)} where id = ${membership.id}`),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint: 'team_memberships_end_complete' });
  });

  it('refuses an end before the start, and accepts one at the start', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const membership = await makeMembership(who.client, who.practitioner, { startedAt: start });
    const end = (at: Date) =>
      asApplication(first, (tx) =>
        tx.execute(
          sql`update team_memberships set ended_at = ${at}, ended_by = ${who.owner.id}
               where id = ${membership.id}`,
        ),
      );

    await expect(refusal(end(earlier))).resolves.toMatchObject({
      code: '23514',
      constraint: 'team_memberships_end_not_before_start',
    });
    await end(start);

    expect(await ownerRow('team_memberships', membership.id)).toMatchObject({ ended_at: start });
  });

  it.each([
    'client_account_id',
    'client_role',
    'practitioner_account_id',
    'practitioner_role',
    'started_at',
    'added_by',
    'organisation_id',
    'id',
  ])('cannot update %s, also of an open membership', async (column) => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const membership = await makeMembership(who.client, who.practitioner);
    const before = await ownerRow('team_memberships', membership.id);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(
          sql`update team_memberships set ${sql.identifier(column)} = ${sql.identifier(column)}
               where id = ${membership.id}`,
        ),
      ),
    );

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRow('team_memberships', membership.id)).toEqual(before);
  });

  it.each([
    ['an open membership', null],
    ['an ended membership', later],
  ])('cannot delete %s', async (_what, endedAt) => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const membership = await makeMembership(who.client, who.practitioner, { endedAt });

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(sql`delete from team_memberships where id = ${membership.id}`),
      ),
    );

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRow('team_memberships', membership.id)).toBeDefined();
  });
});

describe('team_memberships, once ended', () => {
  const refusedByTrigger = {
    code: '23000',
    message: 'an ended team membership cannot be changed',
  };

  async function endedMembership() {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const membership = await makeMembership(who.client, who.practitioner, {
      startedAt: start,
      endedAt: later,
      endedBy: who.owner,
    });
    return { first, who, membership };
  }

  it.each([
    ['its end moved', (_who: People) => sql`ended_at = ${new Date('2026-12-14T09:00:00.000Z')}`],
    ['who ended it changed', (who: People) => sql`ended_by = ${who.practitioner.id}`],
    ['its end undone', (_who: People) => sql`ended_at = null, ended_by = null`],
  ])(
    'refuses, by its trigger, an update with %s',
    async (_what, assignment: (who: People) => SQL) => {
      const { first, who, membership } = await endedMembership();
      const before = await ownerRow('team_memberships', membership.id);

      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update team_memberships set ${assignment(who)} where id = ${membership.id}`,
          ),
        ),
      );

      expect(refused).toMatchObject(refusedByTrigger);
      expect(await ownerRow('team_memberships', membership.id)).toEqual(before);
    },
  );

  it("refuses the update though the application role may not execute the trigger's function", async () => {
    const { first, membership } = await endedMembership();
    const { rows } = await workerOwnerPool().query<{ allowed: boolean }>(
      `select has_function_privilege($1, 'public.team_membership_end_is_final()', 'EXECUTE') as allowed`,
      [APPLICATION_ROLE],
    );

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(
          sql`update team_memberships set ended_at = ended_at where id = ${membership.id}`,
        ),
      ),
    );

    expect(rows).toEqual([{ allowed: false }]);
    expect(refused).toMatchObject(refusedByTrigger);
  });
});

describe('audit_log, written by the application role', () => {
  it('stores an entry with the time it is given, and one that names no client or subject', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const stored = await asApplication(first, async (tx) => [
      ...(await tx.insert(auditLog).values(entryValues(first, who)).returning()),
      ...(await tx
        .insert(auditLog)
        .values({ ...entryValues(first, who), clientAccountId: null, subjectAccountId: null })
        .returning()),
    ]);

    expect(stored).toEqual([
      expect.objectContaining({
        action: 'team_member_added',
        actorAccountId: who.owner.id,
        clientAccountId: who.client.id,
        subjectAccountId: who.practitioner.id,
        createdAt: start,
      }),
      expect.objectContaining({ clientAccountId: null, subjectAccountId: null, createdAt: start }),
    ]);
  });

  it.each(['action', 'actor_account_id', 'client_account_id', 'subject_account_id', 'created_at'])(
    'cannot update %s of an entry',
    async (column) => {
      const [first] = await twoOrganisations();
      const who = await people(first);
      const entry = await makeAuditEntry(who.owner, { createdAt: start });
      const before = await ownerRow('audit_log', entry.id);

      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update audit_log set ${sql.identifier(column)} = ${sql.identifier(column)}
               where id = ${entry.id}`,
          ),
        ),
      );

      expect(refused).toMatchObject({ code: '42501' });
      expect(await ownerRow('audit_log', entry.id)).toEqual(before);
    },
  );

  it('cannot delete an entry', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const entry = await makeAuditEntry(who.owner, { createdAt: start });

    const refused = await refusal(
      asApplication(first, (tx) => tx.execute(sql`delete from audit_log where id = ${entry.id}`)),
    );

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRow('audit_log', entry.id)).toBeDefined();
  });
});

describe('the factories of the team tables', () => {
  it('make an open membership, added by its practitioner, in the organisation of its client', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const membership = await makeMembership(who.client, who.practitioner);

    expect(membership).toMatchObject({
      organisationId: first.id,
      clientAccountId: who.client.id,
      practitionerAccountId: who.practitioner.id,
      addedBy: who.practitioner.id,
      endedAt: null,
      endedBy: null,
    });
  });

  it('make an ended membership, ended by its practitioner unless told otherwise', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const byPractitioner = await makeMembership(who.client, who.practitioner, { endedAt: later });
    const byOwner = await makeMembership(who.client, who.practitioner, {
      startedAt: start,
      endedAt: later,
      addedBy: who.owner,
      endedBy: who.owner,
    });

    expect(byPractitioner).toMatchObject({ endedAt: later, endedBy: who.practitioner.id });
    expect(byOwner).toMatchObject({
      startedAt: start,
      endedAt: later,
      addedBy: who.owner.id,
      endedBy: who.owner.id,
    });
  });

  it('make an audit-log entry of the actor, with the time given', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const entry = await makeAuditEntry(who.owner, {
      createdAt: start,
      action: 'team_member_removed',
      clientAccountId: who.client.id,
    });

    expect(entry).toMatchObject({
      organisationId: first.id,
      actorAccountId: who.owner.id,
      action: 'team_member_removed',
      clientAccountId: who.client.id,
      subjectAccountId: null,
      createdAt: start,
    });
  });
});

/** Inserts a membership of `who`'s client and practitioner, or of the accounts given in their place. */
function insertMembership(
  tx: Transaction,
  organisation: Organisation,
  who: People,
  instead: { client?: Account; practitioner?: Account } = {},
) {
  return tx.insert(teamMemberships).values(
    membershipValues(organisation, {
      ...who,
      client: instead.client ?? who.client,
      practitioner: instead.practitioner ?? who.practitioner,
    }),
  );
}
