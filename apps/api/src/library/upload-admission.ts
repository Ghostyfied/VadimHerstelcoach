import { VIDEO_UPLOAD_MAX_BYTES } from '@herstelcoach/shared';
import type { Actor } from '../access/actor.ts';
import { authorise, type ExerciseChangeScope } from '../access/authorise.ts';
import { ConflictError, NotAllowedError, VideoTooLargeError } from '../errors.ts';
import { acceptsContentType } from '../http/cross-site-check.ts';
import type { StreamBody } from '../http/routes.ts';
import type { Log } from '../log.ts';
import { type ConversionQueue, waitingLimit } from './conversion-queue.ts';
import type { ExerciseRow } from './exercises.data.ts';
import type { VideoStore } from './video-store.ts';
import { keepsFreeSpaceFloor } from './videos.rules.ts';

/** The largest upload, in bytes: 500 megabytes, the limit the web app refuses a larger file by. */
export const largestUploadBytes = VIDEO_UPLOAD_MAX_BYTES;

/** The content types an upload may declare: any video, or a file whose type is not known. */
export const uploadContentTypes: StreamBody['contentTypes'] = Object.freeze({
  prefix: 'video/',
  exact: Object.freeze(['application/octet-stream']),
});

// How many uploads the server receives at once.
const receivingLimit = 2;

/** A place an upload holds while its body is received; `release` hands it back, once. */
export type ReceivingPlace = { release(): void };

/** The uploads the server is receiving, each by an account. */
export type ReceivingPlaces = {
  /** Whether an upload by the account could be received now: fewer than 2 are, none of them its. */
  free(accountId: string): boolean;
  /** A place for an upload by the account, counted and taken in one step; nothing when not free. */
  take(accountId: string): ReceivingPlace | undefined;
};

/** No upload being received yet: one set of places, for the server's lifetime. */
export function receivingPlaces(): ReceivingPlaces {
  const holders = new Set<{ readonly accountId: string }>();
  const free = (accountId: string): boolean =>
    holders.size < receivingLimit && ![...holders].some((holder) => holder.accountId === accountId);
  return {
    free,
    take(accountId) {
      if (!free(accountId)) {
        return undefined;
      }
      const holder = { accountId };
      holders.add(holder);
      return {
        release() {
          holders.delete(holder);
        },
      };
    },
  };
}

/** An upload asked for: who sends it, to which exercise, and the type and size it declares. */
export type UploadToAdmit = {
  readonly actor: Actor;
  /** The exercise's row, as the data access returned it in the request's transaction. */
  readonly exercise: Pick<ExerciseRow, 'id' | 'createdBy' | 'archivedAt'>;
  readonly contentType: string | undefined;
  readonly bytes: number;
};

/** What the decision reads of the server, and where it logs a refusal for want of disk space. */
export type AdmissionParts = {
  readonly places: ReceivingPlaces;
  readonly queue: Pick<ConversionQueue, 'waiting'>;
  readonly store: Pick<VideoStore, 'freeBytes'>;
  readonly log: Log;
  readonly requestId: string;
};

const busy = 'The server cannot take this upload now; try again in a few minutes.';

// What the check holds: no place, so nothing to hand back.
const noPlace: ReceivingPlace = { release() {} };

/**
 * The one decision on an upload, in this order: the exercise is not archived (`conflict`); the
 * actor may change it (`not_allowed`); the content type is one an upload declares (`not_allowed`);
 * the size is at most the largest (`video_too_large`); fewer uploads are being received than the
 * limit, none by this account, and fewer conversions wait than the queue's limit (`conflict`); the
 * disk keeps its floor free after the upload (`conflict`, logged). `hold` counts the uploads being
 * received and answers the place this one holds among them, or nothing when none is free; it runs
 * in the same step as the queue's count, nothing awaited between, and its place is handed back
 * when the disk's answer refuses the upload or fails.
 */
async function decide(
  { actor, exercise, contentType, bytes }: UploadToAdmit,
  { queue, store, log, requestId }: AdmissionParts,
  hold: (accountId: string) => ReceivingPlace | undefined,
): Promise<{ readonly scope: ExerciseChangeScope; readonly place: ReceivingPlace }> {
  if (exercise.archivedAt !== null) {
    throw new ConflictError('The exercise is archived.');
  }
  const scope = authorise.exerciseChange(actor, exercise);
  if (!acceptsContentType(uploadContentTypes, contentType)) {
    throw new NotAllowedError('The content type is not one an upload may have.');
  }
  if (bytes > largestUploadBytes) {
    throw new VideoTooLargeError();
  }
  if (queue.waiting() >= waitingLimit) {
    throw new ConflictError(busy);
  }
  const place = hold(actor.account.id);
  if (place === undefined) {
    throw new ConflictError(busy);
  }
  try {
    const freeBytes = await store.freeBytes();
    if (!keepsFreeSpaceFloor({ freeBytes, bytes })) {
      log({
        event: 'upload refused for want of disk space',
        requestId,
        exerciseId: exercise.id,
        bytes,
        freeBytes,
      });
      throw new ConflictError(busy);
    }
  } catch (error) {
    place.release();
    throw error;
  }
  return { scope, place };
}

/**
 * Whether the upload would be admitted now, for the check route: the decisions of `admitUpload`,
 * answered with the actor's scope on the exercise, taking no place and reserving nothing.
 */
export async function checkUpload(
  upload: UploadToAdmit,
  parts: AdmissionParts,
): Promise<ExerciseChangeScope> {
  const { scope } = await decide(upload, parts, (accountId) =>
    parts.places.free(accountId) ? noPlace : undefined,
  );
  return scope;
}

/**
 * Admits the upload, before its body is read: the actor's scope on the exercise, and the place it
 * holds among the uploads being received, which the caller hands back however the request ends.
 * Refused as `decide` describes, holding no place.
 */
export async function admitUpload(
  upload: UploadToAdmit,
  parts: AdmissionParts,
): Promise<{ readonly scope: ExerciseChangeScope; readonly place: ReceivingPlace }> {
  return decide(upload, parts, (accountId) => parts.places.take(accountId));
}
