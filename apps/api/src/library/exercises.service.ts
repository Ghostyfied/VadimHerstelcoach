import type { Measure, VideoLink } from '@herstelcoach/shared';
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
  updateVideoLink,
} from './exercises.data.ts';
import { deleteFavourite, insertFavourite } from './favourites.data.ts';

/** An exercise's fields as a request gives them, new or changed; `instructions` is absent for none. */
export type NewExercise = {
  readonly name: string;
  readonly measure: Measure;
  readonly instructions?: string | undefined;
};

/** The link an exercise's row holds; null for none. */
export function linkOf({
  videoSite,
  videoRef,
  videoKey,
}: Pick<ExerciseRow, 'videoSite' | 'videoRef' | 'videoKey'>): VideoLink | null {
  if (videoSite === null || videoRef === null) {
    return null;
  }
  if (videoSite === 'youtube') {
    return { site: 'youtube', ref: videoRef };
  }
  return videoKey === null
    ? { site: 'vimeo', ref: videoRef }
    : { site: 'vimeo', ref: videoRef, key: videoKey };
}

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
 * A new exercise's fields, and its video: a link, or the exercise `copyOf` names, whose link the
 * new exercise starts with.
 */
export type ExerciseToCreate = NewExercise & {
  readonly video?: { readonly link: VideoLink } | { readonly copyOf: string } | undefined;
};

/** The link of the exercise `id`, to copy; `not_found` as `open`, `conflict` when it is archived. */
async function linkToCopy(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  id: string,
): Promise<VideoLink | null> {
  const original = await open(ctx, scope, id);
  if (original.archivedAt !== null) {
    throw new ConflictError('The exercise to copy is archived.');
  }
  return linkOf(original);
}

/**
 * Stores a new exercise made by the scope's practitioner at the clock's time, with its video, and
 * answers its id and whether a link was copied; an exercise to copy without a link gives the new
 * one no video.
 */
export async function create(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  { name, measure, instructions, video }: ExerciseToCreate,
  clock: Clock,
): Promise<{ id: string; videoCopied: boolean }> {
  const copied =
    video !== undefined && 'copyOf' in video ? await linkToCopy(ctx, scope, video.copyOf) : null;
  const link = video !== undefined && 'link' in video ? video.link : copied;
  const id = await insertExercise(
    ctx,
    scope,
    { name, measure, instructions: instructions ?? null },
    clock.now(),
    link,
  );
  return { id, videoCopied: copied !== null };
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

const noLinkHere = 'The exercise is archived or has an uploaded video.';

/** Sets the link of the scope's exercise, in place of any it had; `conflict` as `removeVideo`. */
export async function setVideoLink(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  link: VideoLink,
): Promise<void> {
  if (!(await updateVideoLink(ctx, scope, link))) {
    throw new ConflictError(noLinkHere);
  }
}

/**
 * Removes the link of the scope's exercise; nothing when it has no video. `conflict` when it is
 * archived, and when it has an uploaded video, which this does not remove.
 */
export async function removeVideo(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
): Promise<void> {
  if (!(await updateVideoLink(ctx, scope, null))) {
    throw new ConflictError(noLinkHere);
  }
}

/**
 * Marks the exercise `id` a favourite of the scope's practitioner at the clock's time; a mark that
 * is there already is kept. `not_found` as `open`; `conflict` when the exercise is archived.
 */
export async function markFavourite(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  id: string,
  clock: Clock,
): Promise<void> {
  const exercise = await open(ctx, scope, id);
  if (exercise.archivedAt !== null) {
    throw new ConflictError('The exercise is archived.');
  }
  await insertFavourite(ctx, scope, exercise.id, clock.now());
}

/**
 * Removes the scope's practitioner's favourite mark from the exercise `id`, archived or not;
 * nothing when there is none. `not_found` as `open`.
 */
export async function unmarkFavourite(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  id: string,
): Promise<void> {
  const exercise = await open(ctx, scope, id);
  await deleteFavourite(ctx, scope, exercise.id);
}
