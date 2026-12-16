import type { Measure } from '@herstelcoach/shared';
import type { PractitionerScope } from '../access/authorise.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { NotFoundError } from '../errors.ts';
import {
  type ExerciseListQuery,
  type ExerciseRow,
  exerciseById,
  insertExercise,
  type ListedExercise,
  listExercises,
} from './exercises.data.ts';

/** A new exercise as the request gives it; `instructions` is absent for none. */
export type NewExercise = {
  readonly name: string;
  readonly measure: Measure;
  readonly instructions?: string | undefined;
};

/** The organisation's exercises of the query, each with the scope's practitioner's favourite mark. */
export async function list(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  query: ExerciseListQuery,
): Promise<ListedExercise[]> {
  return listExercises(ctx, scope, query);
}

/**
 * The organisation's exercise `id`, archived or not; an id the organisation has no exercise of, and
 * a text that is no id, are `not_found`.
 */
export async function open(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  id: string,
): Promise<ExerciseRow> {
  const exercise = await exerciseById(ctx, scope, id);
  if (exercise === null) {
    throw new NotFoundError('No such exercise.');
  }
  return exercise;
}

/**
 * Stores a new exercise, with no video, made by the scope's practitioner at the clock's time, and
 * answers its id.
 */
export async function create(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  { name, measure, instructions }: NewExercise,
  clock: Clock,
): Promise<string> {
  return insertExercise(
    ctx,
    scope,
    { name, measure, instructions: instructions ?? null },
    clock.now(),
  );
}
