import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readlink, realpath, truncate, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { workerAppPool, workerDatabase } from '../../test-support/databases.ts';
import { testDependencies, testSettings } from '../../test-support/dependencies.ts';
import { makeExercise, twoOrganisations } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import {
  bothOf,
  cookieOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  linesBesideRequests,
  notPractitioners,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { startTestServer } from '../../test-support/started-server.ts';
import { videoDirectory } from '../../test-support/video-files.ts';
import { buildApp } from '../app.ts';
import { createIdentity } from '../db/identity.ts';
import { createVideoStore } from './video-store.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0)) {
    await stop();
  }
});

const moment = new Date('2026-12-17T09:00:00.000Z');
const minute = 60_000;

// A video's bytes as the tests plant them: no two neighbouring bytes alike, so a part read from the
// wrong place, or shifted by one, differs.
const videoBytes = Buffer.from(Array.from({ length: 300_000 }, (_, index) => index % 251));
const size = videoBytes.length;

/** Writes `bytes`, or a file of `sparseBytes` zeros that takes no room, as the organisation's video. */
async function plantFile(
  dir: string,
  organisationId: string,
  videoId: string,
  { bytes = videoBytes, sparseBytes }: { bytes?: Buffer; sparseBytes?: number } = {},
): Promise<string> {
  const folder = join(dir, organisationId);
  await mkdir(folder, { recursive: true });
  const file = join(folder, `${videoId}.mp4`);
  if (sparseBytes === undefined) {
    await writeFile(file, bytes);
  } else {
    await writeFile(file, '');
    await truncate(file, sparseBytes);
  }
  return realpath(file);
}

/** How many of this process's open file descriptors hold `file` open; the server runs in it. */
async function openHandlesOf(file: string): Promise<number> {
  let count = 0;
  for (const fd of await readdir('/proc/self/fd')) {
    try {
      if ((await readlink(join('/proc/self/fd', fd))) === file) {
        count += 1;
      }
    } catch {
      // A descriptor closed since the folder was read.
    }
  }
  return count;
}

/** Waits until `file` is held open by no descriptor, for at most `limitMs`; whether it got there. */
async function closedWithin(file: string, limitMs: number): Promise<boolean> {
  const deadline = performance.now() + limitMs;
  while (performance.now() < deadline) {
    if ((await openHandlesOf(file)) === 0) {
      return true;
    }
    await sleep(10);
  }
  return (await openHandlesOf(file)) === 0;
}

/**
 * Two organisations. In the first: Bo, a practitioner, with exercises whose uploaded video is
 * ready, being prepared since `moment`, being prepared since 16 minutes before it, and failed — each
 * with its file in the video directory — one ready whose file is missing, one without a video and
 * one with a link; Cas, a colleague who made none of them; the owner; a client. In the second: a
 * practitioner with a ready video of their own, its file in place.
 */
async function practice(clock: TestClock, dir: string) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const cas = await signInAs(first, 'practitioner', { clock, account: { name: 'Cas Collega' } });
  const owner = await signInAs(first, 'owner', { clock, account: { name: 'Olga Eigenaar' } });
  const client = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    account: { name: 'Els Elders' },
  });
  const uploaded = async (
    creator: typeof bo,
    videoState: 'being_prepared' | 'ready' | 'failed',
    videoUploadedAt: Date,
    { withFile = true }: { withFile?: boolean } = {},
  ) => {
    const videoId = randomUUID();
    const exercise = await makeExercise(creator.account, { videoId, videoState, videoUploadedAt });
    const file = withFile
      ? await plantFile(dir, creator.account.organisationId, videoId)
      : undefined;
    return { exercise, videoId, file };
  };
  return {
    first,
    second,
    bo,
    cas,
    owner,
    client,
    elsewhere,
    ready: await uploaded(bo, 'ready', moment),
    preparing: await uploaded(bo, 'being_prepared', moment),
    overdue: await uploaded(bo, 'being_prepared', new Date(moment.getTime() - 16 * minute)),
    failed: await uploaded(bo, 'failed', moment),
    missing: await uploaded(bo, 'ready', moment, { withFile: false }),
    plain: await makeExercise(bo.account, { name: 'Kniebuiging' }),
    linked: await makeExercise(bo.account, {
      name: 'Brug',
      videoSite: 'youtube',
      videoRef: 'dQw4w9WgXcQ',
    }),
    elsewhereReady: await uploaded(elsewhere, 'ready', moment),
  };
}

type World = Awaited<ReturnType<typeof practice>>;

/**
 * The server's app from `buildApp`, its library's routes on a real video store on a temporary
 * directory, served by `startServer` on a port of its own, with the world of `practice`; stopped
 * after the test.
 */
