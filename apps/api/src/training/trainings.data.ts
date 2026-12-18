import type { Measure, Pain } from '@herstelcoach/shared';
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { isAccountId as isIdInTheDatabasesForm } from '../access/access.rules.ts';
import { type ClientSelfScope, isClientSelfScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { accounts, trainingLines, trainingSets, trainings } from '../db/schema.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import type { NewTraining, TrainingChanges } from './trainings.rules.ts';

/** A training as stored: its lines in order, each with its sets in order. */
export type LoggedTraining = {
  readonly id: string;
  readonly loggedAt: Date;
  readonly loggedOn: string;
  readonly editedAt: Date | null;
  readonly workoutName: string;
  readonly note: string | null;
  readonly lines: readonly {
    readonly lineKey: string;
    readonly exerciseName: string;
    readonly measure: Measure;
    readonly prescribed: {
      readonly sets: number;
      readonly amount: number;
      readonly weightKg: number | null;
    };
    readonly effort: number | null;
    readonly pain: Pain | null;
    readonly sets: readonly {
      readonly amount: number | null;
      readonly weightKg: number | null;
      readonly done: boolean;
      readonly asPrescribed: boolean;
    }[];
  }[];
};

/** A training in a list: which workout it was, when, and when it was last edited. */
export type TrainingListItem = {
  readonly id: string;
  readonly workoutKey: string;
  readonly workoutName: string;
  readonly loggedAt: Date;
  readonly loggedOn: string;
  readonly editedAt: Date | null;
};

function selfScopeChecked(scope: ClientSelfScope): ClientSelfScope {
  if (!isClientSelfScope(scope)) {
    throw new Error('Not a client self scope.');
  }
  return scope;
}

/**
 * Stores `training`, built against the scope's client's version `schemaVersionId`, with its lines
 * and sets, and answers its id, created. For a request id the client already stored, nothing is
 * written: the stored training's id is answered, not created, when it is of the same workout and
 * version, and `ConflictError` otherwise. A value that is not a real `ClientSelfScope` is refused
 * before any query.
 */
export async function insertTraining(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  training: NewTraining,
  schemaVersionId: string,
): Promise<{ id: string; created: boolean }> {
  const { clientId } = selfScopeChecked(scope);
  const [row] = await ctx.tx
    .insert(trainings)
    .values({
      // The client's own organisation. The context reads no account of another, so a client of
      // another organisation gives none here and the database refuses the row.
      organisationId: sql`(select ${accounts.organisationId} from ${accounts} where ${accounts.id} = ${clientId})`,
      clientAccountId: clientId,
      requestId: training.requestId,
      schemaVersionId,
      workoutKey: training.workoutKey,
      workoutName: training.workoutName,
      loggedAt: training.loggedAt,
      loggedOn: training.loggedOn,
      note: training.note,
    })
    .onConflictDoNothing({
      target: [trainings.organisationId, trainings.clientAccountId, trainings.requestId],
    })
    .returning({ id: trainings.id, organisationId: trainings.organisationId });
  if (row === undefined) {
    const stored = await storedOfRequest(ctx, scope, training, schemaVersionId);
    if (stored === null) {
      throw new Error('A training of this request was neither stored nor found.');
    }
    return stored;
  }
  const client = { organisationId: row.organisationId, clientAccountId: clientId };
  const lines = await ctx.tx
    .insert(trainingLines)
    .values(
      training.lines.map((line) => ({
        ...client,
        trainingId: row.id,
        position: line.position,
        lineKey: line.lineKey,
        exerciseId: line.exerciseId,
        exerciseName: line.exerciseName,
        measure: line.measure,
        prescribedSets: line.prescribedSets,
        prescribedAmount: line.prescribedAmount,
        prescribedWeightKg: line.prescribedWeightKg,
        effort: line.effort,
        pain: line.pain,
      })),
    )
    .returning({ id: trainingLines.id, position: trainingLines.position });
  const lineIds = new Map(lines.map((line) => [line.position, line.id]));
  await ctx.tx.insert(trainingSets).values(
    training.lines.flatMap((line) => {
      const trainingLineId = lineIds.get(line.position);
      if (trainingLineId === undefined) {
        throw new Error('A line of the training was not stored.');
      }
      return line.sets.map((set) => ({
        ...client,
        trainingLineId,
        position: set.position,
        amount: set.amount,
        weightKg: set.weightKg,
        done: set.done,
        asPrescribed: set.asPrescribed,
      }));
    }),
  );
  return { id: row.id, created: true };
}

/**
 * The scope's client's training of `training.requestId`, the answer to that request id sent again:
 * its id, not created, when it is of `training`'s workout and the version `schemaVersionId`;
 * `ConflictError` when it is another; null when the client stored none. A value that is not a real
 * `ClientSelfScope` is refused before any query.
 */
export async function storedOfRequest(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  training: NewTraining,
  schemaVersionId: string,
): Promise<{ id: string; created: false } | null> {
  const { clientId } = selfScopeChecked(scope);
  const [stored] = await ctx.tx
    .select({
      id: trainings.id,
      workoutKey: trainings.workoutKey,
      schemaVersionId: trainings.schemaVersionId,
    })
    .from(trainings)
    .where(
      and(eq(trainings.clientAccountId, clientId), eq(trainings.requestId, training.requestId)),
    );
  if (stored === undefined) {
    return null;
  }
  if (stored.workoutKey !== training.workoutKey || stored.schemaVersionId !== schemaVersionId) {
    throw new ConflictError('A training of this request is another one.');
  }
  return { id: stored.id, created: false };
}

/**
 * The scope's client's training `id` with its lines and sets, or null for none, and, before any
 * query, for a text that is not an id in the database's form. A value that is not a real
 * `ClientSelfScope` is refused before any query.
 */
export async function trainingById(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  id: string,
): Promise<LoggedTraining | null> {
  const { clientId } = selfScopeChecked(scope);
  if (!isIdInTheDatabasesForm(id)) {
    return null;
  }
  const [training] = await ctx.tx
    .select({
      id: trainings.id,
      loggedAt: trainings.loggedAt,
      loggedOn: trainings.loggedOn,
      editedAt: trainings.editedAt,
      workoutName: trainings.workoutName,
      note: trainings.note,
    })
    .from(trainings)
    .where(and(eq(trainings.clientAccountId, clientId), eq(trainings.id, id)));
  if (training === undefined) {
    return null;
  }
  const ofTraining = and(
    eq(trainingLines.clientAccountId, clientId),
    eq(trainingLines.trainingId, training.id),
  );
  const lines = await ctx.tx
    .select({
      id: trainingLines.id,
      lineKey: trainingLines.lineKey,
      exerciseName: trainingLines.exerciseName,
      measure: trainingLines.measure,
      prescribedSets: trainingLines.prescribedSets,
      prescribedAmount: trainingLines.prescribedAmount,
      prescribedWeightKg: trainingLines.prescribedWeightKg,
      effort: trainingLines.effort,
      pain: trainingLines.pain,
    })
    .from(trainingLines)
    .where(ofTraining)
    .orderBy(asc(trainingLines.position));
  const sets = await ctx.tx
    .select({
      lineId: trainingSets.trainingLineId,
      amount: trainingSets.amount,
      weightKg: trainingSets.weightKg,
      done: trainingSets.done,
      asPrescribed: trainingSets.asPrescribed,
    })
    .from(trainingSets)
    .innerJoin(trainingLines, eq(trainingLines.id, trainingSets.trainingLineId))
    .where(and(eq(trainingSets.clientAccountId, clientId), ofTraining))
    .orderBy(asc(trainingSets.position));
  return {
    ...training,
    lines: lines.map((line) => ({
      lineKey: line.lineKey,
      exerciseName: line.exerciseName,
      measure: line.measure,
      prescribed: {
        sets: line.prescribedSets,
        amount: line.prescribedAmount,
        weightKg: line.prescribedWeightKg,
      },
      effort: line.effort,
      pain: line.pain,
      sets: sets
        .filter((set) => set.lineId === line.id)
        .map(({ amount, weightKg, done, asPrescribed }) => ({
          amount,
          weightKg,
          done,
          asPrescribed,
        })),
    })),
  };
}

/** The client `clientId`'s trainings that meet `condition`, the latest logged first. */
function listOf(
  ctx: OrganisationContext,
  clientId: string,
  condition?: SQL,
): Promise<TrainingListItem[]> {
  return ctx.tx
    .select({
      id: trainings.id,
      workoutKey: trainings.workoutKey,
      workoutName: trainings.workoutName,
      loggedAt: trainings.loggedAt,
      loggedOn: trainings.loggedOn,
      editedAt: trainings.editedAt,
    })
    .from(trainings)
    .where(and(eq(trainings.clientAccountId, clientId), condition))
    .orderBy(desc(trainings.loggedAt), desc(trainings.id));
}

/**
 * The scope's client's trainings, the latest logged first. A value that is not a real
 * `ClientSelfScope` is refused before any query.
 */
export async function trainingsOf(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
): Promise<TrainingListItem[]> {
  const { clientId } = selfScopeChecked(scope);
  return listOf(ctx, clientId);
}

/**
 * The scope's client's trainings logged on `date`, a day in the organisation's time zone, the
 * latest logged first. A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function trainingsLoggedOn(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  date: string,
): Promise<TrainingListItem[]> {
  const { clientId } = selfScopeChecked(scope);
  return listOf(ctx, clientId, eq(trainings.loggedOn, date));
}

/**
 * Applies `changes` to the scope's client's training `id` and marks it edited at `now`, only when
 * it was last edited at `basedOnEditedAt` — null for a training never edited — in the statement
 * that checks it; `ConflictError` otherwise, and for a training the client does not have, changing
 * nothing. `NotFoundError`, before any query, for a text that is not an id in the database's form.
 * The one function that updates a training, its lines or its sets. A value that is not a real
 * `ClientSelfScope` is refused before any query.
 */
export async function updateTraining(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  id: string,
  basedOnEditedAt: Date | null,
  changes: TrainingChanges,
  now: Date,
): Promise<void> {
  const { clientId } = selfScopeChecked(scope);
  if (!isIdInTheDatabasesForm(id)) {
    throw new NotFoundError('The training was not found.');
  }
  const [edited] = await ctx.tx
    .update(trainings)
    .set({ editedAt: now, note: changes.note })
    .where(
      and(
        eq(trainings.id, id),
        eq(trainings.clientAccountId, clientId),
        sql`${trainings.editedAt} is not distinct from ${sql.param(basedOnEditedAt, trainings.editedAt)}`,
      ),
    )
    .returning({ id: trainings.id });
  if (edited === undefined) {
    throw new ConflictError('The training was changed since.');
  }
  for (const line of changes.lines) {
    const changed = await ctx.tx
      .update(trainingLines)
      .set({ effort: line.effort, pain: line.pain })
      .where(lineOf(clientId, id, line.lineKey))
      .returning({ id: trainingLines.id });
    oneRowChanged(changed);
  }
  for (const set of changes.sets) {
    const changed = await ctx.tx
      .update(trainingSets)
      .set({
        amount: set.amount,
        weightKg: set.weightKg,
        done: set.done,
        asPrescribed: set.asPrescribed,
      })
      .where(
        and(
          eq(trainingSets.clientAccountId, clientId),
          eq(trainingSets.position, set.position),
          inArray(
            trainingSets.trainingLineId,
            ctx.tx
              .select({ id: trainingLines.id })
              .from(trainingLines)
              .where(lineOf(clientId, id, set.lineKey)),
          ),
        ),
      )
      .returning({ id: trainingSets.id });
    oneRowChanged(changed);
  }
}

/** The client's line `lineKey` of training `trainingId`. */
function lineOf(clientId: string, trainingId: string, lineKey: string): SQL | undefined {
  return and(
    eq(trainingLines.clientAccountId, clientId),
    eq(trainingLines.trainingId, trainingId),
    eq(trainingLines.lineKey, lineKey),
  );
}

/** Throws, undoing the whole edit, unless a change met exactly one row of the training. */
function oneRowChanged(rows: readonly unknown[]): void {
  if (rows.length !== 1) {
    throw new Error('A change names no row of the training.');
  }
}
