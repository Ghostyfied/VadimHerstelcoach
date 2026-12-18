import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  makeMembership,
  makeTrajectory,
  type Trajectory,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientSelfScope, type ClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError } from '../errors.ts';
import {
  endTrajectory,
  insertTrajectory,
  openTrajectories,
  promoteNext,
  runningTrajectoryHeld,
  type TrajectoryRow,
  trajectoriesOf,
  trajectoryForClient,
  trajectoryHistory,
  trajectoryOf,
  updateDates,
} from './trajectories.data.ts';

// Far from the real date, so a time the database's own clock set could not pass for one of these.
const now = new Date('2026-02-10T10:30:00.250Z');
const later = new Date('2026-02-11T08:00:00.500Z');
const clock = testClock(now);

const notHeld = new Error('Not a trajectory held in this transaction.');

/**
 * In the first of two organisations: Ana and Ben, clients, both on the team of Bo, a practitioner.
 * In the second: a client on the team of a practitioner of their own.
 */
async function trajectoriesScene() {
  const [first, second] = await twoOrganisations();
  const ana = await signInAs(first, 'client', { clock, account: { name: 'Ana Proef' } });
  const ben = await signInAs(first, 'client', { clock, account: { name: 'Ben Proef' } });
  const bo = await signInAs(first, 'practitioner', { clock, memberOf: ana.account });
  await makeMembership(ben.account, bo.account);
  const elsewhereClient = await signInAs(second, 'client', { clock });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: elsewhereClient.account,
  });
  return { first, second, ana, ben, bo, elsewhereClient, elsewhere };
}

type Scene = Awaited<ReturnType<typeof trajectoriesScene>>;

/** The scope `authorise.clientAsPractitioner` gives `practitioner` on `client`, in its organisation. */
function teamScopeOf(practitioner: SignedIn, client: SignedIn): Promise<ClientTeamScope> {
  return inOrganisation({ id: client.account.organisationId }, (ctx) =>
    authorise.clientAsPractitioner(ctx, actorOf(practitioner), client.account.id),
  );
}

/** The scope `authorise.clientSelf` gives the signed-in client. */
const selfScopeOf = (client: SignedIn): ClientSelfScope => authorise.clientSelf(actorOf(client));

/** Bo's scope on Ana, Bo's on Ben, and the second organisation's practitioner's on their client. */
async function scopesOf(s: Scene) {
  return {
    ana: await teamScopeOf(s.bo, s.ana),
    ben: await teamScopeOf(s.bo, s.ben),
    elsewhere: await teamScopeOf(s.elsewhere, s.elsewhereClient),
  };
}

/** A trajectory as the readers answer it. */
function asRow(trajectory: Trajectory): TrajectoryRow {
  return {
    id: trajectory.id,
    slot: trajectory.slot,
    startDate: trajectory.startDate,
    endDate: trajectory.endDate,
    startedBy: trajectory.startedBy,
    startedAt: trajectory.startedAt,
    endedBy: trajectory.endedBy,
    endedAt: trajectory.endedAt,
  };
}

const trajectoryTables = ['trajectories', 'trajectory_changes'] as const;

/** Every row of the two tables of both organisations, read through the owner role. */
async function rowsOf(s: Scene) {
  const rows: Record<string, Record<string, unknown>[]> = {};
  for (const organisation of [s.first, s.second]) {
    for (const table of trajectoryTables) {
      rows[`${organisation.id}:${table}`] = await ownerRows(table, organisation);
    }
  }
  return rows;
}

/** `rows` but those of the client `clientId`. */
function othersOf(rows: Awaited<ReturnType<typeof rowsOf>>, clientId: string) {
  return Object.fromEntries(
    Object.entries(rows).map(([table, each]) => [
      table,
      each.filter((row) => row.client_account_id !== clientId),
    ]),
  );
}

const dayColumns = [
  'start_date',
  'end_date',
  'from_start_date',
  'from_end_date',
  'to_start_date',
  'to_end_date',
];

/**
 * `row` with its date columns as `YYYY-MM-DD`: the driver of the owner pool reads a date as
 * midnight in the process's time zone.
 */
function withDays(row: Record<string, unknown>): Record<string, unknown> {
  const day = (value: Date) =>
    [value.getFullYear(), value.getMonth() + 1, value.getDate()]
      .map((part) => String(part).padStart(2, '0'))
      .join('-');
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      dayColumns.includes(column) && value instanceof Date ? day(value) : value,
    ]),
  );
}

/** One trajectory's row, every column, read through the owner role. */
async function storedRow(organisation: { readonly id: string }, id: string) {
  const row = (await ownerRows('trajectories', organisation)).find((each) => each.id === id);
  return row === undefined ? undefined : withDays(row);
}

