import { Readable } from 'node:stream';
import type { Context } from 'hono';
import { authorise } from '../access/authorise.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationRef } from '../db/organisation-ref.ts';
import { NotFoundError } from '../errors.ts';
import { type AppEnv, defineRoutes } from '../http/routes.ts';
import type { Log } from '../log.ts';
import { type ExerciseUpload, exerciseVideoForClient } from './exercises.data.ts';
import type { VideoParts } from './exercises.routes.ts';
import { open } from './exercises.service.ts';
import { type RangeAnswer, rangeOf } from './range.rules.ts';
import { stateOf } from './videos.rules.ts';

/** The exercise's uploaded video when it is ready at `now`; null for any other or none. */
function readyVideoOf(
  { videoId, videoState, videoUploadedAt }: ExerciseUpload,
  now: Date,
): string | null {
  if (videoId === null || videoState === null || videoUploadedAt === null) {
    return null;
  }
  return stateOf({ videoState, videoUploadedAt }, now) === 'ready' ? videoId : null;
}

// The headers of every answer about a video's file, a refused range among them. `createApp` marks
// every answer `Cache-Control: no-store` as well.
const everyFileAnswer = {
  'Accept-Ranges': 'bytes',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-store',
};

/** The headers of an answer that carries `length` bytes of a video. */
function fileHeaders(length: number): Record<string, string> {
  return {
    ...everyFileAnswer,
    'Content-Type': 'video/mp4',
    'Content-Length': String(length),
    'Content-Disposition': 'inline',
  };
}

const notReady = 'No video of this exercise is ready to play.';

/** What `answerVideoFile` needs beside the request and the exercise's uploaded video. */
type FileAnswerParts = {
  readonly store: VideoParts['store'];
  readonly clock: Clock;
  readonly log: Log;
  /** The organisation whose video it is. */
  readonly organisation: OrganisationRef;
  /** The exercise's id, which a missing file is logged with. */
  readonly exerciseId: string;
  /** The message of the `not_found` answer for a video that is not ready or whose file is gone. */
  readonly notFound: string;
};

/**
 * The file of the uploaded video `upload` when it is ready at the clock's time; `not_found` with
 * the message `notFound` when it is not, or has no file, the last logged as `video file missing`
 * with the exercise's and the video's ids. One range of bytes in `Range` is answered with that
 * part, 206, a last position past the file cut at its end; a range that starts beyond the file with
 * 416 and the file's size; any other header with the whole file, 200 (`rangeOf`). A `HEAD` request
 * is answered with the headers alone. The file stays open while its stream is sent, and is closed
 * when the stream ends or the client goes away, which cancels the stream; an answer that sends
 * none of it closes it at once.
 */
export async function answerVideoFile(
  c: Context<AppEnv>,
  upload: ExerciseUpload,
  { store, clock, log, organisation, exerciseId, notFound }: FileAnswerParts,
): Promise<Response> {
  const videoId = readyVideoOf(upload, clock.now());
  if (videoId === null) {
    throw new NotFoundError(notFound);
  }
  const header = c.req.header('Range');
  // What the range rule answered for the size the store read from the open file; held in an
  // object so that the callback's assignment is read after the call, which TypeScript would
  // otherwise narrow away to the first value.
  const asked: { range: RangeAnswer } = { range: { kind: 'whole' } };
  const opened = await store.open(organisation, videoId, (fileSize) => {
    const range = rangeOf(header, fileSize);
    asked.range = range;
    return range.kind === 'part' ? range : undefined;
  });
  if (opened === undefined) {
    // A ready video's file is gone, as after a restore older than the video.
    log({ event: 'video file missing', requestId: c.get('requestId'), exerciseId, videoId });
    throw new NotFoundError(notFound);
  }
  const { size, stream } = opened;
  const { range } = asked;
  if (range.kind === 'unsatisfiable') {
    stream.destroy();
    return c.body(null, 416, { ...everyFileAnswer, 'Content-Range': `bytes */${size}` });
  }
  let status: 200 | 206;
  let headers: Record<string, string>;
  if (range.kind === 'part') {
    status = 206;
    headers = {
      ...fileHeaders(range.end - range.start + 1),
      'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
    };
  } else {
    status = 200;
    headers = fileHeaders(size);
  }
  // Hono answers HEAD with the GET handler's answer and drops its body unread, which would
  // leave the file open.
  if (c.req.method === 'HEAD') {
    stream.destroy();
    return c.body(null, status, headers);
  }
  return c.body(Readable.toWeb(stream), status, headers);
}

/**
 * `GET /exercises/:exerciseId/video-file`: the file of the exercise's uploaded video, for any
 * practitioner of its organisation, when the video is ready; `not_found` for an exercise of another
 * organisation, without an uploaded video, or whose video is being prepared, has failed or has no
 * file (`answerVideoFile`).
 * `GET /me/exercises/:exerciseId/video-file`: the same file, answered the same way, for any client
 * of the organisation, of any of its exercises, an archived one included; a practitioner, the
 * owner included, is answered `not_allowed`. Every refusal after the access check — an id of no
 * exercise of the organisation, an exercise without an uploaded video, one whose video is not
 * ready or has no file — is one `not_found` with one message, so the answer does not tell them
 * apart.
 */
export function videoFileRoutes({ store }: VideoParts) {
  return defineRoutes()
    .full('GET', '/exercises/:exerciseId/video-file', async (c, { db, clock, log }, actor) => {
      const scope = authorise.practitioner(actor);
      const exercise = await db.inOrganisation(actor, (ctx) =>
        open(ctx, scope, c.req.param('exerciseId') ?? ''),
      );
      return answerVideoFile(c, exercise, {
        store,
        clock,
        log,
        organisation: actor.organisation,
        exerciseId: exercise.id,
        notFound: notReady,
      });
    })
    .full('GET', '/me/exercises/:exerciseId/video-file', async (c, { db, clock, log }, actor) => {
      const scope = authorise.clientSelf(actor);
      const exerciseId = c.req.param('exerciseId') ?? '';
      const upload = await db.inOrganisation(actor, (ctx) =>
        exerciseVideoForClient(ctx, scope, exerciseId),
      );
      if (upload === null) {
        throw new NotFoundError(notReady);
      }
      return answerVideoFile(c, upload, {
        store,
        clock,
        log,
        organisation: actor.organisation,
        exerciseId,
        notFound: notReady,
      });
    });
}
