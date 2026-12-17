import { randomUUID } from 'node:crypto';
import {
  type ExerciseCreateResponse,
  type ExerciseListResponse,
  type ExerciseResponse,
  exerciseChangeRequestSchema,
  exerciseCreateRequestSchema,
  exerciseListQuerySchema,
  parseVideoAddress,
  type VideoLink,
  videoLinkRequestSchema,
  videoUploadCheckRequestSchema,
} from '@herstelcoach/shared';
import type { Context } from 'hono';
import { routePath } from 'hono/route';
import type { Actor } from '../access/actor.ts';
import {
  authorise,
  type ExerciseChangeScope,
  type PractitionerScope,
} from '../access/authorise.ts';
import { sessionStillUsable } from '../accounts/sessions.service.ts';
import type { OrganisationContext } from '../db/database.ts';
import type { OrganisationRef } from '../db/organisation-ref.ts';
import { ConflictError, InvalidInputError, NotAllowedError, NotSignedInError } from '../errors.ts';
import { requestBody } from '../http/request-body.ts';
import { type AppEnv, defineRoutes, type SignedInDependencies } from '../http/routes.ts';
import { errorClass, errorCode } from '../log.ts';
import type { ConversionQueue } from './conversion-queue.ts';
import type { ExerciseListQuery, ExerciseRow } from './exercises.data.ts';
import {
  acceptUpload,
  archive,
  change,
  create,
  linkOf,
  list,
  markFavourite,
  open,
  removeVideo,
  setVideoLink,
  unarchive,
  unmarkFavourite,
  type VideoCopier,
} from './exercises.service.ts';
import { conversionJob, declaredLength, probedUpload, watchHeldPlace } from './upload.ts';
import {
  type AdmissionParts,
  admitUpload,
  checkUpload,
  largestUploadBytes,
  type ReceivingPlace,
  receivingPlaces,
  uploadContentTypes,
} from './upload-admission.ts';
import type { Converter } from './video-converter.ts';
import type { Upload, VideoStore } from './video-store.ts';
import { keepsFreeSpaceFloor, stateOf } from './videos.rules.ts';

/**
 * The video store, the converter and the conversion queue: what the library's routes that handle
 * an uploaded video use. Made once, by `server.ts`, and handed to the library's route sets alone.
 */
export type VideoParts = {
  readonly store: VideoStore;
  readonly converter: Converter;
  readonly queue: ConversionQueue;
};

/** The list's query, parsed with its shared schema; `invalid_input` for one that does not fit it. */
function listQuery(c: Context): ExerciseListQuery {
  const parsed = exerciseListQuerySchema.safeParse(c.req.query());
  if (!parsed.success) {
    throw new InvalidInputError('The query is not valid.');
  }
  const { filter, search } = parsed.data;
  return search === undefined ? { filter } : { filter, search };
}

/**
 * The video an address names, read with `parseVideoAddress`; `invalid_input` for an address it
 * does not recognise, answered with one fixed text that repeats nothing of the address.
 */
function linkOfAddress(address: string): VideoLink {
  const link = parseVideoAddress(address);
  if (link === null) {
    throw new InvalidInputError('The address is not one of a YouTube or Vimeo video.');
  }
  return link;
}

/**
 * An opened exercise's video at `now`: its link, its uploaded video with the state `stateOf` gives
 * it, or null for none.
 */
function videoAnswerOf(exercise: ExerciseRow, now: Date): ExerciseResponse['video'] {
  const { videoId, videoState, videoUploadedAt } = exercise;
  if (videoId !== null && videoState !== null && videoUploadedAt !== null) {
    return { kind: 'upload', state: stateOf({ videoState, videoUploadedAt }, now) };
  }
  const link = linkOf(exercise);
  return link === null ? null : { kind: 'link', ...link };
}

/**
 * Whether the actor may change the exercise: whether `authorise.exerciseChange`, which alone
 * decides it, gives a scope for the row.
 */
function mayChange(actor: Actor, exercise: ExerciseRow): boolean {
  try {
    authorise.exerciseChange(actor, exercise);
    return true;
  } catch (error) {
    if (error instanceof NotAllowedError) {
      return false;
    }
    throw error;
  }
}

/**
 * Reads the exercise of the path in the request's transaction, asks `authorise.exerciseChange` for
 * the actor's scope on that row, and runs `work` with that scope; answers 204. An id the
 * organisation has no exercise of is `not_found` before the check. A change made as the owner on
 * another's exercise is logged once it has committed: the exercise's id, the route's pattern and
 * the acting account's id.
 */
