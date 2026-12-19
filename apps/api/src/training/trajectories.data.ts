import type { TrajectorySlot } from '@herstelcoach/shared';
import { and, asc, desc, eq, isNotNull, isNull, lte, type SQL, sql } from 'drizzle-orm';
import { isAccountId as isIdInTheDatabasesForm } from '../access/access.rules.ts';
import {
  type ClientSelfScope,
  type ClientTeamScope,
  isClientSelfScope,
  isClientTeamScope,
} from '../access/authorise.ts';
import type { OrganisationContext, Transaction } from '../db/database.ts';
import { accounts, trajectories, trajectoryChanges } from '../db/schema.ts';
import { isUniqueViolation } from '../db/unique-violation.ts';
import { ConflictError } from '../errors.ts';
import type { TrajectoryDates } from './trajectories.rules.ts';

/** A trajectory as stored, its dates `YYYY-MM-DD`, its authors by account id. */
export type TrajectoryRow = {
  readonly id: string;
  readonly slot: TrajectorySlot;
  readonly startDate: string;
  readonly endDate: string;
  readonly startedBy: string;
  readonly startedAt: Date;
  readonly endedBy: string | null;
  readonly endedAt: Date | null;
};

/** A change of a trajectory's dates: the dates before and after, its author by account id. */
export type TrajectoryChangeRow = {
  readonly id: string;
  readonly trajectoryId: string;
  readonly from: TrajectoryDates;
  readonly to: TrajectoryDates;
  readonly changedBy: string;
  readonly changedAt: Date;
};

/** What the client reads of their own trajectory: no author. */
export type ClientTrajectoryRow = {
  readonly slot: TrajectorySlot;
  readonly startDate: string;
  readonly endDate: string;
  readonly endedAt: Date | null;
};

/** A client's current and next trajectory, each null when there is none. */
export type TrajectoryPair = {
  readonly current: TrajectoryRow | null;
  readonly next: TrajectoryRow | null;
};

const oneOpenPerSlot = 'trajectories_one_open_per_slot';

const rowColumns = {
  id: trajectories.id,
  slot: trajectories.slot,
  startDate: trajectories.startDate,
  endDate: trajectories.endDate,
  startedBy: trajectories.startedBy,
  startedAt: trajectories.startedAt,
  endedBy: trajectories.endedBy,
  endedAt: trajectories.endedAt,
};

// The rows `openTrajectories` gave with `lock`: the transaction that holds each and its client. A
// row is taken out once a change is made from it, so its dates are never read as old twice.
const heldRows = new WeakMap<object, { readonly tx: Transaction; readonly clientId: string }>();

function teamScopeChecked(scope: ClientTeamScope): ClientTeamScope {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  return scope;
}

function selfScopeChecked(scope: ClientSelfScope): ClientSelfScope {
  if (!isClientSelfScope(scope)) {
    throw new Error('Not a client self scope.');
  }
  return scope;
}

function pairOf(rows: readonly TrajectoryRow[]): TrajectoryPair {
  return {
    current: rows.find((row) => row.slot === 'current') ?? null,
    next: rows.find((row) => row.slot === 'next') ?? null,
  };
}

/**
 * The scope's client's current and next trajectory that are not ended, read in one statement
 * ordered by slot; with `lock`, held `for update`, so that every change and end locks a client's
 * open rows in the same order. A row read with `lock` is one `updateDates` takes in this
 * transaction. A value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function openTrajectories(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  { lock }: { readonly lock: boolean },
): Promise<TrajectoryPair> {
  const { clientId } = teamScopeChecked(scope);
  const query = ctx.tx
    .select(rowColumns)
    .from(trajectories)
    .where(and(eq(trajectories.clientAccountId, clientId), isNull(trajectories.endedAt)))
    .orderBy(asc(trajectories.slot));
  const rows = (lock ? await query.for('update') : await query).map((row) => Object.freeze(row));
  if (lock) {
    for (const row of rows) {
      heldRows.set(row, { tx: ctx.tx, clientId });
    }
  }
  return pairOf(rows);
}

/**
 * Stores a trajectory of the scope's client in `slot`, started by the scope's practitioner at
 * `now`, and answers its id. `ConflictError` when the client already has an open trajectory in
 * that slot, which the database's partial unique index refuses; every other refusal passes as it
 * is. A value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function insertTrajectory(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  slot: TrajectorySlot,
  { startDate, endDate }: TrajectoryDates,
  now: Date,
): Promise<{ id: string }> {
  const { clientId, practitionerId } = teamScopeChecked(scope);
  try {
    const [row] = await ctx.tx
      .insert(trajectories)
      .values({
        // The client's own organisation. The context reads no account of another, so a client of
        // another organisation gives none here and the database refuses the row.
        organisationId: sql`(select ${accounts.organisationId} from ${accounts} where ${accounts.id} = ${clientId})`,
        clientAccountId: clientId,
        slot,
        startDate,
        endDate,
        startedBy: practitionerId,
        startedAt: now,
      })
      .returning({ id: trajectories.id });
    if (row === undefined) {
      throw new Error('The trajectory was not stored.');
    }
    return row;
  } catch (error) {
    if (isUniqueViolation(error, oneOpenPerSlot)) {
      throw new ConflictError('The client already has an open trajectory in this slot.');
    }
    throw error;
  }
}

/**
 * Whether the scope's client's trajectory `id` is ended, read without a lock; null for none, and,
 * before any query, for a text that is not an id in the database's form. A value that is not a
 * real `ClientTeamScope` is refused before any query.
 */