async function serve() {
  const clock = testClock(moment);
  const dir = await videoDirectory();
  const capture = captureLog();
  const deps = testDependencies({
    config: testSettings,
    db: workerDatabase(),
    identity: createIdentity(workerAppPool()),
    clock,
    log: capture.log,
  });
  const { app } = buildApp({
    ...deps,
    videoParts: { ...deps.videoParts, store: createVideoStore(dir) },
  });
  const { port, stop } = await startTestServer(app, capture.log);
  stops.push(stop);
  const w = await practice(clock, dir);
  /** A request for the video of the exercise `exerciseId`, with the headers given. */
  const get = (
    exerciseId: string,
    { cookie, range, method = 'GET' }: { cookie?: string; range?: string; method?: string } = {},
  ) =>
    fetch(`http://127.0.0.1:${port}${filePath(exerciseId)}`, {
      method,
      headers: {
        ...(cookie === undefined ? {} : { Cookie: cookie }),
        ...(range === undefined ? {} : { Range: range }),
      },
    });
  return { clock, dir, capture, port, w, get };
}

const filePath = (exerciseId: string): string => `/api/exercises/${exerciseId}/video-file`;

/** The headers every answer that carries a video's bytes has, for `length` of them. */
const fileHeaders = (length: number) => ({
  'content-type': 'video/mp4',
  'content-length': String(length),
  'accept-ranges': 'bytes',
  'x-content-type-options': 'nosniff',
  'content-disposition': 'inline',
  'cross-origin-resource-policy': 'same-origin',
  'cache-control': 'no-store',
});

/** That `response` carries the whole video, with every header of a file's answer. */
async function expectWholeVideo(response: Response): Promise<void> {
  expect(response.status).toBe(200);
  expect(Object.fromEntries(response.headers)).toMatchObject(fileHeaders(size));
  expect(response.headers.has('content-range')).toBe(false);
  expect(Buffer.from(await response.arrayBuffer()).equals(videoBytes)).toBe(true);
}

describe('GET /api/exercises/:exerciseId/video-file — who may play a video', () => {
  it('answers the ready video to the practitioner who uploaded it', async () => {
    const { w, get } = await serve();

    await expectWholeVideo(await get(w.ready.exercise.id, { cookie: w.bo.cookie }));
  });

  it.each([
    ['a colleague who did not make the exercise', 'cas'],
    ['the owner', 'owner'],
  ] as const)('answers it to %s, as to any practitioner of the organisation', async (_who, key) => {
    const { w, get } = await serve();

    await expectWholeVideo(await get(w.ready.exercise.id, { cookie: w[key].cookie }));
  });

  it.each(notPractitioners)(
    'refuses %s with %i %s, and changes nothing',
    async (who, status, code) => {
      const { w, get, clock } = await serve();
      const cookie = await cookieOf(who, w.first, clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await get(w.ready.exercise.id, cookie === undefined ? {} : { cookie }),
        status,
        code,
      );

      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it("answers not_found to a practitioner of another organisation asking for the first's video", async () => {
    const { w, get } = await serve();

    await expectRefused(
      await get(w.ready.exercise.id, { cookie: w.elsewhere.cookie }),
      404,
      'not_found',
    );
  });

  it("answers not_found to the first organisation's practitioner asking for the second's video, whose file is in place", async () => {
    const { w, get } = await serve();

    await expectRefused(
      await get(w.elsewhereReady.exercise.id, { cookie: w.bo.cookie }),
      404,
      'not_found',
    );
    // The second organisation's own practitioner is answered it.
    await expectWholeVideo(await get(w.elsewhereReady.exercise.id, { cookie: w.elsewhere.cookie }));
  });

  it.each([
    ['an id no exercise has', () => randomUUID()],
    ['a text that is no id', () => 'not-an-id'],
  ])('answers not_found for %s', async (_case, id) => {
    const { w, get } = await serve();

    await expectRefused(await get(id(), { cookie: w.bo.cookie }), 404, 'not_found');
  });
});

describe('GET /api/exercises/:exerciseId/video-file — only a ready video is played', () => {
  it.each([
    ['being prepared', 'preparing'],
    ['being prepared for more than 15 minutes, which has failed', 'overdue'],
    ['failed', 'failed'],
  ] as const)(
    'answers not_found for a video %s, though its file is in place',
    async (_state, key) => {
      const { w, get } = await serve();

      await expectRefused(await get(w[key].exercise.id, { cookie: w.bo.cookie }), 404, 'not_found');
    },
  );

  it.each([
    ['without a video', (w: World) => w.plain.id],
    ['with a link', (w: World) => w.linked.id],
    ['ready, whose file is missing', (w: World) => w.missing.exercise.id],
  ])('answers not_found for an exercise %s', async (_case, idOf) => {
    const { w, get, capture } = await serve();

    await expectRefused(await get(idOf(w), { cookie: w.bo.cookie }), 404, 'not_found');
    expect(linesBesideRequests({ capture })).toEqual([]);
  });
});

describe('GET /api/exercises/:exerciseId/video-file — a part of the video', () => {
  it('answers a range from the middle with 206, Content-Range and exactly those bytes', async () => {
    const { w, get } = await serve();

    const response = await get(w.ready.exercise.id, {
      cookie: w.bo.cookie,
      range: 'bytes=1000-2999',
    });

    expect(response.status).toBe(206);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      ...fileHeaders(2000),
      'content-range': `bytes 1000-2999/${size}`,
    });
    const part = Buffer.from(await response.arrayBuffer());
    expect(part.equals(videoBytes.subarray(1000, 3000))).toBe(true);
  });

  it.each([
    ['from a position to the end', 'bytes=299000-', 299_000, size - 1],
    ['the last bytes', 'bytes=-500', size - 500, size - 1],
    [
      'one whose end is past the file, cut at its last byte',
      'bytes=299990-400000',
      299_990,
      size - 1,
    ],
    ['the first byte', 'bytes=0-0', 0, 0],
  ])('answers %s with 206 and exactly those bytes', async (_case, range, start, end) => {
    const { w, get } = await serve();

    const response = await get(w.ready.exercise.id, { cookie: w.bo.cookie, range });

    expect(response.status).toBe(206);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      ...fileHeaders(end - start + 1),
      'content-range': `bytes ${start}-${end}/${size}`,
    });
    const part = Buffer.from(await response.arrayBuffer());
    expect(part.equals(videoBytes.subarray(start, end + 1))).toBe(true);
  });

  it.each([
    ['at the end', `bytes=${size}-`],
    ['far beyond it', `bytes=${size * 2}-${size * 3}`],
  ])(
    'answers a range that starts %s with 416 and the size, and closes the file',
    async (_case, range) => {
      const { w, get, capture } = await serve();

      const response = await get(w.ready.exercise.id, { cookie: w.bo.cookie, range });

      expect(response.status).toBe(416);
      expect(Object.fromEntries(response.headers)).toMatchObject({
        'content-range': `bytes */${size}`,
        'accept-ranges': 'bytes',
        'x-content-type-options': 'nosniff',
        'cross-origin-resource-policy': 'same-origin',
        'cache-control': 'no-store',
      });
      expect(await response.arrayBuffer()).toHaveProperty('byteLength', 0);
      // Answered from the rule, not from an error of the store: nothing unexpected was logged.
      expect(linesBesideRequests({ capture })).toEqual([]);
      expect(await closedWithin(w.ready.file ?? '', 2_000)).toBe(true);
    },
  );

  it.each([
    ['several ranges', 'bytes=0-9,20-29'],
    ['a reversed range', 'bytes=5-2'],
    ['a range with no number', 'bytes=-'],
    ['another unit', 'items=0-9'],
    ['a number too large to read', `bytes=0-${'9'.repeat(20)}`],
  ])('answers %s with the whole video and 200', async (_case, range) => {
    const { w, get } = await serve();

    await expectWholeVideo(await get(w.ready.exercise.id, { cookie: w.bo.cookie, range }));
  });
});

