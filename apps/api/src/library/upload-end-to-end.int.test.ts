import { execFile } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { type ExerciseResponse, exerciseResponseSchema } from '@herstelcoach/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { ownerRow, workerAppPool, workerDatabase } from '../../test-support/databases.ts';
import { testDependencies, testSettings } from '../../test-support/dependencies.ts';
import { makeExercise, makeOrganisation } from '../../test-support/factories.ts';
import { freeSpaceWillBe, plentyOfSpace } from '../../test-support/free-space.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import { linesBesideRequests } from '../../test-support/route-tests.ts';
import {
  makeSampleVideos,
  type SampleName,
  type SampleVideos,
} from '../../test-support/sample-videos.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { startTestServer } from '../../test-support/started-server.ts';
import { videoDirectory } from '../../test-support/video-files.ts';
import { buildApp } from '../app.ts';
import { createIdentity } from '../db/identity.ts';
import { createConversionQueue } from './conversion-queue.ts';
import { createConverter } from './video-converter.ts';
import { createVideoStore } from './video-store.ts';

// An upload through the server's own app on a started server: the real check and upload routes,
// the real video store on a temporary directory, the real conversion queue and the converter on
// the real ffmpeg and ffprobe, whose paths FFMPEG_PATH and FFPROBE_PATH give. The one stand-in is
// the free space Node's statfs answers, so that the machine's own disk cannot refuse an upload;
// the store, ffmpeg, ffprobe and every write to the disk stay real. These tests are never skipped:
// without the programs the samples cannot be made, and every test fails naming ffmpeg.

// Node's statfs through a spy that calls Node's own, until the setup stands in for its free space.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, statfs: vi.fn(actual.statfs) };
});

const execFileAsync = promisify(execFile);

let samples: SampleVideos;

beforeAll(async () => {
  samples = await makeSampleVideos();
}, 60_000);

afterAll(() => {
  samples?.remove();
});

const stops: (() => Promise<void>)[] = [];

beforeEach(() => {
  // Room on the disk for every upload, whatever the machine's own disk holds.
  freeSpaceWillBe(plentyOfSpace);
});

afterEach(async () => {
  for (const stop of stops.splice(0)) {
    await stop();
  }
});

const moment = new Date('2026-12-17T09:00:00.000Z');

// A sample converts in well under a second; the wait allows for a machine under load, far short
// of the converter's own 10 minutes.
const convertedWithinMs = 60_000;
const testTimeoutMs = 120_000;

/**
 * The server's app from `buildApp`, with the parts `createDependencies` makes for it — the store on
 * a temporary video directory, the converter on the real programs with the server's limits, the
 * conversion queue — served by `startServer` on a port of its own; and Bo, a practitioner, with an
 * exercise without a video. The server and the queue are stopped after the test.
 */
async function serve() {
  const clock = testClock(moment);
  const dir = await videoDirectory();
  const capture = captureLog();
  const queue = createConversionQueue({ log: capture.log });
  const { app } = buildApp(
    testDependencies({
      config: testSettings,
      db: workerDatabase(),
      identity: createIdentity(workerAppPool()),
      clock,
      log: capture.log,
      videoParts: {
        store: createVideoStore(dir),
        converter: createConverter({
          ffmpegPath: samples.ffmpegPath,
          ffprobePath: samples.ffprobePath,
        }),
        queue,
      },
    }),
  );
  const { port, stop } = await startTestServer(app, capture.log);
  stops.push(async () => {
    await stop();
    await queue.stop();
  });
  const organisation = await makeOrganisation();
  const bo = await signInAs(organisation, 'practitioner', {
    clock,
    account: { name: 'Bo Proef' },
  });
  const exercise = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const at = (path: string) => `http://127.0.0.1:${port}/api/exercises/${exercise.id}${path}`;
  return { dir, capture, organisation, bo, exercise, at };
}

type Served = Awaited<ReturnType<typeof serve>>;

/**
 * Sends the sample as the web app does: the check route asked about its size and type, then the
 * file itself. Answers both responses.
 */
async function uploadSample(s: Served, name: SampleName, contentType: string) {
  const file = await readFile(samples.paths[name]);
  const headers = { Origin: testSettings.publicBaseUrl, Cookie: s.bo.cookie };
  const checked = await fetch(s.at('/video-upload/check'), {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bytes: file.length, contentType }),
  });
  const uploaded = await fetch(s.at('/video-upload'), {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': contentType },
    body: file,
  });
  return { checked, uploaded };
}

/** The exercise's video as Bo opens the exercise. */
async function videoOf(s: Served): Promise<ExerciseResponse['video']> {
  const response = await fetch(s.at(''), { headers: { Cookie: s.bo.cookie } });
  expect(response.status).toBe(200);
  return exerciseResponseSchema.parse(await response.json()).video;
}

/**
 * Reads `read` until `done` answers true for what it read, and answers that; fails naming `what`
 * and the last thing read after `limitMs`, timed with `performance.now()`.
 */
async function untilRead<T>(
  what: string,
  read: () => Promise<T>,
  done: (value: T) => boolean,
  limitMs = convertedWithinMs,
): Promise<T> {
  const startedAt = performance.now();
  for (;;) {
    const value = await read();
    if (done(value)) {
      return value;
    }
    if (performance.now() - startedAt > limitMs) {
      throw new Error(`${what} within ${limitMs} ms; last read: ${JSON.stringify(value)}.`);
    }
    await sleep(50);
  }
}

/** Every file under the video directory, by its path inside it. */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

