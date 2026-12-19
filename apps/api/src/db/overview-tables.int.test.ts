import { type SQL, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { escapeIdentifier } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  inOrganisation,
  ownerRow,
  ownerRows,
  refusal,
  workerAppPool,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeHandledMark,
  makeInactivityDays,
  makeOrganisation,
  makeTrajectory,
  type Organisation,
  type Trajectory,
  twoOrganisations,
} from '../../test-support/factories.ts';
import type { Transaction } from './database.ts';
import { clientInactivityDays, handledMarks, trajectories, trajectoryChanges } from './schema.ts';

const start = new Date('2026-12-18T09:00:00.000Z');
const later = new Date('2026-12-18T10:00:00.000Z');
const earlier = new Date('2026-12-18T08:00:00.000Z');

/** Runs `fn` as the application role, bound to `organisation`. */
function asApplication<T>(
  organisation: Organisation,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return inOrganisation(organisation, ({ tx }) => fn(tx));
}

/** A practitioner and two clients of `organisation`. */
async function people(organisation: { readonly id: string }) {
  return {
    practitioner: await makeAccount(organisation, { role: 'practitioner' }),
    client: await makeAccount(organisation),
    otherClient: await makeAccount(organisation),
  };
}

type People = Awaited<ReturnType<typeof people>>;

type TrajectoryValues = typeof trajectories.$inferInsert;
type ChangeValues = typeof trajectoryChanges.$inferInsert;
type MarkValues = typeof handledMarks.$inferInsert;
type DaysValues = typeof clientInactivityDays.$inferInsert;

function trajectoryValues(
  client: Account,
  practitioner: Account,
  fields: Partial<TrajectoryValues> = {},
): TrajectoryValues {
  return {
    organisationId: client.organisationId,
    clientAccountId: client.id,
    slot: 'current',
    startDate: '2026-12-21',
    endDate: '2027-03-14',
    startedBy: practitioner.id,
    startedAt: start,
    ...fields,
  };
}

function changeValues(
  trajectory: Trajectory,
  practitioner: Account,
  fields: Partial<ChangeValues> = {},
): ChangeValues {
  return {
    organisationId: trajectory.organisationId,
    clientAccountId: trajectory.clientAccountId,
    trajectoryId: trajectory.id,
    fromStartDate: trajectory.startDate,
    fromEndDate: trajectory.endDate,
    toStartDate: trajectory.startDate,
    toEndDate: '2026-04-26',
    changedBy: practitioner.id,
    changedAt: start,
    ...fields,
  };
}

function markValues(
  client: Account,
  practitioner: Account,
  fields: Partial<MarkValues> = {},
): MarkValues {
  return {
    organisationId: client.organisationId,
    clientAccountId: client.id,
    upTo: earlier,
    markedBy: practitioner.id,
    markedAt: start,
    ...fields,
  };
}

function daysValues(
  client: Account,
  practitioner: Account,
  fields: Partial<DaysValues> = {},
): DaysValues {
  return {
    organisationId: client.organisationId,
    clientAccountId: client.id,
    days: 10,
    setBy: practitioner.id,
    setAt: start,
    ...fields,
  };
}

// A role column of a client given another role, which the type of the column does not allow.
const asPractitioner = 'practitioner' as 'client';

type OverviewTable =
  | 'trajectories'
  | 'trajectory_changes'
  | 'handled_marks'
  | 'client_inactivity_days';

/** The keys of the rows of `table` the transaction can read, in order. */
async function keysIn(tx: Transaction, table: OverviewTable, key: string) {
  const { rows } = await tx.execute<{ key: string }>(
    sql`select ${sql.identifier(key)} as key from ${sql.identifier(table)} order by 1`,
  );
  return rows.map((row) => row.key);
}

/**
 * For each of the four tables: its key, the keys of the rows the owner role makes for one client,
 * and an insert of a row of a client of `organisation`, made ready by making the rows it refers to.
 */
