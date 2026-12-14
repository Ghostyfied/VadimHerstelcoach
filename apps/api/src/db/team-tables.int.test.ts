import { type SQL, sql } from 'drizzle-orm';
import { escapeIdentifier } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  idsOf,
  inOrganisation,
  ownerRow,
  ownerRows,
  refusal,
  workerAppPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeAuditEntry,
  makeMembership,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import type { Transaction } from './database.ts';
import { auditLog, teamMemberships } from './schema.ts';

const start = new Date('2026-12-13T09:00:00.000Z');
const later = new Date('2026-12-13T10:00:00.000Z');
const earlier = new Date('2026-12-13T08:00:00.000Z');

/** Runs `fn` as the application role, bound to `organisation`. */
function asApplication<T>(
  organisation: Organisation,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return inOrganisation(organisation, ({ tx }) => fn(tx));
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

/** `values` without the column `key`, so that an insert leaves the column to the database. */
function without<T extends object>(values: T, key: keyof T): T {
  return Object.fromEntries(Object.entries(values).filter(([name]) => name !== key)) as T;
}

/** Inserts a membership of `who`'s client and practitioner, or of the accounts given in their place. */
function insertMembership(
  tx: Transaction,
  organisation: Organisation,
  who: People,
  instead: { client?: Account; practitioner?: Account; addedBy?: Account } = {},
) {
  return tx.insert(teamMemberships).values({
    ...membershipValues(organisation, who),
    ...(instead.client && { clientAccountId: instead.client.id }),
    ...(instead.practitioner && { practitionerAccountId: instead.practitioner.id }),
    ...(instead.addedBy && { addedBy: instead.addedBy.id }),
  });
}

function insertEntry(
  tx: Transaction,
  organisation: Organisation,
  who: People,
  instead: Partial<ReturnType<typeof entryValues>> = {},
) {
  return tx.insert(auditLog).values({ ...entryValues(organisation, who), ...instead });
}

/** For each of the two tables: a row made through the owner role, and an insert as the caller. */
const teamTables = [
  {
    table: 'team_memberships' as const,
    make: async (organisation: Organisation) => {
      const { client, practitioner } = await people(organisation);
      return makeMembership(client, practitioner);
    },
    insert: (tx: Transaction, organisation: Organisation, who: People): Promise<unknown> =>
      insertMembership(tx, organisation, who),
  },
  {
    table: 'audit_log' as const,
    make: async (organisation: Organisation) => {
      const { client, owner, practitioner } = await people(organisation);
      return makeAuditEntry(owner, {
        createdAt: start,
        clientAccountId: client.id,
        subjectAccountId: practitioner.id,
      });
    },
    insert: (tx: Transaction, organisation: Organisation, who: People): Promise<unknown> =>
      insertEntry(tx, organisation, who),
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
});

describe('the account references of the team tables, with two organisations', () => {
  it.each([
    ['client', 'team_memberships_client_fk', (other: People) => ({ client: other.client })],
    [
      'practitioner',
      'team_memberships_practitioner_fk',
      (other: People) => ({ practitioner: other.practitioner }),
    ],
    ['adder', 'team_memberships_added_by_fk', (other: People) => ({ addedBy: other.practitioner })],
  ])(
    "refuse a membership of one organisation whose %s is the other organisation's account",
    async (_what, constraint, instead) => {
      const [first, second] = await twoOrganisations();
      const own = await people(first);
      const other = await people(second);

      const refused = await refusal(
        asApplication(first, (tx) => insertMembership(tx, first, own, instead(other))),
      );

      expect(refused).toMatchObject({ code: '23503', constraint });
      expect(await ownerRows('team_memberships', first)).toEqual([]);
    },
  );

  it.each([
    ['actor', 'audit_log_actor_fk', (other: People) => ({ actorAccountId: other.owner.id })],
    ['client', 'audit_log_client_fk', (other: People) => ({ clientAccountId: other.client.id })],
    [
      'subject',
      'audit_log_subject_fk',
      (other: People) => ({ subjectAccountId: other.practitioner.id }),
    ],
  ])(
    "refuse an audit-log entry of one organisation whose %s is the other organisation's account",
    async (_what, constraint, instead) => {
      const [first, second] = await twoOrganisations();
      const own = await people(first);
      const other = await people(second);

      const refused = await refusal(
        asApplication(first, (tx) => insertEntry(tx, first, own, instead(other))),
      );

      expect(refused).toMatchObject({ code: '23503', constraint });
      expect(await ownerRows('audit_log', first)).toEqual([]);
    },
  );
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

  it.each([
    ['clientAccountId', 'client_account_id'],
    ['practitionerAccountId', 'practitioner_account_id'],
    ['addedBy', 'added_by'],
    ['startedAt', 'started_at'],
  ] as const)('refuses a membership with no %s', async (key, column) => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(teamMemberships).values(without(membershipValues(first, who), key)),
      ),
    );

    expect(refused).toMatchObject({ code: '23502', table: 'team_memberships', column });
    expect(await ownerRows('team_memberships', first)).toEqual([]);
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

  it('cannot update any column but the two of an end, also of an open membership', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const membership = await makeMembership(who.client, who.practitioner);
    const before = await ownerRow('team_memberships', membership.id);

    for (const column of [
      'client_account_id',
      'client_role',
      'practitioner_account_id',
      'practitioner_role',
      'started_at',
      'added_by',
      'organisation_id',
      'id',
    ]) {
      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update team_memberships set ${sql.identifier(column)} = ${sql.identifier(column)}
                 where id = ${membership.id}`,
          ),
        ),
      );

      expect(refused, column).toMatchObject({ code: '42501' });
    }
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
    // The application role holds no EXECUTE on the trigger's function (the schema checks pin
    // that), and the trigger fires all the same, for an update that changes nothing too.
    ['nothing changed', (_who: People) => sql`ended_at = ended_at`],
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

  it.each([
    ['createdAt', 'created_at'],
    ['actorAccountId', 'actor_account_id'],
    ['action', 'action'],
  ] as const)('refuses an entry with no %s', async (key, column) => {
    const [first] = await twoOrganisations();
    const who = await people(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(auditLog).values(without(entryValues(first, who), key)),
      ),
    );

    expect(refused).toMatchObject({ code: '23502', table: 'audit_log', column });
    expect(await ownerRows('audit_log', first)).toEqual([]);
  });

  it('cannot update any column of an entry', async () => {
    const [first] = await twoOrganisations();
    const who = await people(first);
    const entry = await makeAuditEntry(who.owner, { createdAt: start });
    const before = await ownerRow('audit_log', entry.id);

    for (const column of [
      'action',
      'actor_account_id',
      'client_account_id',
      'subject_account_id',
      'created_at',
    ]) {
      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update audit_log set ${sql.identifier(column)} = ${sql.identifier(column)}
                 where id = ${entry.id}`,
          ),
        ),
      );

      expect(refused, column).toMatchObject({ code: '42501' });
    }
    expect(await ownerRow('audit_log', entry.id)).toEqual(before);
  });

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