/** The names in the video directory's `incoming/`; none when it was never made. */
async function incomingOf(dir: string): Promise<string[]> {
  try {
    return await readdir(join(dir, 'incoming'));
  } catch {
    return [];
  }
}

type Stream = Record<string, unknown>;

/** The streams of the file at `path` as the real ffprobe reads them, with their colour tags. */
async function streamsOf(path: string): Promise<Stream[]> {
  const { stdout } = await execFileAsync(
    samples.ffprobePath,
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name,width,height,pix_fmt,avg_frame_rate,' +
        'color_transfer,color_primaries,color_space:stream_side_data=rotation',
      '-of',
      'json',
      path,
    ],
    { env: {} },
  );
  return (JSON.parse(stdout) as { streams: Stream[] }).streams;
}

/** A rate written as ffprobe writes it, as a number. */
function rateOf(fraction: unknown): number {
  const [numerator, denominator] = String(fraction).split('/').map(Number);
  return (numerator ?? Number.NaN) / (denominator ?? Number.NaN);
}

describe('an uploaded video, end to end', { timeout: testTimeoutMs }, () => {
  it.each<[SampleName, string, { width: number; height: number }]>([
    // Stored at 1280×800 with a rotation of 90 degrees: upright, its shorter side made 720.
    ['rotatedHevcMov', 'video/quicktime', { width: 720, height: 1152 }],
    // 10-bit HEVC tagged as an HLG recording, 640×360: not enlarged.
    ['hdrHevcMov', 'video/quicktime', { width: 640, height: 360 }],
  ])(
    'takes %s through the check and the upload, converts it to an upright 8-bit bt709 H.264 with AAC, and serves a part of it',
    async (name, contentType, picture) => {
      const s = await serve();

      const { checked, uploaded } = await uploadSample(s, name, contentType);

      expect(checked.status).toBe(204);
      expect(uploaded.status).toBe(202);
      const video = await untilRead(
        'The video was not converted',
        () => videoOf(s),
        (shown) => shown?.kind !== 'upload' || shown.state !== 'being_prepared',
      );
      expect(video).toEqual({ kind: 'upload', state: 'ready' });

      const videoId = String((await ownerRow('exercises', s.exercise.id))?.video_id);
      const stored = `${s.organisation.id}/${videoId}.mp4`;
      expect(
        await untilRead(
          'The upload folder was not removed',
          () => incomingOf(s.dir),
          (names) => names.length === 0,
        ),
      ).toEqual([]);
      expect(await filesUnder(s.dir)).toEqual([stored]);
      // Kept from every other user: the converted file, its organisation's folder and incoming/.
      const modeOf = async (path: string) => (await stat(join(s.dir, path))).mode & 0o777;
      expect(await modeOf(stored)).toBe(0o600);
      expect(await modeOf(String(s.organisation.id))).toBe(0o700);
      expect(await modeOf('incoming')).toBe(0o700);
      // Nothing went wrong in the whole job, its folder's removal included: no line beside the
      // requests' own.
      expect(linesBesideRequests(s)).toEqual([]);

      const streams = await streamsOf(join(s.dir, stored));
      expect(streams.map((stream) => stream.codec_type)).toEqual(['video', 'audio']);
      const [picked, sound] = streams;
      expect(picked).toMatchObject({
        codec_name: 'h264',
        pix_fmt: 'yuv420p',
        color_transfer: 'bt709',
        color_primaries: 'bt709',
        color_space: 'bt709',
        ...picture,
      });
      // Upright: the rotation was applied to the picture, and none is left for a player to apply.
      expect(picked?.side_data_list).toBeUndefined();
      // Within the picture limit: its shorter side at most 720, at most 30 frames a second.
      expect(Math.min(Number(picked?.width), Number(picked?.height))).toBeLessThanOrEqual(720);
      expect(rateOf(picked?.avg_frame_rate)).toBeLessThanOrEqual(30);
      expect(sound).toMatchObject({ codec_name: 'aac' });

      const bytes = await readFile(join(s.dir, stored));
      const first = Math.floor(bytes.length / 3);
      const last = Math.floor((2 * bytes.length) / 3);
      const part = await fetch(s.at('/video-file'), {
        headers: { Cookie: s.bo.cookie, Range: `bytes=${first}-${last}` },
      });
      expect(part.status).toBe(206);
      expect(part.headers.get('content-range')).toBe(`bytes ${first}-${last}/${bytes.length}`);
      expect(part.headers.get('content-length')).toBe(String(last - first + 1));
      expect(
        Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(first, last + 1)),
        'the part answered is exactly those bytes of the stored file',
      ).toBe(true);
    },
  );

  it.each<[SampleName, number, string]>([
    // 70 seconds: past the 60 a video may last.
    ['longMp4', 422, 'video_too_long'],
    // A JPEG photo named `.mp4`.
    ['renamedJpeg', 415, 'not_a_video'],
  ])(
    'refuses %s, which the check admits, with %i %s, and leaves no file and no video',
    async (name, status, code) => {
      const s = await serve();

      const { checked, uploaded } = await uploadSample(s, name, 'video/mp4');

      expect(checked.status).toBe(204);
      expect(uploaded.status).toBe(status);
      expect(await errorCodeOf(uploaded)).toBe(code);
      expect(linesBesideRequests(s)).toEqual([
        {
          event: 'upload refused',
          reason: code,
          requestId: uploaded.headers.get('X-Request-Id'),
          exerciseId: s.exercise.id,
          accountId: s.bo.account.id,
        },
      ]);
      expect(await filesUnder(s.dir)).toEqual([]);
      expect(await videoOf(s)).toBeNull();
    },
  );
});