export async function trajectoryOf(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  id: string,
): Promise<{ ended: boolean } | null> {
  const { clientId } = teamScopeChecked(scope);
  if (!isIdInTheDatabasesForm(id)) {
    return null;
  }
  const [row] = await ctx.tx
    .select({ endedAt: trajectories.endedAt })
    .from(trajectories)
    .where(and(eq(trajectories.id, id), eq(trajectories.clientAccountId, clientId)));
  return row === undefined ? null : { ended: row.endedAt !== null };
}

/**
 * Gives the trajectory `held` — a row `openTrajectories` read with `lock` for the scope's client
 * in this transaction — the dates `dates`, only while it is not ended, and stores the change with
 * the held row's dates as the old ones, by the scope's practitioner at `now`. `ConflictError`,
 * storing nothing, for a trajectory ended since. Any other row, and one a change was already made
 * from, is refused before any query, as is a value that is not a real `ClientTeamScope`. Matching
 * the held dates in the update's condition alone would keep the old dates true too, but would not
 * show that the caller judged the change on rows it holds locked.
 */
export async function updateDates(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  held: TrajectoryRow,
  { startDate, endDate }: TrajectoryDates,
  now: Date,
): Promise<void> {
  const { clientId, practitionerId } = teamScopeChecked(scope);
  const holder = heldRows.get(held);
  if (holder === undefined || holder.tx !== ctx.tx || holder.clientId !== clientId) {
    throw new Error('Not a trajectory held in this transaction.');
  }
  heldRows.delete(held);
  const [changed] = await ctx.tx
    .update(trajectories)
    .set({ startDate, endDate })
    .where(
      and(
        eq(trajectories.id, held.id),
        eq(trajectories.clientAccountId, clientId),
        isNull(trajectories.endedAt),
      ),
    )
    .returning({ organisationId: trajectories.organisationId });
  if (changed === undefined) {
    throw new ConflictError('The trajectory has ended.');
  }
  await ctx.tx.insert(trajectoryChanges).values({
    organisationId: changed.organisationId,
    clientAccountId: clientId,
    trajectoryId: held.id,
    fromStartDate: held.startDate,
    fromEndDate: held.endDate,
    toStartDate: startDate,
    toEndDate: endDate,
    changedBy: practitionerId,
    changedAt: now,
  });
}

/**
 * Ends the scope's client's open trajectory `id`, by the scope's practitioner at `now`, in one
 * conditional update; when it was the current, the client's waiting next becomes the current in
 * the same transaction. `ConflictError` when no row comes back — ended already, not this client's —
 * and, before any query, for a text that is not an id in the database's form. A value that is not
 * a real `ClientTeamScope` is refused before any query.
 */
export async function endTrajectory(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  id: string,
  now: Date,
): Promise<void> {
  const { clientId, practitionerId } = teamScopeChecked(scope);
  if (!isIdInTheDatabasesForm(id)) {
    throw new ConflictError('The trajectory is not an open one of the client.');
  }
  const [ended] = await ctx.tx
    .update(trajectories)
    .set({ endedAt: now, endedBy: practitionerId })
    .where(
      and(
        eq(trajectories.id, id),
        eq(trajectories.clientAccountId, clientId),
        isNull(trajectories.endedAt),
      ),
    )
    .returning({ slot: trajectories.slot });
  if (ended === undefined) {
    throw new ConflictError('The trajectory is not an open one of the client.');
  }
  if (ended.slot === 'current') {
    await promoteNext(ctx, scope);
  }
}

/**
 * Makes the scope's client's waiting next trajectory the current one and answers its id; null,
 * changing nothing, when no next waits. No other client's next is touched. A value that is not a
 * real `ClientTeamScope` is refused before any query.
 */
