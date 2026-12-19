import type {
  ClientTrajectory,
  TodayView,
  TrainingEdit,
  TrainingInput,
  TrainingList,
  TrainingView,
  WorkoutForTraining,
} from '@herstelcoach/shared';
// The one form the database gives an id, a workout's key alike.
import { isAccountId as isIdInTheDatabasesForm } from '../access/access.rules.ts';
import { type ClientScope, type ClientSelfScope, isClientSelfScope } from '../access/authorise.ts';
import { organisationTimeZone } from '../accounts/organisations.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors.ts';
import { exerciseCount } from './client-schema.rules.ts';
import { exerciseFacts } from './exercise-facts.rules.ts';
import { exercisesByIds } from './exercise-reads.data.ts';
import { newestVersion, versionByNumber, versionsSavedAfter } from './schema-versions.data.ts';
import { localDay, nextTrainingDay, workoutsOn } from './today.rules.ts';
import {
  insertTraining,
  type LoggedTraining,
  storedOfRequest,
  trainingById,
  trainingForTeam,
  trainingsLoggedOn,
  trainingsOf,
  updateTraining,
} from './trainings.data.ts';
import { applyEdit, buildTraining } from './trainings.rules.ts';
import {
  type ClientTrajectoryRow,
  runningTrajectoryHeld,
  trajectoryForClient,
} from './trajectories.data.ts';
import { trajectoryState, weekOf } from './trajectories.rules.ts';
import { markUpdatesSeen, updatesSeenAt } from './updates.data.ts';

function selfScopeChecked(scope: ClientSelfScope): ClientSelfScope {
  if (!isClientSelfScope(scope)) {
    throw new Error('Not a client self scope.');
  }
  return scope;
}

/**
 * Holds the scope's client's current trajectory, running on `today`, until this transaction ends;
 * `ConflictError` when none runs.
 */
async function holdRunningTrajectory(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  today: string,
): Promise<void> {
  if ((await runningTrajectoryHeld(ctx, scope, today)) === null) {
    throw new ConflictError('The trajectory is not running.');
  }
}

/**
 * The client's own trajectory as their today view shows it, field by field: its state on `today`,
 * its dates, and the week when it runs or the day it ended in `timeZone` when it has ended.
 */
function clientTrajectoryOf(
  row: ClientTrajectoryRow | null,
  today: string,
  timeZone: string,
): ClientTrajectory {
  if (row === null) {
    return { state: 'none' };
  }
  const { startDate, endDate } = row;
  const state = trajectoryState(row, today);
  if (state === 'planned') {
    return { state, startDate, endDate };
  }
  if (state === 'running') {
    const week = weekOf(startDate, endDate, today);
    return { state, startDate, endDate, week: { number: week.number, of: week.of } };
  }
  if (state === 'ended' && row.endedAt !== null) {
    return { state, startDate, endDate, endedOn: localDay(row.endedAt, timeZone).date };
  }
  throw new Error("A next trajectory was read as the client's own.");
}

/**
 * The scope's client's today at the clock's time, in the organisation's time zone: the newest
 * schema's workouts, each marked when it falls today and with the latest time it was logged today,
 * the next training day after today, the versions saved since the client marked the updates seen,
 * each with its saver's name alone, and the client's current trajectory — never a next one. A
 * stored time zone `Intl` does not know, or an empty one, is a fault, never answered with another
 * zone. A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function today(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  clock: Clock,
): Promise<TodayView> {
  const checked = selfScopeChecked(scope);
  const timeZone = await organisationTimeZone(ctx);
  const day = localDay(clock.now(), timeZone);
  const trajectory = clientTrajectoryOf(
    await trajectoryForClient(ctx, checked),
    day.date,
    timeZone,
  );
  const updates = (await versionsSavedAfter(ctx, checked, await updatesSeenAt(ctx, checked))).map(
    ({ savedAt, savedBy }) => ({
      kind: 'schema' as const,
      savedAt: savedAt.toISOString(),
      savedBy: { name: savedBy.name },
    }),
  );
  const newest = await newestVersion(ctx, checked);
  if (newest === null) {
    return {
      date: day.date,
      weekday: day.weekday,
      schema: null,
      nextTrainingDate: null,
      updates,
      trajectory,
    };
  }
  // The latest first, so the first of a workout is the latest time it was logged today.
  const loggedToday = await trainingsLoggedOn(ctx, checked, day.date);
  const todays = new Set(workoutsOn(newest.document, day.weekday).map((workout) => workout.key));
  return {
    date: day.date,
    weekday: day.weekday,
    schema: {
      versionNumber: newest.number,
      workouts: newest.document.workouts.map((workout) => ({
        key: workout.key,
        name: workout.name,
        weekdays: workout.weekdays,
        exerciseCount: exerciseCount(workout),
        today: todays.has(workout.key),
        loggedTodayAt:
          loggedToday
            .find((training) => training.workoutKey === workout.key)
            ?.loggedAt.toISOString() ?? null,
      })),
    },
    nextTrainingDate: nextTrainingDay(newest.document, day),
    updates,
    trajectory,
  };
}

/**
 * Marks the scope's client's updates seen up to `upTo`, the newest time the list showed; a later
 * mark is kept. `InvalidInputError`, before any query, for an `upTo` after the clock's time. A
 * value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function markSeen(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  upTo: Date,
  clock: Clock,
): Promise<void> {
  const checked = selfScopeChecked(scope);
  if (upTo.getTime() > clock.now().getTime()) {
    throw new InvalidInputError('The updates cannot be marked seen up to a time after now.');
  }
  await markUpdatesSeen(ctx, checked, upTo);
}

/**
 * The workout `workoutKey` of the scope's client's newest version, each line's exercise with its
 * name, instructions and the video a client may play at the clock's time, as the library holds
 * them now. `NotFoundError` for a key of no workout of that version, for a client with no schema,
 * and, before any query, for a text that is not a key in the database's form. A value that is not
 * a real `ClientSelfScope` is refused before any query.
 */