async function changeOfExercise(
  c: Context<AppEnv>,
  { db, log }: SignedInDependencies,
  actor: Actor,
  reader: PractitionerScope,
  work: (ctx: OrganisationContext, scope: ExerciseChangeScope) => Promise<void>,
): Promise<Response> {
  const scope = await db.inOrganisation(actor, async (ctx) => {
    const exercise = await open(ctx, reader, c.req.param('exerciseId') ?? '');
    const changeScope = authorise.exerciseChange(actor, exercise);
    await work(ctx, changeScope);
    return changeScope;
  });
  logOwnerChange(c, log, scope);
  return c.body(null, 204);
}

/**
 * Removes the file of the organisation's uploaded video `videoId`: one a committed change of the
 * exercise `exerciseId` let go of, or one copied from the exercise `copiedFrom` for a new exercise
 * not stored. A removal that fails is logged — the ids, the error's class and code — and the
 * request goes on: the file is left on disk, never served.
 */
async function removeVideoFile(
  c: Context<AppEnv>,
  log: SignedInDependencies['log'],
  store: VideoStore,
  organisation: OrganisationRef,
  videoId: string,
  of: { readonly exerciseId: string } | { readonly copiedFrom: string },
): Promise<void> {
  try {
    await store.remove(organisation, videoId);
  } catch (error) {
    const code = errorCode(error);
    log({
      event: 'video file not removed',
      requestId: c.get('requestId'),
      ...of,
      videoId,
      error: errorClass(error),
      ...(code === undefined ? {} : { code }),
    });
  }
}

/**
 * Removes an upload's folder that no conversion took. A removal that fails is logged with `ids`,
 * the error's class and code, and the request goes on: the next start empties `incoming/`.
 */
async function discardUpload(
  log: SignedInDependencies['log'],
  store: VideoStore,
  upload: Upload,
  ids: Readonly<Record<string, string>>,
): Promise<void> {
  try {
    await store.discard(upload);
  } catch (error) {
    const code = errorCode(error);
    log({
      event: 'upload folder not removed',
      ...ids,
      error: errorClass(error),
      ...(code === undefined ? {} : { code }),
    });
  }
}

/** An upload admitted before its body is read: the scope it is stored under, its body and length. */
type Admitted = {
  readonly scope: ExerciseChangeScope;
  readonly body: ReadableStream<Uint8Array>;
  readonly bytes: number;
};

/**
 * Copies the file of the organisation's uploaded video `videoId`, of the exercise `exerciseId`,
 * under a new video id the server makes, and answers that id. Null, and logged with the ids and a
 * reason, when the video has no file (`no_file`), when the copy would leave less than the disk's
 * floor free (`no_room`), or when the copy fails (`failed`, with the copy's id, the error's class
 * and code); a copy that failed after its file was moved into place has that file removed.
 */
async function copyVideoFile(
  c: Context<AppEnv>,
  log: SignedInDependencies['log'],
  store: VideoStore,
  organisation: OrganisationRef,
  { exerciseId, videoId }: { readonly exerciseId: string; readonly videoId: string },
): Promise<string | null> {
  const notCopied = (
    reason: 'no_file' | 'no_room' | 'failed',
    failure?: { readonly copyId: string | undefined; readonly error: unknown },
  ) => {
    const code = errorCode(failure?.error);
    log({
      event: 'video not copied',
      requestId: c.get('requestId'),
      reason,
      exerciseId,
      videoId,
      ...(failure?.copyId === undefined ? {} : { copyId: failure.copyId }),
      ...(failure === undefined ? {} : { error: errorClass(failure.error) }),
      ...(code === undefined ? {} : { code }),
    });
    return null;
  };
  let copyId: string | undefined;
  try {
    const bytes = await store.size(organisation, videoId);
    if (bytes === undefined) {
      return notCopied('no_file');
    }
    if (!keepsFreeSpaceFloor({ freeBytes: await store.freeBytes(), bytes })) {
      return notCopied('no_room');
    }
    copyId = randomUUID();
    await store.copy(organisation, videoId, copyId);
    return copyId;
  } catch (error) {
    if (copyId !== undefined) {
      // The copy may have failed after its file was moved into place, as on its clean-up.
      await removeVideoFile(c, log, store, organisation, copyId, { copiedFrom: exerciseId });
    }
    return notCopied('failed', { copyId, error });
  }
}