export async function promoteNext(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<{ id: string } | null> {
  const { clientId } = teamScopeChecked(scope);
  const [promoted] = await ctx.tx
    .update(trajectories)
    .set({ slot: 'current' })
    .where(
      and(
        eq(trajectories.clientAccountId, clientId),
        eq(trajectories.slot, 'next'),
        isNull(trajectories.endedAt),
      ),
    )
    .returning({ id: trajectories.id });
  return promoted ?? null;
}

/** The client `clientId`'s current trajectories that are ended. */
function endedCurrentsOf(clientId: string): SQL | undefined {
  return and(
    eq(trajectories.clientAccountId, clientId),
    eq(trajectories.slot, 'current'),
    isNotNull(trajectories.endedAt),
  );
}

// The newest ended trajectory first, by when it was ended.
const newestEndedFirst = [desc(trajectories.endedAt), desc(trajectories.id)];

/**
 * The scope's client's trajectories as their team reads them: the open current, else the newest
 * ended current, else null; and the open next, or null. A value that is not a real
 * `ClientTeamScope` is refused before any query.
 */
export async function trajectoriesOf(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<TrajectoryPair> {
  const { clientId } = teamScopeChecked(scope);
  const open = pairOf(
    await ctx.tx
      .select(rowColumns)
      .from(trajectories)
      .where(and(eq(trajectories.clientAccountId, clientId), isNull(trajectories.endedAt))),
  );
  if (open.current !== null) {
    return open;
  }
  const [ended] = await ctx.tx
    .select(rowColumns)
    .from(trajectories)
    .where(endedCurrentsOf(clientId))
    .orderBy(...newestEndedFirst)
    .limit(1);
  return { current: ended ?? null, next: open.next };
}

const clientColumns = {
  slot: trajectories.slot,
  startDate: trajectories.startDate,
  endDate: trajectories.endDate,
  endedAt: trajectories.endedAt,
};

/**
 * The client's own current trajectory — the open one, else the newest ended one, else null — with
 * its slot, dates and end only. A value that is not a real `ClientSelfScope` is refused before any
 * query.
 */
export async function trajectoryForClient(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
): Promise<ClientTrajectoryRow | null> {
  const { clientId } = selfScopeChecked(scope);
  const [open] = await ctx.tx
    .select(clientColumns)
    .from(trajectories)
    .where(
      and(
        eq(trajectories.clientAccountId, clientId),
        eq(trajectories.slot, 'current'),
        isNull(trajectories.endedAt),
      ),
    );
  if (open !== undefined) {
    return open;
  }
  const [ended] = await ctx.tx
    .select(clientColumns)
    .from(trajectories)
    .where(endedCurrentsOf(clientId))
    .orderBy(...newestEndedFirst)
    .limit(1);
  return ended ?? null;
}

/**
 * The id of the client's current trajectory when it runs on `today`, a `YYYY-MM-DD` day — not
 * ended and begun on or before it — held with a share lock in one statement, so that no end or
 * change of it commits before this transaction does; null when none runs. A value that is not a
 * real `ClientSelfScope` is refused before any query.
 */
export async function runningTrajectoryHeld(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  today: string,
): Promise<{ id: string } | null> {
  const { clientId } = selfScopeChecked(scope);
  const [running] = await ctx.tx
    .select({ id: trajectories.id })
    .from(trajectories)
    .where(
      and(
        eq(trajectories.clientAccountId, clientId),
        eq(trajectories.slot, 'current'),
        isNull(trajectories.endedAt),
        lte(trajectories.startDate, today),
      ),
    )
    .for('share');
  return running ?? null;
}

/**
 * Every trajectory of the scope's client, in the order they were started, and every change of
 * their dates, in the order they were made. A value that is not a real `ClientTeamScope` is
 * refused before any query.
 */
export async function trajectoryHistory(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<{ trajectories: TrajectoryRow[]; changes: TrajectoryChangeRow[] }> {
  const { clientId } = teamScopeChecked(scope);
  const rows = await ctx.tx
    .select(rowColumns)
    .from(trajectories)
    .where(eq(trajectories.clientAccountId, clientId))
    .orderBy(asc(trajectories.startedAt), asc(trajectories.id));
  const changes = await ctx.tx
    .select({
      id: trajectoryChanges.id,
      trajectoryId: trajectoryChanges.trajectoryId,
      fromStartDate: trajectoryChanges.fromStartDate,
      fromEndDate: trajectoryChanges.fromEndDate,
      toStartDate: trajectoryChanges.toStartDate,
      toEndDate: trajectoryChanges.toEndDate,
      changedBy: trajectoryChanges.changedBy,
      changedAt: trajectoryChanges.changedAt,
    })
    .from(trajectoryChanges)
    .where(eq(trajectoryChanges.clientAccountId, clientId))
    .orderBy(asc(trajectoryChanges.changedAt), asc(trajectoryChanges.id));
  return {
    trajectories: rows,
    changes: changes.map((change) => ({
      id: change.id,
      trajectoryId: change.trajectoryId,
      from: { startDate: change.fromStartDate, endDate: change.fromEndDate },
      to: { startDate: change.toStartDate, endDate: change.toEndDate },
      changedBy: change.changedBy,
      changedAt: change.changedAt,
    })),
  };
}