export async function workoutForTraining(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  workoutKey: string,
  clock: Clock,
): Promise<WorkoutForTraining> {
  const checked = selfScopeChecked(scope);
  if (!isIdInTheDatabasesForm(workoutKey)) {
    throw new NotFoundError('The workout was not found.');
  }
  const newest = await newestVersion(ctx, checked);
  const workout = newest?.document.workouts.find((each) => each.key === workoutKey);
  if (newest === null || workout === undefined) {
    throw new NotFoundError('The workout was not found.');
  }
  const exercises = await exercisesByIds(
    ctx,
    workout.blocks.flatMap((block) => block.lines.map((line) => line.exerciseId)),
  );
  const now = clock.now();
  return {
    versionNumber: newest.number,
    workout: {
      key: workout.key,
      name: workout.name,
      blocks: workout.blocks.map((block) => ({
        key: block.key,
        name: block.name,
        lines: block.lines.map((line) => {
          const row = exercises.get(line.exerciseId);
          // A stored line's exercise was the organisation's when it was saved, and is never deleted.
          if (row === undefined) {
            throw new Error('An exercise of a stored schema was not found.');
          }
          const { id, name, instructions, video } = exerciseFacts(row, now);
          return {
            key: line.key,
            exercise: { id, name, instructions, video },
            measure: line.measure,
            sets: line.sets,
            amount: line.amount,
            weightKg: line.weightKg,
          };
        }),
      })),
    },
  };
}

/** A stored training as the client reads it, field by field. */
function viewOf(training: LoggedTraining): TrainingView {
  return {
    id: training.id,
    loggedAt: training.loggedAt.toISOString(),
    loggedOn: training.loggedOn,
    editedAt: training.editedAt?.toISOString() ?? null,
    workoutName: training.workoutName,
    note: training.note,
    lines: training.lines.map((line) => ({
      lineKey: line.lineKey,
      exerciseName: line.exerciseName,
      measure: line.measure,
      prescribed: {
        sets: line.prescribed.sets,
        amount: line.prescribed.amount,
        weightKg: line.prescribed.weightKg,
      },
      effort: line.effort,
      pain: line.pain,
      sets: line.sets.map((set) => ({
        amount: set.amount,
        weightKg: set.weightKg,
        done: set.done,
        asPrescribed: set.asPrescribed,
      })),
    })),
  };
}

/** The scope's client's training `id`, read back; one just stored or changed is always there. */
async function storedView(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  id: string,
): Promise<TrainingView> {
  const stored = await trainingById(ctx, scope, id);
  if (stored === null) {
    throw new Error('A training just stored was not found.');
  }
  return viewOf(stored);
}

/**
 * Stores "done" on the workout `input.workoutKey` of the scope's client's version
 * `input.versionNumber` — the version the page opened, not the newest — logged at the clock's time
 * on the organisation's day, and answers it as stored, `created`. For a request id the client
 * already stored, the stored training is answered, not created, when it is of the same workout and
 * version, and `ConflictError` otherwise, whatever the trajectory. A new training is stored only
 * while the client's current trajectory runs, which it holds until the training is committed;
 * `ConflictError` otherwise. `NotFoundError` for a number of no version of the client and for a
 * workout or line key the version does not have; `InvalidInputError` for any other difference from
 * the workout. `input` has passed `trainingInputSchema`. A value that is not a real
 * `ClientSelfScope` is refused before any query.
 */