/** Every change of the organisation's trajectories, every column, read through the owner role. */
async function storedChanges(organisation: { readonly id: string }) {
  return (await ownerRows('trajectory_changes', organisation)).map(withDays);
}

/**
 * Whether another connection, of the owner role, could lock the trajectory `id` with `mode` at
 * once: false when a lock the work holds stands in its way.
 */
async function lockableAtOnce(id: string, mode: 'share' | 'update'): Promise<boolean> {
  const holder = await workerOwnerPool().connect();
  try {
    await holder.query('begin');
    await holder.query(`select id from trajectories where id = $1 for ${mode} nowait`, [id]);
    return true;
  } catch (error) {
    // PostgreSQL's code for a lock not granted at once; any other error fails the test.
    if ((error as { code?: unknown }).code === '55P03') {
      return false;
    }
    throw error;
  } finally {
    await holder.query('rollback');
    holder.release();
  }
}

describe('openTrajectories', () => {
  it("answers the client's open current and next, each as a row, and leaves out an ended one", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const next = await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    const { ana } = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await openTrajectories(ctx, ana, { lock: false }),
      await openTrajectories(ctx, ana, { lock: true }),
    ]);

    expect(read).toEqual([
      { current: asRow(current), next: asRow(next) },
      { current: asRow(current), next: asRow(next) },
    ]);
  });

  it('answers null for a slot with no open trajectory', async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, { endedAt: now });
    const benCurrent = await makeTrajectory(s.ben.account, s.bo.account);
    const { ana, ben } = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await openTrajectories(ctx, ana, { lock: false }),
      await openTrajectories(ctx, ben, { lock: false }),
    ]);

    expect(read).toEqual([
      { current: null, next: null },
      { current: asRow(benCurrent), next: null },
    ]);
  });

  it('holds the open rows for update with lock, and holds nothing without', async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const next = await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    const { ana } = await scopesOf(s);

    const unlocked = await inOrganisation(s.first, async (ctx) => {
      await openTrajectories(ctx, ana, { lock: false });
      return [await lockableAtOnce(current.id, 'update'), await lockableAtOnce(next.id, 'update')];
    });
    const locked = await inOrganisation(s.first, async (ctx) => {
      await openTrajectories(ctx, ana, { lock: true });
      return [await lockableAtOnce(current.id, 'share'), await lockableAtOnce(next.id, 'share')];
    });

    expect(unlocked).toEqual([true, true]);
    expect(locked).toEqual([false, false]);
  });

  it("reads none of a second client's of the organisation, nor of the second organisation's, even with a scope of their client", async () => {
    const s = await trajectoriesScene();
    const benCurrent = await makeTrajectory(s.ben.account, s.bo.account);
    const benNext = await makeTrajectory(s.ben.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const scopes = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await openTrajectories(ctx, scopes.ana, { lock: true }),
      await openTrajectories(ctx, scopes.elsewhere, { lock: true }),
      await openTrajectories(ctx, scopes.ben, { lock: false }),
    ]);

    expect(read).toEqual([
      { current: null, next: null },
      { current: null, next: null },
      { current: asRow(benCurrent), next: asRow(benNext) },
    ]);
  });
});

