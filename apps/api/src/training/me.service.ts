import type { TodayView, WorkoutForTraining } from '@herstelcoach/shared';
// The one form the database gives an id, a workout's key alike.
import { isAccountId as isIdInTheDatabasesForm } from '../access/access.rules.ts';
import { type ClientSelfScope, isClientSelfScope } from '../access/authorise.ts';
import { organisationTimeZone } from '../accounts/organisations.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { InvalidInputError, NotFoundError } from '../errors.ts';
import { exerciseCount } from './client-schema.rules.ts';
import { exerciseFacts } from './exercise-facts.rules.ts';
import { exercisesByIds } from './exercise-reads.data.ts';
import { newestVersion, versionsSavedAfter } from './schema-versions.data.ts';
import { localDay, nextTrainingDay, workoutsOn } from './today.rules.ts';
import { trainingsLoggedOn } from './trainings.data.ts';
import { markUpdatesSeen, updatesSeenAt } from './updates.data.ts';

function selfScopeChecked(scope: ClientSelfScope): ClientSelfScope {
  if (!isClientSelfScope(scope)) {
    throw new Error('Not a client self scope.');
  }
  return scope;
}

/**
 * The scope's client's today at the clock's time, in the organisation's time zone: the newest
 * schema's workouts, each marked when it falls today and with the latest time it was logged today,
 * the next training day after today, and the versions saved since the client marked the updates
 * seen, each with its saver's name alone. A stored time zone `Intl` does not know, or an empty one,
 * is a fault, never answered with another zone. A value that is not a real `ClientSelfScope` is
 * refused before any query.
 */
export async function today(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  clock: Clock,
): Promise<TodayView> {
  const checked = selfScopeChecked(scope);
  const day = localDay(clock.now(), await organisationTimeZone(ctx));
  const updates = (await versionsSavedAfter(ctx, checked, await updatesSeenAt(ctx, checked))).map(
    ({ savedAt, savedBy }) => ({
      kind: 'schema' as const,
      savedAt: savedAt.toISOString(),
      savedBy: { name: savedBy.name },
    }),
  );
  const newest = await newestVersion(ctx, checked);
  if (newest === null) {
    return { date: day.date, weekday: day.weekday, schema: null, nextTrainingDate: null, updates };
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