const fourTables = [
  {
    table: 'trajectories' as const,
    key: 'id',
    make: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      return [(await makeTrajectory(client, practitioner)).id];
    },
    insert: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      return (tx: Transaction) =>
        tx.insert(trajectories).values(trajectoryValues(client, practitioner));
    },
  },
  {
    table: 'trajectory_changes' as const,
    key: 'id',
    make: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      const trajectory = await makeTrajectory(client, practitioner);
      const rows = await drizzle({ client: workerOwnerPool() })
        .insert(trajectoryChanges)
        .values(changeValues(trajectory, practitioner))
        .returning();
      return rows.map((row) => row.id);
    },
    insert: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      const trajectory = await makeTrajectory(client, practitioner);
      return (tx: Transaction) =>
        tx.insert(trajectoryChanges).values(changeValues(trajectory, practitioner));
    },
  },
  {
    table: 'handled_marks' as const,
    key: 'id',
    make: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      return [(await makeHandledMark(client, practitioner)).id];
    },
    insert: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      return (tx: Transaction) => tx.insert(handledMarks).values(markValues(client, practitioner));
    },
  },
  {
    table: 'client_inactivity_days' as const,
    key: 'client_account_id',
    make: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      return [(await makeInactivityDays(client, practitioner)).clientAccountId];
    },
    insert: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      return (tx: Transaction) =>
        tx.insert(clientInactivityDays).values(daysValues(client, practitioner));
    },
  },
];

describe.each(fourTables)('$table, with two organisations', (spec) => {
  it('gives the application role no row outside an organisation context', async () => {
    const [first, second] = await twoOrganisations();
    await spec.make(first);
    await spec.make(second);

    const { rows } = await workerAppPool().query(`select * from ${escapeIdentifier(spec.table)}`);

    expect(rows).toEqual([]);
  });

  it("gives the application role inside one organisation's context that organisation's rows only", async () => {
    const [first, second] = await twoOrganisations();
    const own = await spec.make(first);
    await spec.make(second);

    await expect(asApplication(first, (tx) => keysIn(tx, spec.table, spec.key))).resolves.toEqual(
      own,
    );
  });

  it("refuses, by its policy, a row for the other organisation from inside one organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    const insert = await spec.insert(second);
    const before = await ownerRows(spec.table, second);

    const refused = await refusal(asApplication(first, (tx) => insert(tx)));

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRows(spec.table, second)).toEqual(before);
  });

  it('stores a row the application role inserts for its own organisation', async () => {
    const [first] = await twoOrganisations();
    const insert = await spec.insert(first);

    await asApplication(first, (tx) => insert(tx));

    expect(await ownerRows(spec.table, first)).toHaveLength(1);
  });

  it('cannot delete a row', async () => {
    const [first] = await twoOrganisations();
    await spec.make(first);
    const before = await ownerRows(spec.table, first);

    const refused = await refusal(
      asApplication(first, (tx) => tx.execute(sql`delete from ${sql.identifier(spec.table)}`)),
    );

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRows(spec.table, first)).toEqual(before);
  });
});

// The three tables with columns the application role may update, each with an update of every row
// that its grants and checks allow.
const updatableTables = [
  { table: 'trajectories' as const, key: 'id', set: sql`end_date = end_date + 1` },
  {
    table: 'handled_marks' as const,
    key: 'id',
    set: sql`undone_at = marked_at, undone_by = marked_by`,
  },
  { table: 'client_inactivity_days' as const, key: 'client_account_id', set: sql`days = 42` },
];

describe.each(updatableTables)('$table, updated across organisations', (spec) => {
  const made = fourTables.find((each) => each.table === spec.table);
  if (made === undefined) {
    throw new Error(`No rows are made for ${spec.table}.`);
  }

  it("changes no row of the other organisation from inside one organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    await made.make(second);
    const before = await ownerRows(spec.table, second);

    const changed = await asApplication(first, (tx) =>
      tx.execute(
        sql`update ${sql.identifier(spec.table)} set ${spec.set} returning ${sql.identifier(spec.key)}`,
      ),
    );

    expect(changed.rows).toEqual([]);
    expect(await ownerRows(spec.table, second)).toEqual(before);
  });

  it('changes the row of its own organisation with the same update, so the update is a real one', async () => {
    const [first] = await twoOrganisations();
    const own = await made.make(first);
    const before = await ownerRows(spec.table, first);

    const changed = await asApplication(first, (tx) =>
      tx.execute(
        sql`update ${sql.identifier(spec.table)} set ${spec.set} returning ${sql.identifier(spec.key)} as key`,
      ),
    );

    expect(changed.rows.map((row) => row.key)).toEqual(own);
    expect(await ownerRows(spec.table, first)).not.toEqual(before);
  });
});