export async function logTraining(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  input: TrainingInput,
  clock: Clock,
): Promise<{ training: TrainingView; created: boolean }> {
  const checked = selfScopeChecked(scope);
  const version = await versionByNumber(ctx, checked, input.versionNumber);
  if (version === null) {
    throw new NotFoundError('The schema version was not found.');
  }
  const workout = version.document.workouts.find((each) => each.key === input.workoutKey);
  if (workout === undefined) {
    throw new NotFoundError('The workout was not found.');
  }
  const now = clock.now();
  const day = localDay(now, await organisationTimeZone(ctx));
  const exercises = await exercisesByIds(
    ctx,
    workout.blocks.flatMap((block) => block.lines.map((line) => line.exerciseId)),
  );
  const training = buildTraining(version.document, workout.key, input, exercises, day, now);
  const stored = await storedOfRequest(ctx, checked, training, version.id);
  if (stored !== null) {
    return { training: await storedView(ctx, checked, stored.id), created: false };
  }
  await holdRunningTrajectory(ctx, checked, day.date);
  const { id, created } = await insertTraining(ctx, checked, training, version.id);
  return { training: await storedView(ctx, checked, id), created };
}

/**
 * The scope's client's trainings, the latest logged first, each with the fields of a summary alone.
 * A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function listTrainings(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
): Promise<TrainingList> {
  const checked = selfScopeChecked(scope);
  const trainings = await trainingsOf(ctx, checked);
  return {
    trainings: trainings.map((training) => ({
      id: training.id,
      loggedAt: training.loggedAt.toISOString(),
      loggedOn: training.loggedOn,
      workoutName: training.workoutName,
      editedAt: training.editedAt?.toISOString() ?? null,
    })),
  };
}

/**
 * The scope's client's training `id` as stored. `NotFoundError` for another client's, another
 * organisation's or none, and, before any query, for a text that is not an id in the database's
 * form. A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function trainingView(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  id: string,
): Promise<TrainingView> {
  const checked = selfScopeChecked(scope);
  const stored = await trainingById(ctx, checked, id);
  if (stored === null) {
    throw new NotFoundError('The training was not found.');
  }
  return viewOf(stored);
}

/**
 * The scope's client's training `id` as stored, for a member of the client's team or the client
 * themself: the same fields the client reads of it. `NotFoundError` for another client's, another
 * organisation's or none, and, before any query, for a text that is not an id in the database's
 * form. A value that is not a real `ClientScope` is refused before any query.
 */
export async function clientTrainingView(
  ctx: OrganisationContext,
  scope: ClientScope,
  id: string,
): Promise<TrainingView> {
  const stored = await trainingForTeam(ctx, scope, id);
  if (stored === null) {
    throw new NotFoundError('The training was not found.');
  }
  return viewOf(stored);
}

/**
 * Applies `edit` to the scope's client's training `id`, marked edited at the clock's time, and
 * answers it as stored. The stored training is read first: `NotFoundError` for another client's,
 * another organisation's or none, and, before any query, for a text that is not an id in the
 * database's form; then the client's current trajectory, which must run on the organisation's
 * day, and is held until the edit is committed: `ConflictError` otherwise. An edit that changes
 * nothing answers the training and writes nothing, whatever copy it was made on; one that changes
 * something is stored only when the training was last edited at `edit.basedOnEditedAt`, and is
 * `ConflictError` otherwise. `edit` has passed `trainingEditSchema`.
 * A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function editTraining(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  id: string,
  edit: TrainingEdit,
  clock: Clock,
): Promise<TrainingView> {
  const checked = selfScopeChecked(scope);
  const stored = await trainingById(ctx, checked, id);
  if (stored === null) {
    throw new NotFoundError('The training was not found.');
  }
  const now = clock.now();
  await holdRunningTrajectory(ctx, checked, localDay(now, await organisationTimeZone(ctx)).date);
  const changes = applyEdit(stored, edit, now);
  if (changes === null) {
    return viewOf(stored);
  }
  const basedOnEditedAt = edit.basedOnEditedAt === null ? null : new Date(edit.basedOnEditedAt);
  await updateTraining(ctx, checked, id, basedOnEditedAt, changes, now);
  return storedView(ctx, checked, id);
}