describe('insertTrajectory', () => {
  it("stores the trajectory for the scope's client, started by the scope's practitioner at now, and answers its id", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    const answer = await inOrganisation(s.first, (ctx) =>
      insertTrajectory(
        ctx,
        ana,
        'current',
        { startDate: '2026-02-16', endDate: '2026-05-10' },
        now,
      ),
    );

    expect(answer).toEqual({ id: expect.any(String) });
    expect(await storedRow(s.first, answer.id)).toEqual({
      id: answer.id,
      organisation_id: s.first.id,
      client_account_id: s.ana.account.id,
      client_role: 'client',
      slot: 'current',
      start_date: '2026-02-16',
      end_date: '2026-05-10',
      started_by: s.bo.account.id,
      started_by_role: 'practitioner',
      started_at: now,
      ended_by: null,
      ended_by_role: 'practitioner',
      ended_at: null,
    });
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
  });

  it('stores a next beside an open current, and a current beside an ended one', async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account);
    await makeTrajectory(s.ben.account, s.bo.account, { endedAt: now });
    const { ana, ben } = await scopesOf(s);

    const stored = await inOrganisation(s.first, async (ctx) => [
      await insertTrajectory(
        ctx,
        ana,
        'next',
        { startDate: '2026-03-30', endDate: '2026-05-24' },
        now,
      ),
      await insertTrajectory(
        ctx,
        ben,
        'current',
        { startDate: '2026-02-16', endDate: '2026-03-15' },
        now,
      ),
    ]);

    expect(await storedRow(s.first, stored[0]?.id ?? '')).toMatchObject({
      client_account_id: s.ana.account.id,
      slot: 'next',
      ended_at: null,
    });
    expect(await storedRow(s.first, stored[1]?.id ?? '')).toMatchObject({
      client_account_id: s.ben.account.id,
      slot: 'current',
      ended_at: null,
    });
  });

  it.each(['current', 'next'] as const)(
    'answers conflict when the partial unique index refuses a second open %s of the client, storing nothing',
    async (slot) => {
      const s = await trajectoriesScene();
      await makeTrajectory(s.ana.account, s.bo.account);
      await makeTrajectory(s.ana.account, s.bo.account, {
        slot: 'next',
        startDate: '2026-03-30',
        endDate: '2026-05-24',
      });
      const { ana } = await scopesOf(s);
      const before = await rowsOf(s);

      const outcome = inOrganisation(s.first, (ctx) =>
        insertTrajectory(ctx, ana, slot, { startDate: '2026-06-01', endDate: '2026-06-28' }, now),
      );

      await expect(outcome).rejects.toEqual(
        new ConflictError('The client already has an open trajectory in this slot.'),
      );
      expect(await rowsOf(s)).toEqual(before);
    },
  );

  it('lets another unique violation pass as the database gave it, not as a conflict', async () => {
    const s = await trajectoriesScene();
    const ended = await makeTrajectory(s.ana.account, s.bo.account, { endedAt: now });
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);
    // The real database cannot be made to refuse this insert for any unique constraint but the
    // partial index: the id is the database's own. This stand-in for the transaction's `insert`
    // passes every call through to the real one and forces one value, the id of a trajectory that
    // exists, so that PostgreSQL itself refuses the row for the primary key.
    const forcingTheId = (ctx: OrganisationContext): OrganisationContext => ({
      ...ctx,
      tx: new Proxy(ctx.tx, {
        get(target, property, receiver) {
          if (property !== 'insert') {
            return Reflect.get(target, property, receiver);
          }
          return (table: Parameters<typeof target.insert>[0]) => {
            const builder = target.insert(table);
            return {
              values: (values: Record<string, unknown>) =>
                builder.values({ ...values, id: ended.id } as never),
            };
          };
        },
      }),
    });

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        insertTrajectory(
          forcingTheId(ctx),
          ana,
          'current',
          { startDate: '2026-02-16', endDate: '2026-05-10' },
          now,
        ),
      ),
    );

    expect(refused.code).toBe('23505');
    expect(refused.constraint).not.toBe('trajectories_one_open_per_slot');
    expect(await rowsOf(s)).toEqual(before);
  });

  it("is not stopped by a second client's open trajectory, nor by the second organisation's, and changes neither", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    const answer = await inOrganisation(s.first, (ctx) =>
      insertTrajectory(
        ctx,
        ana,
        'current',
        { startDate: '2026-02-16', endDate: '2026-05-10' },
        now,
      ),
    );

    expect(await storedRow(s.first, answer.id)).toMatchObject({
      client_account_id: s.ana.account.id,
    });
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
  });

  it("is refused for a client of the second organisation from the first organisation's context, storing nothing", async () => {
    const s = await trajectoriesScene();
    const { elsewhere } = await scopesOf(s);
    const before = await rowsOf(s);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        insertTrajectory(
          ctx,
          elsewhere,
          'current',
          { startDate: '2026-02-16', endDate: '2026-05-10' },
          now,
        ),
      ),
    );

    // The client's organisation is read from an account the context cannot see, so the row has
    // none, which the isolation policy refuses.
    expect(refused.code).toBe('42501');
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('trajectoryOf', () => {
  it("answers whether the client's trajectory is ended", async () => {
    const s = await trajectoriesScene();
    const ended = await makeTrajectory(s.ana.account, s.bo.account, { endedAt: now });
    const open = await makeTrajectory(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoryOf(ctx, ana, ended.id),
      await trajectoryOf(ctx, ana, open.id),
    ]);

    expect(read).toEqual([{ ended: true }, { ended: false }]);
  });

  it('answers null, before any query, for an id not in the database form — the stored id in capitals among them', async () => {
    const s = await trajectoriesScene();
    const open = await makeTrajectory(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);
    const read: unknown[] = [];

    const refused = await refusedInAFailedTransaction(s.first, async (ctx) => {
      for (const wrong of [open.id.toUpperCase(), `{${open.id}}`, 'trajectory']) {
        read.push(await trajectoryOf(ctx, ana, wrong));
      }
    });

    expect(refused).toBeUndefined();
    expect(read).toEqual([null, null, null]);
  });

  it("answers null for an unknown id, for a second client's trajectory of the organisation, and for the second organisation's", async () => {
    const s = await trajectoriesScene();
    const ben = await makeTrajectory(s.ben.account, s.bo.account);
    const elsewhereRow = await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const scopes = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoryOf(ctx, scopes.ana, randomUUID()),
      await trajectoryOf(ctx, scopes.ana, ben.id),
      await trajectoryOf(ctx, scopes.ana, elsewhereRow.id),
      await trajectoryOf(ctx, scopes.elsewhere, elsewhereRow.id),
    ]);

    expect(read).toEqual([null, null, null, null]);
  });
});