describe('the overview tables, each row tied to its client and its authors by its references', () => {
  it("refuses a trajectory change that points at another client's trajectory", async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client, otherClient } = await people(first);
    const trajectory = await makeTrajectory(client, practitioner);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx
          .insert(trajectoryChanges)
          .values(changeValues(trajectory, practitioner, { clientAccountId: otherClient.id })),
      ),
    );

    expect(refused).toMatchObject({
      code: '23503',
      constraint: 'trajectory_changes_trajectory_fk',
    });
    expect(await ownerRows('trajectory_changes', first)).toEqual([]);
  });

  it("refuses a trajectory change that points at the other organisation's trajectory", async () => {
    const [first, second] = await twoOrganisations();
    const own = await people(first);
    const other = await people(second);
    const trajectory = await makeTrajectory(other.client, other.practitioner);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trajectoryChanges).values(
          changeValues(trajectory, own.practitioner, {
            organisationId: first.id,
            clientAccountId: own.client.id,
          }),
        ),
      ),
    );

    expect(refused).toMatchObject({
      code: '23503',
      constraint: 'trajectory_changes_trajectory_fk',
    });
  });

  /** For each author column: an insert by the application role naming `author` in it. */
  const authorColumns = [
    {
      what: 'a trajectory started',
      constraint: 'trajectories_started_by_fk',
      roleCheck: 'trajectories_started_by_role_value',
      insert: (tx: Transaction, p: People, author: Account, role?: 'client') =>
        tx.insert(trajectories).values(
          trajectoryValues(p.client, p.practitioner, {
            startedBy: author.id,
            ...(role && { startedByRole: role as 'practitioner' }),
          }),
        ),
    },
    {
      what: 'a trajectory ended',
      constraint: 'trajectories_ended_by_fk',
      roleCheck: 'trajectories_ended_by_role_value',
      insert: (tx: Transaction, p: People, author: Account, role?: 'client') =>
        tx.insert(trajectories).values(
          trajectoryValues(p.client, p.practitioner, {
            endedBy: author.id,
            endedAt: later,
            ...(role && { endedByRole: role as 'practitioner' }),
          }),
        ),
    },
    {
      what: 'a trajectory change made',
      constraint: 'trajectory_changes_changed_by_fk',
      roleCheck: 'trajectory_changes_changed_by_role_value',
      // An ended trajectory, so that a test can make one for each of its cases.
      insert: async (tx: Transaction, p: People, author: Account, role?: 'client') =>
        tx.insert(trajectoryChanges).values(
          changeValues(
            await makeTrajectory(p.client, p.practitioner, { endedAt: start }),
            p.practitioner,
            {
              changedBy: author.id,
              ...(role && { changedByRole: role as 'practitioner' }),
            },
          ),
        ),
    },
    {
      what: 'a mark made',
      constraint: 'handled_marks_marked_by_fk',
      roleCheck: 'handled_marks_marked_by_role_value',
      insert: (tx: Transaction, p: People, author: Account, role?: 'client') =>
        tx.insert(handledMarks).values(
          markValues(p.client, p.practitioner, {
            markedBy: author.id,
            ...(role && { markedByRole: role as 'practitioner' }),
          }),
        ),
    },
    {
      what: 'a mark undone',
      constraint: 'handled_marks_undone_by_fk',
      roleCheck: 'handled_marks_undone_by_role_value',
      insert: (tx: Transaction, p: People, author: Account, role?: 'client') =>
        tx.insert(handledMarks).values(
          markValues(p.client, p.practitioner, {
            undoneBy: author.id,
            undoneAt: later,
            ...(role && { undoneByRole: role as 'practitioner' }),
          }),
        ),
    },
    {
      what: "a client's inactivity days set",
      constraint: 'client_inactivity_days_set_by_fk',
      roleCheck: 'client_inactivity_days_set_by_role_value',
      insert: (tx: Transaction, p: People, author: Account, role?: 'client') =>
        tx.insert(clientInactivityDays).values(
          daysValues(p.client, p.practitioner, {
            setBy: author.id,
            ...(role && { setByRole: role as 'practitioner' }),
          }),
        ),
    },
  ];

  it.each(authorColumns)(
    'refuses $what by a client account, by the reference and by the role column',
    async ({ constraint, roleCheck, insert }) => {
      const [first] = await twoOrganisations();
      const who = await people(first);

      const byReference = await refusal(
        asApplication(first, (tx) => insert(tx, who, who.otherClient)),
      );
      const byRole = await refusal(
        asApplication(first, (tx) => insert(tx, who, who.otherClient, 'client')),
      );

      expect(byReference).toMatchObject({ code: '23503', constraint });
      expect(byRole).toMatchObject({ code: '23514', constraint: roleCheck });
    },
  );

  it.each(authorColumns)(
    "refuses $what by the other organisation's practitioner",
    async ({ constraint, insert }) => {
      const [first, second] = await twoOrganisations();
      const who = await people(first);
      const other = await people(second);

      const refused = await refusal(
        asApplication(first, (tx) => insert(tx, who, other.practitioner)),
      );

      expect(refused).toMatchObject({ code: '23503', constraint });
    },
  );

  it.each([
    [
      'trajectories',
      'trajectories_client_fk',
      (tx: Transaction, p: People) =>
        tx.insert(trajectories).values(trajectoryValues(p.practitioner, p.practitioner)),
    ],
    [
      'handled_marks',
      'handled_marks_client_fk',
      (tx: Transaction, p: People) =>
        tx.insert(handledMarks).values(markValues(p.practitioner, p.practitioner)),
    ],
    [
      'client_inactivity_days',
      'client_inactivity_days_client_fk',
      (tx: Transaction, p: People) =>
        tx.insert(clientInactivityDays).values(daysValues(p.practitioner, p.practitioner)),
    ],
  ] as const)(
    'refuses a row of %s whose client is a practitioner',
    async (_table, constraint, insert) => {
      const [first] = await twoOrganisations();
      const who = await people(first);

      const refused = await refusal(asApplication(first, (tx) => insert(tx, who)));

      expect(refused).toMatchObject({ code: '23503', constraint });
    },
  );

  it.each([
    [
      'trajectories',
      'trajectories_client_role_value',
      (tx: Transaction, p: People, _t: Trajectory) =>
        tx
          .insert(trajectories)
          .values(trajectoryValues(p.practitioner, p.practitioner, { clientRole: asPractitioner })),
    ],
    [
      'trajectory_changes',
      'trajectory_changes_client_role_value',
      (tx: Transaction, p: People, trajectory: Trajectory) =>
        tx.insert(trajectoryChanges).values(
          changeValues(trajectory, p.practitioner, {
            clientAccountId: p.practitioner.id,
            clientRole: asPractitioner,
          }),
        ),
    ],
    [
      'handled_marks',
      'handled_marks_client_role_value',
      (tx: Transaction, p: People, _t: Trajectory) =>
        tx
          .insert(handledMarks)
          .values(markValues(p.practitioner, p.practitioner, { clientRole: asPractitioner })),
    ],
    [
      'client_inactivity_days',
      'client_inactivity_days_client_role_value',
      (tx: Transaction, p: People, _t: Trajectory) =>
        tx
          .insert(clientInactivityDays)
          .values(daysValues(p.practitioner, p.practitioner, { clientRole: asPractitioner })),
    ],
  ] as const)(
    "refuses a row of %s whose client's role is given as practitioner, by the role column",
    async (_table, constraint, insert) => {
      const [first] = await twoOrganisations();
      const who = await people(first);
      const trajectory = await makeTrajectory(who.client, who.practitioner);

      const refused = await refusal(asApplication(first, (tx) => insert(tx, who, trajectory)));

      expect(refused).toMatchObject({ code: '23514', constraint });
    },
  );
});