describe('GET /api/exercises/:exerciseId/video-file — the file is closed', () => {
  it('closes the file once the whole video was sent', async () => {
    const { w, get } = await serve();

    await expectWholeVideo(await get(w.ready.exercise.id, { cookie: w.bo.cookie }));

    expect(await closedWithin(w.ready.file ?? '', 2_000)).toBe(true);
  });

  it('closes the file when the client goes away part-way through the video', async () => {
    const { w, port, dir } = await serve();
    // Far more than the connection holds in its buffers, so the sending must wait for the client.
    const videoId = randomUUID();
    const large = await makeExercise(w.bo.account, {
      videoId,
      videoState: 'ready',
      videoUploadedAt: moment,
    });
    const file = await plantFile(dir, w.first.id, videoId, { sparseBytes: 256 * 1024 * 1024 });

    const request = httpRequest({
      host: '127.0.0.1',
      port,
      path: filePath(large.id),
      headers: { Cookie: w.bo.cookie },
    });
    const firstChunk = new Promise<number | undefined>((resolve, reject) => {
      request.once('response', (response) => {
        // The answer is cut off by the test itself.
        response.on('error', () => {});
        response.once('data', () => {
          // Reads no more: the server's sending waits with the file open.
          response.pause();
          resolve(response.statusCode);
        });
      });
      request.once('error', reject);
    });
    request.end();
    expect(await firstChunk).toBe(200);
    await sleep(50);
    expect(await openHandlesOf(file)).toBe(1);

    request.destroy();

    expect(await closedWithin(file, 5_000)).toBe(true);
  });

  it('answers HEAD with the headers of the whole video and no body, and closes the file', async () => {
    const { w, get } = await serve();

    const response = await get(w.ready.exercise.id, { cookie: w.bo.cookie, method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject(fileHeaders(size));
    expect(await response.arrayBuffer()).toHaveProperty('byteLength', 0);
    expect(await closedWithin(w.ready.file ?? '', 2_000)).toBe(true);
  });
});