describe('updateDates', () => {
  it("changes the held row's dates and stores the change with its old dates and the new ones, by the scope's practitioner at now", async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    await inOrganisation(s.first, async (ctx) => {
      const { current: held } = await openTrajectories(ctx, ana, { lock: true });
      if (held === null) {
        throw new Error('No current trajectory was read.');
      }
      await updateDates(ctx, ana, held, { startDate: '2026-01-05', endDate: '2026-04-26' }, now);
    });

    expect(await storedRow(s.first, current.id)).toMatchObject({
      start_date: '2026-01-05',
      end_date: '2026-04-26',
      ended_at: null,
    });
    expect(await storedChanges(s.first)).toEqual([
      {
        id: expect.any(String),
        organisation_id: s.first.id,
        client_account_id: s.ana.account.id,
        client_role: 'client',
        trajectory_id: current.id,
        from_start_date: '2026-01-05',
        from_end_date: '2026-03-29',
        to_start_date: '2026-01-05',
        to_end_date: '2026-04-26',
        changed_by: s.bo.account.id,
        changed_by_role: 'practitioner',
        changed_at: now,
      },
    ]);
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
  });

  it('answers conflict, changing nothing and storing no change, when the held row was ended since in the same transaction', async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);

    const refused = await inOrganisation(s.first, async (ctx) => {
      const { current: held } = await openTrajectories(ctx, ana, { lock: true });
      if (held === null) {
        throw new Error('No current trajectory was read.');
      }
      await endTrajectory(ctx, ana, current.id, now);
      const outcome = await updateDates(
        ctx,
        ana,
        held,
        { startDate: '2026-01-05', endDate: '2026-04-26' },
        later,
      ).then(
        () => undefined,
        (error: unknown) => error,
      );
      // The transaction still works: the refusal was no statement the database refused.
      await ctx.tx.execute(sql`select 1`);
      return outcome;
    });

    expect(refused).toEqual(new ConflictError('The trajectory has ended.'));
    expect(await storedRow(s.first, current.id)).toMatchObject({
      start_date: '2026-01-05',
      end_date: '2026-03-29',
      ended_at: now,
    });
    expect(await storedChanges(s.first)).toEqual([]);
  });

  it('refuses, before any query, a row read without lock, a copy of a held row, and a held row given twice', async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);
    const dates = { startDate: '2026-01-05', endDate: '2026-04-26' };
    const before = await rowsOf(s);

    const refusals = [];
    for (const take of [
      async (ctx: OrganisationContext) =>
        (await openTrajectories(ctx, ana, { lock: false })).current,
      async (ctx: OrganisationContext) => {
        const { current } = await openTrajectories(ctx, ana, { lock: true });
        return { ...current } as TrajectoryRow;
      },
    ]) {
      refusals.push(
        await refusedInAFailedTransaction(
          s.first,
          (ctx, row) => updateDates(ctx, ana, row as TrajectoryRow, dates, now),
          take,
        ),
      );
    }
    const twice = await refusedInAFailedTransaction(
      s.first,
      (ctx, held) => updateDates(ctx, ana, held as TrajectoryRow, dates, later),
      async (ctx) => {
        const { current: held } = await openTrajectories(ctx, ana, { lock: true });
        await updateDates(ctx, ana, held as TrajectoryRow, dates, now);
        return held;
      },
    );

    expect([...refusals, twice]).toEqual([notHeld, notHeld, notHeld]);
    expect(await rowsOf(s)).toEqual(before);
  });

  it("refuses a held row of a second client of the organisation, and one held in the second organisation's transaction, changing neither", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account);
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const scopes = await scopesOf(s);
    const dates = { startDate: '2026-01-05', endDate: '2026-04-26' };
    const before = await rowsOf(s);
    const elsewhereHeld = await inOrganisation(
      s.second,
      async (ctx) => (await openTrajectories(ctx, scopes.elsewhere, { lock: true })).current,
    );

    const refusals = [
      await refusedInAFailedTransaction(
        s.first,
        (ctx, held) => updateDates(ctx, scopes.ana, held as TrajectoryRow, dates, now),
        async (ctx) => (await openTrajectories(ctx, scopes.ben, { lock: true })).current,
      ),
      await refusedInAFailedTransaction(s.first, (ctx) =>
        updateDates(ctx, scopes.elsewhere, elsewhereHeld as TrajectoryRow, dates, now),
      ),
      await refusedInAFailedTransaction(s.second, (ctx) =>
        updateDates(ctx, scopes.elsewhere, elsewhereHeld as TrajectoryRow, dates, now),
      ),
    ];

    expect(refusals).toEqual([notHeld, notHeld, notHeld]);
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('endTrajectory', () => {
  it("ends the open current by the scope's practitioner at now, the row kept with its dates", async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);
    const open = await storedRow(s.first, current.id);

    await inOrganisation(s.first, (ctx) => endTrajectory(ctx, ana, current.id, now));

    expect(open).toMatchObject({ ended_at: null, ended_by: null });
    expect(await storedRow(s.first, current.id)).toEqual({
      ...open,
      ended_at: now,
      ended_by: s.bo.account.id,
    });
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
  });

  it("promotes the client's waiting next to the current in the same transaction, with its own dates, and no other client's next", async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const next = await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    // A waiting next with no open current beside it, which a promotion not limited to its client
    // would move.
    await makeTrajectory(s.ben.account, s.bo.account, { endedAt: now });
    await makeTrajectory(s.ben.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account, { endedAt: now });
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    const open = await inOrganisation(s.first, async (ctx) => {
      await endTrajectory(ctx, ana, current.id, later);
      return openTrajectories(ctx, ana, { lock: false });
    });

    expect(open).toEqual({ current: { ...asRow(next), slot: 'current' }, next: null });
    expect(await storedRow(s.first, current.id)).toMatchObject({
      slot: 'current',
      ended_at: later,
      ended_by: s.bo.account.id,
    });
    expect(await storedRow(s.first, next.id)).toMatchObject({
      slot: 'current',
      start_date: '2026-03-30',
      end_date: '2026-05-24',
      ended_at: null,
    });
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
  });

  it('ends a waiting next without promoting anything, the current left as it was', async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const next = await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    const { ana } = await scopesOf(s);

    const open = await inOrganisation(s.first, async (ctx) => {
      await endTrajectory(ctx, ana, next.id, now);
      return openTrajectories(ctx, ana, { lock: false });
    });

    expect(open).toEqual({ current: asRow(current), next: null });
    expect(await storedRow(s.first, next.id)).toMatchObject({ slot: 'next', ended_at: now });
  });

  it('answers conflict for an ended trajectory, as no row comes back, changing nothing and leaving the transaction working', async () => {
    const s = await trajectoriesScene();
    const ended = await makeTrajectory(s.ana.account, s.bo.account, {
      endedAt: new Date('2026-02-01T09:00:00.000Z'),
    });
    await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    const refused = await inOrganisation(s.first, async (ctx) => {
      const outcome = await endTrajectory(ctx, ana, ended.id, now).then(
        () => undefined,
        (error: unknown) => error,
      );
      await ctx.tx.execute(sql`select 1`);
      return outcome;
    });

    expect(refused).toEqual(new ConflictError('The trajectory is not an open one of the client.'));
    expect(await rowsOf(s)).toEqual(before);
  });

  it('answers conflict, before any query, for an id not in the database form', async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);

    const refused = await refusedInAFailedTransaction(s.first, (ctx) =>
      endTrajectory(ctx, ana, current.id.toUpperCase(), now),
    );

    expect(refused).toEqual(new ConflictError('The trajectory is not an open one of the client.'));
  });

  it("answers conflict for a second client's trajectory of the organisation and for the second organisation's, ending and promoting nothing", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    const ben = await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.ben.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    const elsewhereRow = await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    const scopes = await scopesOf(s);
    const before = await rowsOf(s);
    const conflict = new ConflictError('The trajectory is not an open one of the client.');

    const refused = [];
    for (const [scope, id] of [
      [scopes.ana, ben.id],
      [scopes.ana, elsewhereRow.id],
      [scopes.elsewhere, elsewhereRow.id],
    ] as const) {
      refused.push(
        await refusal(inOrganisation(s.first, (ctx) => endTrajectory(ctx, scope, id, now))),
      );
    }

    expect(refused).toEqual([conflict, conflict, conflict]);
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('promoteNext', () => {
  it("makes the client's waiting next the current and answers its id; no other client's next moves", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, { endedAt: now });
    const next = await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    await makeTrajectory(s.ben.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    const promoted = await inOrganisation(s.first, (ctx) => promoteNext(ctx, ana));

    expect(promoted).toEqual({ id: next.id });
    expect(await storedRow(s.first, next.id)).toMatchObject({
      slot: 'current',
      start_date: '2026-03-30',
      end_date: '2026-05-24',
      ended_at: null,
    });
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
  });

  it('answers null and changes nothing for a client with no waiting next, an ended next among theirs', async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
      endedAt: now,
    });
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    const promoted = await inOrganisation(s.first, (ctx) => promoteNext(ctx, ana));

    expect(promoted).toBeNull();
    expect(await rowsOf(s)).toEqual(before);
  });

  it("promotes nothing of the second organisation from the first organisation's context, even with a scope of their client", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    const { elsewhere } = await scopesOf(s);
    const before = await rowsOf(s);

    const promoted = await inOrganisation(s.first, (ctx) => promoteNext(ctx, elsewhere));

    expect(promoted).toBeNull();
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('trajectoriesOf', () => {
  it("answers the client's open current and open next", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const next = await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    const { ana } = await scopesOf(s);

    const read = await inOrganisation(s.first, (ctx) => trajectoriesOf(ctx, ana));

    expect(read).toEqual({ current: asRow(current), next: asRow(next) });
  });

  it('answers the newest ended current when none is open, never an ended next, and null when there is none', async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-06-02',
      endDate: '2025-08-31',
      endedAt: new Date('2025-09-01T09:00:00.000Z'),
    });
    const newest = await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });
    await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-01-05',
      endedAt: new Date('2025-12-15T09:00:00.000Z'),
    });
    const { ana, ben } = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoriesOf(ctx, ana),
      await trajectoriesOf(ctx, ben),
    ]);

    expect(read).toEqual([
      { current: asRow(newest), next: null },
      { current: null, next: null },
    ]);
  });

  it('answers the newest ended current beside an open next', async () => {
    const s = await trajectoriesScene();
    const ended = await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });
    const next = await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    const { ana } = await scopesOf(s);

    const read = await inOrganisation(s.first, (ctx) => trajectoriesOf(ctx, ana));

    expect(read).toEqual({ current: asRow(ended), next: asRow(next) });
  });

  it("reads none of a second client's of the organisation, nor of the second organisation's, even with a scope of their client", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.ben.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const scopes = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoriesOf(ctx, scopes.ana),
      await trajectoriesOf(ctx, scopes.elsewhere),
    ]);

    expect(read).toEqual([
      { current: null, next: null },
      { current: null, next: null },
    ]);
  });
});