describe('trajectories, written by the application role', () => {
  it('refuses a second open trajectory of a client in the same slot, and accepts one in the other slot and one of another client', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client, otherClient } = await people(first);
    await makeTrajectory(client, practitioner);
    const insert = (who: Account, slot: 'current' | 'next') =>
      asApplication(first, (tx) =>
        tx
          .insert(trajectories)
          .values(trajectoryValues(who, practitioner, { slot }))
          .returning(),
      );

    const refused = await refusal(insert(client, 'current'));
    const stored = [...(await insert(client, 'next')), ...(await insert(otherClient, 'current'))];
    const refusedNext = await refusal(insert(client, 'next'));

    expect(refused).toMatchObject({ code: '23505', constraint: 'trajectories_one_open_per_slot' });
    expect(refusedNext).toMatchObject({
      code: '23505',
      constraint: 'trajectories_one_open_per_slot',
    });
    expect(stored.map((row) => [row.clientAccountId, row.slot])).toEqual([
      [client.id, 'next'],
      [otherClient.id, 'current'],
    ]);
    expect(await ownerRows('trajectories', first)).toHaveLength(3);
  });

  it('accepts a new current trajectory of a client whose earlier one has ended', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    await makeTrajectory(client, practitioner, { endedAt: later });

    await asApplication(first, (tx) =>
      tx.insert(trajectories).values(trajectoryValues(client, practitioner)),
    );

    expect(await ownerRows('trajectories', first)).toHaveLength(2);
  });

  it('stores a trajectory with a database-made id, its dates as the strings given, and no end', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);

    const [row] = await asApplication(first, (tx) =>
      tx
        .insert(trajectories)
        .values(
          trajectoryValues(client, practitioner, {
            startDate: '2026-03-29',
            endDate: '2026-03-29',
          }),
        )
        .returning(),
    );

    expect(row).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      organisationId: first.id,
      clientAccountId: client.id,
      clientRole: 'client',
      slot: 'current',
      startDate: '2026-03-29',
      endDate: '2026-03-29',
      startedBy: practitioner.id,
      startedByRole: 'practitioner',
      startedAt: start,
      endedBy: null,
      endedByRole: 'practitioner',
      endedAt: null,
    });
  });

  it.each([
    ['a slot other than the two', { slot: 'later' as 'next' }, 'trajectories_slot_values'],
    [
      'an end date before the start date',
      { startDate: '2026-12-21', endDate: '2026-12-20' },
      'trajectories_end_date_not_before_start',
    ],
    ['an end time without who', { endedAt: later }, 'trajectories_end_complete'],
  ])('refuses %s', async (_what, fields, constraint) => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trajectories).values(trajectoryValues(client, practitioner, fields)),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint });
  });

  it('refuses an end by who without a time', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx
          .insert(trajectories)
          .values(trajectoryValues(client, practitioner, { endedBy: practitioner.id })),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint: 'trajectories_end_complete' });
  });

  it('updates the dates, the slot and the end of an open trajectory', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    const trajectory = await makeTrajectory(client, practitioner, { slot: 'next' });

    await asApplication(first, async (tx) => {
      await tx.execute(
        sql`update trajectories set slot = 'current', start_date = '2026-02-02', end_date = '2026-04-26'
             where id = ${trajectory.id}`,
      );
      await tx.execute(
        sql`update trajectories set ended_at = ${later}, ended_by = ${practitioner.id}
             where id = ${trajectory.id}`,
      );
    });

    const stored = await asApplication(first, (tx) => tx.select().from(trajectories));
    expect(stored).toEqual([
      expect.objectContaining({
        id: trajectory.id,
        slot: 'current',
        startDate: '2026-02-02',
        endDate: '2026-04-26',
        endedAt: later,
        endedBy: practitioner.id,
      }),
    ]);
  });

  it('cannot update any column but the dates, the slot and the end', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    const trajectory = await makeTrajectory(client, practitioner);
    const before = await ownerRow('trajectories', trajectory.id);

    for (const column of [
      'id',
      'organisation_id',
      'client_account_id',
      'client_role',
      'started_by',
      'started_by_role',
      'started_at',
      'ended_by_role',
    ]) {
      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update trajectories set ${sql.identifier(column)} = ${sql.identifier(column)}
                 where id = ${trajectory.id}`,
          ),
        ),
      );

      expect(refused, column).toMatchObject({ code: '42501' });
    }
    expect(await ownerRow('trajectories', trajectory.id)).toEqual(before);
  });
});

describe('trajectories, once ended', () => {
  it.each([
    ['its end moved', (_p: Account) => sql`ended_at = ${new Date('2026-12-19T09:00:00.000Z')}`],
    ['who ended it changed', (p: Account) => sql`ended_by = ${p.id}`],
    ['its end undone', (_p: Account) => sql`ended_at = null, ended_by = null`],
    ['its end date moved', (_p: Account) => sql`end_date = '2026-04-26'`],
    ['its slot changed', (_p: Account) => sql`slot = 'next'`],
    ['nothing changed', (_p: Account) => sql`ended_at = ended_at`],
  ])(
    'refuses, by its trigger, an update with %s',
    async (_what, assignment: (p: Account) => SQL) => {
      const [first] = await twoOrganisations();
      const { practitioner, client } = await people(first);
      const colleague = await makeAccount(first, { role: 'practitioner' });
      const trajectory = await makeTrajectory(client, practitioner, { endedAt: later });
      const before = await ownerRow('trajectories', trajectory.id);

      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update trajectories set ${assignment(colleague)} where id = ${trajectory.id}`,
          ),
        ),
      );

      expect(refused).toMatchObject({
        code: '23000',
        message: 'an ended trajectory cannot be changed',
      });
      expect(await ownerRow('trajectories', trajectory.id)).toEqual(before);
    },
  );
});