/**
 * For a change made as the owner on another's exercise, the one log line that traces it: the
 * exercise's id, the route's pattern and the acting account's id, and no text of the exercise.
 * Called once the change has committed; nothing for a change made by the creator.
 */
export function logOwnerChange(
  c: Context<AppEnv>,
  log: SignedInDependencies['log'],
  scope: ExerciseChangeScope,
): void {
  if (scope.asOwner) {
    log({
      event: 'exercise changed by the owner',
      requestId: c.get('requestId'),
      route: routePath(c),
      exerciseId: scope.exerciseId,
      accountId: scope.practitionerId,
    });
  }
}

/**
 * The exercise library's routes, for a practitioner with a full session, the owner included; a
 * client is not allowed, and the access check comes before the query or the body is read.
 * `GET /exercises?filter=all|mine|favourites|archived&search=`: the organisation's exercises of
 * the filter, each with its creator's name, the kind of its video and the caller's own favourite
 * mark.
 * `POST /exercises`: a new exercise of the caller's, with a name, a measure and instructions, and
 * a video: a link from `videoAddress`, or the video of the exercise `videoOf` names, which must be
 * of the organisation and not archived — its link, or a copy of its uploaded video's file when
 * that video is ready, the copy has room and succeeds; 201 with its id and whether a video was
 * copied. A copy whose exercise is then not stored has its file removed.
 * `GET /exercises/:exerciseId`: one exercise, archived or not, with the caller's favourite mark and
 * whether the caller may change it. An id of another organisation, and a text that is no id, are
 * `not_found`.
 * `PUT /exercises/:exerciseId`: a new name, measure and instructions for the exercise;
 * `POST /exercises/:exerciseId/archive` and `…/unarchive`. Each for the exercise's creator, and for
 * the owner on another's exercise; any other practitioner is not allowed. A change of an archived
 * exercise, archiving one that is archived and unarchiving one that is not are `conflict`.
 * `PUT /exercises/:exerciseId/video-link`: the exercise's link, from `address`, in place of any
 * video it had; `DELETE /exercises/:exerciseId/video`: its video removed, 204 also when it has
 * none. Each for the creator and the owner as a change is; an archived exercise is `conflict`. An
 * uploaded video they replace or remove has its file removed once the change has committed.
 * Neither contacts the video's site.
 * `PUT` and `DELETE /exercises/:exerciseId/favourite`: the caller's own favourite mark on any
 * exercise of the organisation, set or removed; 204 whether or not it was there. A new mark on an
 * archived exercise is `conflict`; removing one stays possible.
 * `POST /exercises/:exerciseId/video-upload/check`: whether an upload of `bytes` of `contentType`
 * to the exercise would be admitted now, by the decisions of `upload-admission.ts`; 204 or the
 * refusal. It stores nothing, takes no place and writes no file.
 * `PUT /exercises/:exerciseId/video-upload`, a stream route: the video as the request's whole body,
 * of the length it declares. The decisions of `upload-admission.ts` are made before the body is
 * read, and a refusal then ends the connection; the body is then received, probed, and accepted as
 * the exercise's video, being prepared, for its conversion in the queue: 202.
 * `videoParts` is for the routes of an uploaded video: the create route and the two video routes
 * above take the store from it, the check route the store and the queue, the upload all three.
 */