describe('trajectoryForClient', () => {
  it("reads the client's open current — its slot, dates and end, and no author — leaving out the next", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account);
    await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-04-06',
      endDate: '2026-05-31',
    });

    const read = await inOrganisation(s.first, (ctx) =>
      trajectoryForClient(ctx, selfScopeOf(s.ana)),
    );

    expect(read).toEqual({
      slot: 'current',
      startDate: '2026-01-05',
      endDate: '2026-03-29',
      endedAt: null,
    });
  });

  it('reads the newest ended current when none is open, and null when there is none', async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-06-02',
      endDate: '2025-08-31',
      endedAt: new Date('2025-09-01T09:00:00.000Z'),
    });
    await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoryForClient(ctx, selfScopeOf(s.ana)),
      await trajectoryForClient(ctx, selfScopeOf(s.ben)),
    ]);

    expect(read).toEqual([
      {
        slot: 'current',
        startDate: '2025-09-01',
        endDate: '2025-11-30',
        endedAt: new Date('2025-12-01T09:00:00.000Z'),
      },
      null,
    ]);
  });

  it('never reads an open next as the current: null beside a next alone, the ended current beside an open next', async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });
    await makeTrajectory(s.ana.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });
    await makeTrajectory(s.ben.account, s.bo.account, {
      slot: 'next',
      startDate: '2026-03-30',
      endDate: '2026-05-24',
    });

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoryForClient(ctx, selfScopeOf(s.ana)),
      await trajectoryForClient(ctx, selfScopeOf(s.ben)),
    ]);

    expect(read).toEqual([
      {
        slot: 'current',
        startDate: '2025-09-01',
        endDate: '2025-11-30',
        endedAt: new Date('2025-12-01T09:00:00.000Z'),
      },
      null,
    ]);
  });

  it("reads none of a second client's of the organisation, nor of the second organisation's, even with a scope of their client", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoryForClient(ctx, selfScopeOf(s.ana)),
      await trajectoryForClient(ctx, selfScopeOf(s.elsewhereClient)),
    ]);

    expect(read).toEqual([null, null]);
  });
});

