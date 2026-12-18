import type { Measure, VideoLink } from '@herstelcoach/shared';
import type {
  ClientSelfScope,
  ExerciseChangeScope,
  PractitionerScope,
} from '../access/authorise.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import {
  archiveExercise,
  changeExercise,
  type ExerciseListQuery,
  type ExerciseRow,
  type ExerciseToStore,
  type ExerciseUpload,
  exerciseById,
  exerciseVideoForClient,
  finishPreparation,
  insertExercise,
  type ListedExercise,
  listExercises,
  storeUpload,
  unarchiveExercise,
  updateVideoLink,
  type VideoLetGo,
} from './exercises.data.ts';
import { deleteFavourite, insertFavourite } from './favourites.data.ts';
import { earliestStillPrepared, linkOf } from './videos.rules.ts';

/** The message of every `not_found` about a video's file that is not there to play. */
export const notReady = 'No video of this exercise is ready to play.';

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
 * The uploaded video of the organisation's exercise `id`, archived or not, for a client of the
 * organisation; an id the organisation has no exercise of, and a text that is no id, are
 * `not_found` with the message of a video not ready to play.
 */
export async function openVideoForClient(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  id: string,
): Promise<ExerciseUpload> {
  const upload = await exerciseVideoForClient(ctx, scope, id);
  if (upload === null) {
    throw new NotFoundError(notReady);
  }
  return upload;
}

/**
 * A new exercise's fields, and its video: a link, or the exercise `copyOf` names, whose video the
 * new exercise starts with.
 */
export type ExerciseToCreate = NewExercise & {
  readonly video?: { readonly link: VideoLink } | { readonly copyOf: string } | undefined;
};

/**
 * Copies the file of the organisation's uploaded video `videoId`, of the exercise `exerciseId`,
 * under a new video id, and answers that id; null when it did not copy it.
 */
export type VideoCopier = (original: {
  readonly exerciseId: string;
  readonly videoId: string;
}) => Promise<string | null>;

/** A new exercise's video, and whether it was copied from the exercise `videoOf` names. */
type NewVideo = Pick<ExerciseToStore, 'link' | 'copiedVideo'> & { readonly copied: boolean };

const noVideo: NewVideo = { link: null, copiedVideo: null, copied: false };

/**
 * The video a copy of the exercise `id` starts with: its link, or a copy of its uploaded video
 * made at `now` by `copyVideo` when that video is ready; none for any other. `not_found` as
 * `open`, `conflict` when the exercise is archived.
 */
async function videoToCopy(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  id: string,
  now: Date,
  copyVideo: VideoCopier,
): Promise<NewVideo> {
  const original = await open(ctx, scope, id);
  if (original.archivedAt !== null) {
    throw new ConflictError('The exercise to copy is archived.');
  }
  const link = linkOf(original);
  if (link !== null) {
    return { link, copiedVideo: null, copied: true };
  }
  if (original.videoId === null || original.videoState !== 'ready') {
    return noVideo;
  }
  const copyId = await copyVideo({ exerciseId: original.id, videoId: original.videoId });
  return copyId === null
    ? noVideo
    : { link: null, copiedVideo: { videoId: copyId, uploadedAt: now }, copied: true };
}

/**
 * Stores a new exercise made by the scope's practitioner at the clock's time, with its video, and
 * answers its id and whether a video was copied: a link, or an uploaded video that is ready, whose
 * file `copyVideo` copies before the exercise is stored. An exercise to copy without either gives
 * the new one no video. A file copied for a new exercise that is then not stored is the caller's
 * to remove.
 */
export async function create(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  { name, measure, instructions, video }: ExerciseToCreate,
  clock: Clock,
  copyVideo: VideoCopier,
): Promise<{ id: string; videoCopied: boolean }> {
  const now = clock.now();
  const { copied, ...start } =
    video === undefined
      ? noVideo
      : 'link' in video
        ? { link: video.link, copiedVideo: null, copied: false }
        : await videoToCopy(ctx, scope, video.copyOf, now, copyVideo);
  const id = await insertExercise(
    ctx,
    scope,
    { name, measure, instructions: instructions ?? null, ...start },
    now,
  );
  return { id, videoCopied: copied };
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

/** The uploaded video a change of the video let go of; `conflict` when the exercise is archived. */
function letGoOf(change: VideoLetGo | undefined): string | null {
  if (change === undefined) {
    throw new ConflictError('The exercise is archived.');
  }
  return change.letGo;
}

/**
 * Sets the link of the scope's exercise, in place of any video it had, and answers the uploaded
 * video it replaced, whose file the caller removes once this has committed; `conflict` when the
 * exercise is archived.
 */
export async function setVideoLink(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  link: VideoLink,
): Promise<string | null> {
  return letGoOf(await updateVideoLink(ctx, scope, link));
}

/**
 * Removes the video of the scope's exercise, a link or an uploaded video, and answers the uploaded
 * video it removed, whose file the caller removes once this has committed; nothing when it has no
 * video. `conflict` when the exercise is archived.
 */
export async function removeVideo(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
): Promise<string | null> {
  return letGoOf(await updateVideoLink(ctx, scope, null));
}

/**
 * Gives the scope's exercise the uploaded video `videoId`, being prepared since `uploadedAt`, in
 * place of any video it had, and answers the uploaded video it replaced, whose file the caller
 * removes once this has committed. The exercise's row is locked until the transaction ends, so two
 * uploads to one exercise follow one another. `conflict` when the exercise is archived.
 */
export async function acceptUpload(
  ctx: OrganisationContext,
  scope: ExerciseChangeScope,
  upload: { readonly videoId: string; readonly uploadedAt: Date },
): Promise<string | null> {
  return letGoOf(await storeUpload(ctx, scope, upload));
}

/**
 * Marks the video `videoId` of the exercise `exerciseId` with the outcome of its conversion while
 * it is still that exercise's video, still being prepared, and uploaded no more than 15 minutes
 * before `now`; whether it did. A video replaced, removed or failed meanwhile is left as it is.
 */
export async function finishUpload(
  ctx: OrganisationContext,
  {
    exerciseId,
    videoId,
    outcome,
    now,
  }: {
    readonly exerciseId: string;
    readonly videoId: string;
    readonly outcome: 'ready' | 'failed';
    readonly now: Date;
  },
): Promise<boolean> {
  return finishPreparation(ctx, {
    exerciseId,
    videoId,
    state: outcome,
    uploadedFrom: earliestStillPrepared(now),
  });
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