export function exercisesRoutes({ store, converter, queue }: VideoParts) {
  // The uploads this server is receiving.
  const places = receivingPlaces();

  /** What an upload's admission reads of the server, for the request `c`. */
  const admissionParts = (
    c: Context<AppEnv>,
    log: SignedInDependencies['log'],
  ): AdmissionParts => ({
    places,
    queue,
    store,
    log,
    requestId: c.get('requestId'),
  });

  /**
   * As `changeOfExercise`, for a change of the exercise's video that answers the uploaded video it
   * let go of: once the change has committed and the owner's line is logged, that video's file is
   * removed.
   */
  const changeOfVideo = async (
    c: Context<AppEnv>,
    deps: SignedInDependencies,
    actor: Actor,
    reader: PractitionerScope,
    work: (ctx: OrganisationContext, scope: ExerciseChangeScope) => Promise<string | null>,
  ): Promise<Response> => {
    const letGo: { exerciseId: string; videoId: string }[] = [];
    const answer = await changeOfExercise(c, deps, actor, reader, async (ctx, scope) => {
      const videoId = await work(ctx, scope);
      if (videoId !== null) {
        letGo.push({ exerciseId: scope.exerciseId, videoId });
      }
    });
    for (const { exerciseId, videoId } of letGo) {
      await removeVideoFile(c, deps.log, store, actor.organisation, videoId, { exerciseId });
    }
    return answer;
  };

  /**
   * An admitted upload, from its body on: the body received into an upload folder, no more than
   * its declared length; probed; the session read again; a place in the conversion queue reserved;
   * the upload accepted as the exercise's video, the owner's line logged, the replaced video's file
   * removed; and the reserved place given the conversion job: 202. A refusal or error on the way
   * hands the reserved place back and removes the upload's folder; so does a queue that stopped
   * after the upload was accepted, which is still answered 202.
   */
  const receiveUpload = async (
    c: Context<AppEnv>,
    { db, clock, log }: SignedInDependencies,
    actor: Actor,
    { scope, body, bytes }: Admitted,
  ): Promise<Response> => {
    const ids = {
      requestId: c.get('requestId'),
      exerciseId: scope.exerciseId,
      accountId: actor.account.id,
    };
    const upload = await store.receive(body, bytes, c.req.raw.signal);
    // Whether the conversion job took the upload's folder, which is then the job's to remove.
    let handedOn = false;
    try {
      const { hdr } = await probedUpload(converter, upload, c.req.raw.signal, (entry) =>
        log({ ...entry, ...ids }),
      );
      if (!(await db.inOrganisation(actor, (ctx) => sessionStillUsable(ctx, actor, clock.now())))) {
        throw new NotSignedInError('The session ended while the upload arrived.');
      }
      const reserved = queue.reserve();
      if (reserved === undefined) {
        throw new ConflictError('No conversion can wait now; try again in a few minutes.');
      }
      try {
        const videoId = randomUUID();
        const replaced = await db.inOrganisation(actor, (ctx) =>
          acceptUpload(ctx, scope, { videoId, uploadedAt: clock.now() }),
        );
        logOwnerChange(c, log, scope);
        if (replaced !== null) {
          await removeVideoFile(c, log, store, actor.organisation, replaced, {
            exerciseId: scope.exerciseId,
          });
        }
        handedOn = reserved.start(
          conversionJob(
            { store, converter, db, clock, log },
            { upload, organisation: actor.organisation, videoId, hdr, ...ids },
          ),
        );
        return c.body(null, 202);
      } finally {
        // Does nothing to a place that was given its job.
        reserved.release();
      }
    } finally {
      if (!handedOn) {
        await discardUpload(log, store, upload, ids);
      }
    }
  };

  return defineRoutes()
    .full('GET', '/exercises', async (c, { db }, actor) => {
      const scope = authorise.practitioner(actor);
      const query = listQuery(c);
      const exercises = await db.inOrganisation(actor, (ctx) => list(ctx, scope, query));
      const body: ExerciseListResponse = {
        exercises: exercises.map(
          ({ id, name, measure, creatorName, video, favourite, archived }) => ({
            id,
            name,
            measure,
            creatorName,
            video,
            favourite,
            archived,
          }),
        ),
      };
      return c.json(body);
    })
    .full('POST', '/exercises', async (c, { db, clock, log }, actor) => {
      const scope = authorise.practitioner(actor);
      const { videoAddress, videoOf, ...input } = await requestBody(c, exerciseCreateRequestSchema);
      const video =
        videoAddress !== undefined
          ? { link: linkOfAddress(videoAddress) }
          : videoOf !== undefined
            ? { copyOf: videoOf }
            : undefined;
      // The copy made in the actor's organisation, if any: removed when the exercise is not stored.
      let copy = null as { readonly videoId: string; readonly copiedFrom: string } | null;
      const copyVideo: VideoCopier = async (original) => {
        const copyId = await copyVideoFile(c, log, store, actor.organisation, original);
        copy = copyId === null ? null : { videoId: copyId, copiedFrom: original.exerciseId };
        return copyId;
      };
      try {
        const { id, videoCopied } = await db.inOrganisation(actor, (ctx) =>
          create(ctx, scope, { ...input, video }, clock, copyVideo),
        );
        const body: ExerciseCreateResponse = { id, videoCopied };
        return c.json(body, 201);
      } catch (error) {
        if (copy !== null) {
          const { videoId, copiedFrom } = copy;
          await removeVideoFile(c, log, store, actor.organisation, videoId, { copiedFrom });
        }
        throw error;
      }
    })
    .full('GET', '/exercises/:exerciseId', async (c, { db, clock }, actor) => {
      const scope = authorise.practitioner(actor);
      const exercise = await db.inOrganisation(actor, (ctx) =>
        open(ctx, scope, c.req.param('exerciseId') ?? ''),
      );
      const body: ExerciseResponse = {
        id: exercise.id,
        name: exercise.name,
        measure: exercise.measure,
        instructions: exercise.instructions,
        creatorName: exercise.creatorName,
        createdAt: exercise.createdAt.toISOString(),
        archived: exercise.archivedAt !== null,
        favourite: exercise.favourite,
        canChange: mayChange(actor, exercise),
        video: videoAnswerOf(exercise, clock.now()),
      };
      return c.json(body);
    })
    .full('PUT', '/exercises/:exerciseId', async (c, deps, actor) => {
      const reader = authorise.practitioner(actor);
      const input = await requestBody(c, exerciseChangeRequestSchema);
      return changeOfExercise(c, deps, actor, reader, (ctx, scope) => change(ctx, scope, input));
    })
    .full('POST', '/exercises/:exerciseId/archive', async (c, deps, actor) =>
      changeOfExercise(c, deps, actor, authorise.practitioner(actor), (ctx, scope) =>
        archive(ctx, scope, deps.clock),
      ),
    )
    .full('POST', '/exercises/:exerciseId/unarchive', async (c, deps, actor) =>
      changeOfExercise(c, deps, actor, authorise.practitioner(actor), unarchive),
    )
    .full('PUT', '/exercises/:exerciseId/video-link', async (c, deps, actor) => {
      const reader = authorise.practitioner(actor);
      const { address } = await requestBody(c, videoLinkRequestSchema);
      const link = linkOfAddress(address);
      return changeOfVideo(c, deps, actor, reader, (ctx, scope) => setVideoLink(ctx, scope, link));
    })
    .full('DELETE', '/exercises/:exerciseId/video', async (c, deps, actor) =>
      changeOfVideo(c, deps, actor, authorise.practitioner(actor), removeVideo),
    )
    .full('POST', '/exercises/:exerciseId/video-upload/check', async (c, { db, log }, actor) => {
      const reader = authorise.practitioner(actor);
      const { bytes, contentType } = await requestBody(c, videoUploadCheckRequestSchema);
      const exercise = await db.inOrganisation(actor, (ctx) =>
        open(ctx, reader, c.req.param('exerciseId') ?? ''),
      );
      await checkUpload({ actor, exercise, contentType, bytes }, admissionParts(c, log));
      return c.body(null, 204);
    })
    .fullStream(
      'PUT',
      '/exercises/:exerciseId/video-upload',
      async (c, deps, actor) => {
        const { db, clock, log } = deps;
        let admitted: Admitted & { readonly place: ReceivingPlace };
        try {
          const reader = authorise.practitioner(actor);
          const bytes = declaredLength(c.req.header('Content-Length'));
          const body = c.req.raw.body;
          if (body === null) {
            throw new InvalidInputError('An upload carries its video as its body.');
          }
          const exercise = await db.inOrganisation(actor, (ctx) =>
            open(ctx, reader, c.req.param('exerciseId') ?? ''),
          );
          const upload = { actor, exercise, contentType: c.req.header('Content-Type'), bytes };
          admitted = { body, bytes, ...(await admitUpload(upload, admissionParts(c, log))) };
        } catch (error) {
          // The body is never read: the connection ends with the answer.
          c.header('Connection', 'close');
          throw error;
        }
        const { place, ...upload } = admitted;
        let stopWatch = (): void => {};
        try {
          stopWatch = watchHeldPlace(clock, () =>
            log({
              event: 'upload place held long',
              requestId: c.get('requestId'),
              exerciseId: upload.scope.exerciseId,
              accountId: actor.account.id,
            }),
          );
          return await receiveUpload(c, deps, actor, upload);
        } finally {
          stopWatch();
          place.release();
        }
      },
      { contentTypes: uploadContentTypes, maxBytes: largestUploadBytes },
    )
    .full('PUT', '/exercises/:exerciseId/favourite', async (c, { db, clock }, actor) => {
      const scope = authorise.practitioner(actor);
      const id = c.req.param('exerciseId') ?? '';
      await db.inOrganisation(actor, (ctx) => markFavourite(ctx, scope, id, clock));
      return c.body(null, 204);
    })
    .full('DELETE', '/exercises/:exerciseId/favourite', async (c, { db }, actor) => {
      const scope = authorise.practitioner(actor);
      const id = c.req.param('exerciseId') ?? '';
      await db.inOrganisation(actor, (ctx) => unmarkFavourite(ctx, scope, id));
      return c.body(null, 204);
    });
}