describe('runningTrajectoryHeld', () => {
  it('answers the id of a current that runs today — begun before today, or today — and nothing else of it', async () => {
    const s = await trajectoriesScene();
    const anaCurrent = await makeTrajectory(s.ana.account, s.bo.account);
    const benCurrent = await makeTrajectory(s.ben.account, s.bo.account, {
      startDate: '2026-02-10',
    });

    const read = await inOrganisation(s.first, async (ctx) => [
      await runningTrajectoryHeld(ctx, selfScopeOf(s.ana), '2026-02-10'),
      await runningTrajectoryHeld(ctx, selfScopeOf(s.ben), '2026-02-10'),
    ]);

    expect(read).toEqual([{ id: anaCurrent.id }, { id: benCurrent.id }]);
  });

  it('answers null for a current that starts after today, an ended one, a next alone, and none', async () => {
    const s = await trajectoriesScene();
    const planned = await signInAs(s.first, 'client', { clock });
    const ended = await signInAs(s.first, 'client', { clock });
    const nextAlone = await signInAs(s.first, 'client', { clock });
    await makeTrajectory(planned.account, s.bo.account, { startDate: '2026-02-11' });
    await makeTrajectory(ended.account, s.bo.account, { endedAt: now });
    await makeTrajectory(nextAlone.account, s.bo.account, { slot: 'next' });

    const read = await inOrganisation(s.first, async (ctx) => [
      await runningTrajectoryHeld(ctx, selfScopeOf(planned), '2026-02-10'),
      await runningTrajectoryHeld(ctx, selfScopeOf(ended), '2026-02-10'),
      await runningTrajectoryHeld(ctx, selfScopeOf(nextAlone), '2026-02-10'),
      await runningTrajectoryHeld(ctx, selfScopeOf(s.ana), '2026-02-10'),
    ]);

    expect(read).toEqual([null, null, null, null]);
  });

  it('holds the running current with a share lock: a share lock beside it is granted, an update lock is not', async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);

    const lockable = await inOrganisation(s.first, async (ctx) => {
      await runningTrajectoryHeld(ctx, selfScopeOf(s.ana), '2026-02-10');
      return [
        await lockableAtOnce(current.id, 'share'),
        await lockableAtOnce(current.id, 'update'),
      ];
    });

    expect(lockable).toEqual([true, false]);
  });

  it("reads none of a second client's of the organisation, nor of the second organisation's, even with a scope of their client", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);

    const read = await inOrganisation(s.first, async (ctx) => [
      await runningTrajectoryHeld(ctx, selfScopeOf(s.ana), '2026-02-10'),
      await runningTrajectoryHeld(ctx, selfScopeOf(s.elsewhereClient), '2026-02-10'),
    ]);

    expect(read).toEqual([null, null]);
  });
});

