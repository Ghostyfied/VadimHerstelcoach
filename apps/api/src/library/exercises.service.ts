import type { Measure } from '@herstelcoach/shared';
import type { ExerciseChangeScope, PractitionerScope } from '../access/authorise.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import {
  archiveExercise,
  changeExercise,
  type ExerciseListQuery,
  type ExerciseRow,
  exerciseById,
  insertExercise,
  type ListedExercise,
  listExercises,
  unarchiveExercise,
} from './exercises.data.ts';

/** An exercise's fields as a request gives them, new or changed; `instructions` is absent for none. */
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

/** Changes the name, measure and instructions of the scope's exercise; `conflict` when it is archived. */
export async function change(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  { name, measure, instructions }: NewExercise,
): Promise<void> {
  if (!(await changeExercise(ctx, scope, { name, measure, instructions: instructions ?? null }))) {
    throw new ConflictError('The exercise is archived.');
  }
}

/** Archives the scope's exercise at the clock's time; `conflict` when it is archived already. */
export async function archive(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  clock: Clock,
): Promise<void> {
  if (!(await archiveExercise(ctx, scope, clock.now()))) {
    throw new ConflictError('The exercise is archived already.');
  }
}

/** Unarchives the scope's exercise; `conflict` when it is not archived. */
export async function unarchive(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
): Promise<void> {
  if (!(await unarchiveExercise(ctx, scope))) {
    throw new ConflictError('The exercise is not archived.');
  }
}
