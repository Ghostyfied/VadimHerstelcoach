import { Readable } from 'node:stream';
import { authorise } from '../access/authorise.ts';
import { NotFoundError } from '../errors.ts';
import { defineRoutes } from '../http/routes.ts';
import type { ExerciseRow } from './exercises.data.ts';
import type { VideoParts } from './exercises.routes.ts';
import { open } from './exercises.service.ts';
import { type RangeAnswer, rangeOf } from './range.rules.ts';
import { stateOf } from './videos.rules.ts';

/** The exercise's uploaded video when it is ready at `now`; null for any other or none. */
function readyVideoOf(
  { videoId, videoState, videoUploadedAt }: ExerciseRow,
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

/**
 * `GET /exercises/:exerciseId/video-file`: the file of the exercise's uploaded video, for any
 * practitioner of its organisation, when the video is ready; `not_found` for an exercise of another
 * organisation, without an uploaded video, or whose video is being prepared, has failed or has no
 * file. One range of bytes in `Range` is answered with that part, 206, a last position past the
 * file cut at its end; a range that starts beyond the file with 416 and the file's size; any other
 * header with the whole file, 200 (`rangeOf`). A `HEAD` request is answered with the headers alone.
 * The file stays open while its stream is sent, and is closed when the stream ends or the client
 * goes away, which cancels the stream; an answer that sends none of it closes it at once.
 */
export function videoFileRoutes({ store }: VideoParts) {
  return defineRoutes().full(
    'GET',
    '/exercises/:exerciseId/video-file',
    async (c, { db, clock }, actor) => {
      const scope = authorise.practitioner(actor);
      const exercise = await db.inOrganisation(actor, (ctx) =>
        open(ctx, scope, c.req.param('exerciseId') ?? ''),
      );
      const videoId = readyVideoOf(exercise, clock.now());
      const header = c.req.header('Range');
      // What the range rule answered for the size the store read from the open file.
      const asked: { range: RangeAnswer } = { range: { kind: 'whole' } };
      const opened =
        videoId === null
          ? undefined
          : await store.open(actor.organisation, videoId, (fileSize) => {
              const range = rangeOf(header, fileSize);
              asked.range = range;
              return range.kind === 'part' ? range : undefined;
            });
      if (opened === undefined) {
        throw new NotFoundError('No video of this exercise is ready to play.');
      }
      const { size, stream } = opened;
      const { range } = asked;
      if (range.kind === 'unsatisfiable') {
        stream.destroy();
        return c.body(null, 416, { ...everyFileAnswer, 'Content-Range': `bytes */${size}` });
      }
      const status = range.kind === 'part' ? 206 : 200;
      const headers =
        range.kind === 'part'
          ? {
              ...fileHeaders(range.end - range.start + 1),
              'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
            }
          : fileHeaders(size);
      // Hono answers HEAD with the GET handler's answer and drops its body unread, which would
      // leave the file open.
      if (c.req.method === 'HEAD') {
        stream.destroy();
        return c.body(null, status, headers);
      }
      return c.body(Readable.toWeb(stream), status, headers);
    },
  );
}