describe('trajectoryHistory', () => {
  it('answers every trajectory and every change of the client, each in the order they were made', async () => {
    const s = await trajectoriesScene();
    const first = await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      startedAt: new Date('2025-08-20T09:00:00.000Z'),
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);
    for (const [endDate, at] of [
      ['2026-04-26', now],
      ['2026-05-03', later],
    ] as const) {
      await inOrganisation(s.first, async (ctx) => {
        const { current: held } = await openTrajectories(ctx, ana, { lock: true });
        await updateDates(
          ctx,
          ana,
          held as TrajectoryRow,
          { startDate: '2026-01-05', endDate },
          at,
        );
      });
    }

    const history = await inOrganisation(s.first, (ctx) => trajectoryHistory(ctx, ana));

    expect(history).toEqual({
      trajectories: [asRow(first), { ...asRow(current), endDate: '2026-05-03' }],
      changes: [
        {
          id: expect.any(String),
          trajectoryId: current.id,
          from: { startDate: '2026-01-05', endDate: '2026-03-29' },
          to: { startDate: '2026-01-05', endDate: '2026-04-26' },
          changedBy: s.bo.account.id,
          changedAt: now,
        },
        {
          id: expect.any(String),
          trajectoryId: current.id,
          from: { startDate: '2026-01-05', endDate: '2026-04-26' },
          to: { startDate: '2026-01-05', endDate: '2026-05-03' },
          changedBy: s.bo.account.id,
          changedAt: later,
        },
      ],
    });
  });

  it('puts the trajectories in the order they were started and the changes in the order they were made, whatever order they were stored in', async () => {
    const s = await trajectoriesScene();
    const current = await makeTrajectory(s.ana.account, s.bo.account);
    const first = await makeTrajectory(s.ana.account, s.bo.account, {
      startDate: '2025-09-01',
      endDate: '2025-11-30',
      startedAt: new Date('2025-08-20T09:00:00.000Z'),
      endedAt: new Date('2025-12-01T09:00:00.000Z'),
    });
    const { ana } = await scopesOf(s);
    for (const [endDate, at] of [
      ['2026-04-26', later],
      ['2026-05-03', now],
    ] as const) {
      await inOrganisation(s.first, async (ctx) => {
        const { current: held } = await openTrajectories(ctx, ana, { lock: true });
        await updateDates(
          ctx,
          ana,
          held as TrajectoryRow,
          { startDate: '2026-01-05', endDate },
          at,
        );
      });
    }

    const history = await inOrganisation(s.first, (ctx) => trajectoryHistory(ctx, ana));

    expect(history.trajectories.map((row) => row.id)).toEqual([first.id, current.id]);
    expect(history.changes.map((change) => [change.to.endDate, change.changedAt])).toEqual([
      ['2026-05-03', now],
      ['2026-04-26', later],
    ]);
  });

  it("reads none of a second client's of the organisation, nor of the second organisation's, even with a scope of their client", async () => {
    const s = await trajectoriesScene();
    await makeTrajectory(s.ben.account, s.bo.account);
    await makeTrajectory(s.elsewhereClient.account, s.elsewhere.account);
    const scopes = await scopesOf(s);
    for (const [organisation, scope] of [
      [s.first, scopes.ben],
      [s.second, scopes.elsewhere],
    ] as const) {
      await inOrganisation(organisation, async (ctx) => {
        const { current: held } = await openTrajectories(ctx, scope, { lock: true });
        await updateDates(
          ctx,
          scope,
          held as TrajectoryRow,
          { startDate: '2026-01-05', endDate: '2026-04-26' },
          now,
        );
      });
    }

    const read = await inOrganisation(s.first, async (ctx) => [
      await trajectoryHistory(ctx, scopes.ana),
      await trajectoryHistory(ctx, scopes.elsewhere),
    ]);

    expect(read).toEqual([
      { trajectories: [], changes: [] },
      { trajectories: [], changes: [] },
    ]);
  });
});