describe('trajectory_changes, written by the application role', () => {
  it('stores a change with its dates as the strings given', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    const trajectory = await makeTrajectory(client, practitioner);

    const [row] = await asApplication(first, (tx) =>
      tx.insert(trajectoryChanges).values(changeValues(trajectory, practitioner)).returning(),
    );

    expect(row).toMatchObject({
      trajectoryId: trajectory.id,
      fromStartDate: '2026-01-05',
      fromEndDate: '2026-03-29',
      toStartDate: '2026-01-05',
      toEndDate: '2026-04-26',
      changedBy: practitioner.id,
      changedAt: start,
    });
  });

  it('cannot update any column of a change', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    const trajectory = await makeTrajectory(client, practitioner);
    const [change] = await asApplication(first, (tx) =>
      tx.insert(trajectoryChanges).values(changeValues(trajectory, practitioner)).returning(),
    );

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(
          sql`update trajectory_changes set to_end_date = '2026-05-31' where id = ${change?.id}`,
        ),
      ),
    );

    expect(refused).toMatchObject({ code: '42501' });
  });
});

describe('handled_marks, written by the application role', () => {
  it('stores a mark with a database-made id and the times given, not undone', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);

    const [row] = await asApplication(first, (tx) =>
      tx.insert(handledMarks).values(markValues(client, practitioner)).returning(),
    );

    expect(row).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      organisationId: first.id,
      clientAccountId: client.id,
      clientRole: 'client',
      upTo: earlier,
      markedBy: practitioner.id,
      markedByRole: 'practitioner',
      markedAt: start,
      undoneBy: null,
      undoneByRole: 'practitioner',
      undoneAt: null,
    });
  });

  it.each([
    ['a time without who', (_p: Account) => sql`undone_at = ${later}`],
    ['who without a time', (p: Account) => sql`undone_by = ${p.id}`],
  ])('refuses an undo with %s', async (_what, assignment: (p: Account) => SQL) => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    const mark = await makeHandledMark(client, practitioner);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(sql`update handled_marks set ${assignment(practitioner)} where id = ${mark.id}`),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint: 'handled_marks_undo_complete' });
  });

  it('undoes a mark by its two undo columns, and cannot update any other column', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    const mark = await makeHandledMark(client, practitioner);

    for (const column of ['up_to', 'marked_by', 'marked_at', 'client_account_id', 'id']) {
      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update handled_marks set ${sql.identifier(column)} = ${sql.identifier(column)}
                 where id = ${mark.id}`,
          ),
        ),
      );

      expect(refused, column).toMatchObject({ code: '42501' });
    }
    await asApplication(first, (tx) =>
      tx.execute(
        sql`update handled_marks set undone_at = ${later}, undone_by = ${practitioner.id}
             where id = ${mark.id}`,
      ),
    );

    expect(await ownerRow('handled_marks', mark.id)).toMatchObject({
      undone_at: later,
      undone_by: practitioner.id,
    });
  });
});

describe('handled_marks, once undone', () => {
  it.each([
    ['its undo moved', (_p: Account) => sql`undone_at = ${new Date('2026-12-19T09:00:00.000Z')}`],
    ['who undid it changed', (p: Account) => sql`undone_by = ${p.id}`],
    ['its undo undone', (_p: Account) => sql`undone_at = null, undone_by = null`],
    ['nothing changed', (_p: Account) => sql`undone_at = undone_at`],
  ])(
    'refuses, by its trigger, an update with %s',
    async (_what, assignment: (p: Account) => SQL) => {
      const [first] = await twoOrganisations();
      const { practitioner, client } = await people(first);
      const colleague = await makeAccount(first, { role: 'practitioner' });
      const mark = await makeHandledMark(client, practitioner, { undoneAt: later });
      const before = await ownerRow('handled_marks', mark.id);

      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(sql`update handled_marks set ${assignment(colleague)} where id = ${mark.id}`),
        ),
      );

      expect(refused).toMatchObject({
        code: '23000',
        message: 'an undone handled mark cannot be changed',
      });
      expect(await ownerRow('handled_marks', mark.id)).toEqual(before);
    },
  );
});

describe('client_inactivity_days, written by the application role', () => {
  it('stores 1, 90 and none, and refuses 0 and 91', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);
    const insert = async (days: number | null) => {
      const client = await makeAccount(first);
      return asApplication(first, (tx) =>
        tx
          .insert(clientInactivityDays)
          .values(daysValues(client, practitioner, { days }))
          .returning(),
      );
    };

    const stored = [...(await insert(1)), ...(await insert(90)), ...(await insert(null))];
    const refused = [await refusal(insert(0)), await refusal(insert(91))];

    expect(stored.map((row) => row.days)).toEqual([1, 90, null]);
    expect(refused).toEqual([
      expect.objectContaining({ code: '23514', constraint: 'client_inactivity_days_days_range' }),
      expect.objectContaining({ code: '23514', constraint: 'client_inactivity_days_days_range' }),
    ]);
  });

  it("holds one row per client: a second of the client is refused, and the client's row is updated in its place", async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    await makeInactivityDays(client, practitioner, { days: 10 });

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(clientInactivityDays).values(daysValues(client, practitioner, { days: 14 })),
      ),
    );
    await asApplication(first, (tx) =>
      tx.execute(
        sql`update client_inactivity_days set days = null, set_by = ${practitioner.id}, set_at = ${later}
             where client_account_id = ${client.id}`,
      ),
    );

    expect(refused).toMatchObject({ code: '23505', constraint: 'client_inactivity_days_pk' });
    expect(await ownerRows('client_inactivity_days', first)).toEqual([
      expect.objectContaining({ days: null, set_at: later }),
    ]);
  });
});

describe('the inactivity days of organisations', () => {
  it('are 7 for a new organisation', async () => {
    const organisation = await makeOrganisation();

    expect(organisation.inactivityDays).toBe(7);
    expect(await ownerRow('organisations', organisation.id)).toMatchObject({ inactivity_days: 7 });
  });

  it('are set by the application role for its own organisation, from 1 to 90, and never 0 or 91', async () => {
    const [first] = await twoOrganisations();
    const set = (days: number) =>
      asApplication(first, (tx) =>
        tx.execute(sql`update organisations set inactivity_days = ${days} where id = ${first.id}`),
      );

    await set(1);
    await set(90);
    const refused = [await refusal(set(0)), await refusal(set(91))];

    expect(refused).toEqual([
      expect.objectContaining({ code: '23514', constraint: 'organisations_inactivity_days_range' }),
      expect.objectContaining({ code: '23514', constraint: 'organisations_inactivity_days_range' }),
    ]);
    expect(await ownerRow('organisations', first.id)).toMatchObject({ inactivity_days: 90 });
  });

  it('are not set by the application role for the other organisation, and no other column of its own is', async () => {
    const [first, second] = await twoOrganisations();
    const before = await ownerRow('organisations', second.id);

    const { rows } = await asApplication(first, (tx) =>
      tx.execute(
        sql`update organisations set inactivity_days = 30 where id = ${second.id} returning id`,
      ),
    );
    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(sql`update organisations set name = 'Praktijk Anders' where id = ${first.id}`),
      ),
    );

    expect(rows).toEqual([]);
    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRow('organisations', second.id)).toEqual(before);
  });
});