describe('the scope, checked before any query', () => {
  /** Values that are not a real scope of `scope`'s kind, though they hold its fields, and `other`. */
  const wrongScopes = (scope: object, other: object): unknown[] => [
    { ...scope },
    Object.freeze({ ...scope }),
    Object.create(Object.getPrototypeOf(scope), Object.getOwnPropertyDescriptors(scope)),
    other,
  ];

  type Work = (
    ctx: OrganisationContext,
    value: unknown,
    stored: Trajectory,
    held: TrajectoryRow,
  ) => Promise<unknown>;
  const dates = { startDate: '2026-01-05', endDate: '2026-04-26' };

  const teamWorks: readonly (readonly [string, Work])[] = [
    [
      'openTrajectories',
      (ctx, value) => openTrajectories(ctx, value as ClientTeamScope, { lock: true }),
    ],
    [
      'insertTrajectory',
      (ctx, value) => insertTrajectory(ctx, value as ClientTeamScope, 'next', dates, now),
    ],
    [
      'trajectoryOf',
      (ctx, value, stored) => trajectoryOf(ctx, value as ClientTeamScope, stored.id),
    ],
    [
      'updateDates',
      (ctx, value, _stored, held) => updateDates(ctx, value as ClientTeamScope, held, dates, now),
    ],
    [
      'endTrajectory',
      (ctx, value, stored) => endTrajectory(ctx, value as ClientTeamScope, stored.id, now),
    ],
    ['promoteNext', (ctx, value) => promoteNext(ctx, value as ClientTeamScope)],
    ['trajectoriesOf', (ctx, value) => trajectoriesOf(ctx, value as ClientTeamScope)],
    ['trajectoryHistory', (ctx, value) => trajectoryHistory(ctx, value as ClientTeamScope)],
  ];

  it.each(teamWorks)(
    'refuses, in %s, a copy or cast of the client team scope, and the client self scope, writing nothing',
    async (_name, work) => {
      const s = await trajectoriesScene();
      const stored = await makeTrajectory(s.ana.account, s.bo.account);
      const { ana } = await scopesOf(s);
      const before = await rowsOf(s);
      const wrong = wrongScopes(ana, selfScopeOf(s.ana));
      const refusals = [];

      for (const value of wrong) {
        refusals.push(
          await refusedInAFailedTransaction(
            s.first,
            (ctx, held) => work(ctx, value, stored, held as TrajectoryRow),
            async (ctx) => (await openTrajectories(ctx, ana, { lock: true })).current,
          ),
        );
      }

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client team scope.')));
      expect(await rowsOf(s)).toEqual(before);
    },
  );

  const selfWorks: readonly (readonly [string, Work])[] = [
    ['trajectoryForClient', (ctx, value) => trajectoryForClient(ctx, value as ClientSelfScope)],
    [
      'runningTrajectoryHeld',
      (ctx, value) => runningTrajectoryHeld(ctx, value as ClientSelfScope, '2026-02-10'),
    ],
  ];

  it.each(selfWorks)(
    'refuses, in %s, a copy or cast of the client self scope, and the client team scope',
    async (_name, work) => {
      const s = await trajectoriesScene();
      const stored = await makeTrajectory(s.ana.account, s.bo.account);
      const { ana } = await scopesOf(s);
      const wrong = wrongScopes(selfScopeOf(s.ana), ana);
      const refusals = [];

      for (const value of wrong) {
        refusals.push(
          await refusedInAFailedTransaction(s.first, (ctx) =>
            work(ctx, value, stored, asRow(stored)),
          ),
        );
      }

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client self scope.')));
    },
  );
});
