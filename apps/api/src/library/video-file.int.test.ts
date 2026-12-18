import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { workerAppPool, workerDatabase } from '../../test-support/databases.ts';
import { testDependencies, testSettings } from '../../test-support/dependencies.ts';
import {
  makeExercise,
  makeMembership,
  makeSchemaVersion,
  makeSession,
  schemaDocumentWith,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import {
  bothOf,
  cookieOf,
  cookieOfNotClient,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  linesBesideRequests,
  notClients,
  notPractitioners,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { startTestServer } from '../../test-support/started-server.ts';
import { openFiles, plantVideo, until, videoDirectory } from '../../test-support/video-files.ts';
import { lifetimeOf } from '../access/session.rules.ts';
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

// A video's bytes as the tests plant them: each byte depends on its position, and the pattern does
// not repeat with a short period, so a part read from the wrong place, or shifted, differs.
const videoBytes = Buffer.from(
  Array.from({ length: 300_000 }, (_, index) => (index * 7 + (index >> 8)) & 0xff),
);
const size = videoBytes.length;

/** Plants `content` as the organisation's video `videoId`, and answers the file's real path. */
async function plantedFile(
  dir: string,
  organisationId: string,
  videoId: string,
  content: Parameters<typeof plantVideo>[3] = videoBytes,
): Promise<string> {
  const name = await plantVideo(dir, organisationId, videoId, content);
  return realpath(join(dir, organisationId, name));
}

/** Whether no descriptor of this process, the server's among them, holds `file` open. */
const closed = (file: string) => (): boolean => openFiles(file).length === 0;

/**
 * Two organisations. In the first: Bo, a practitioner, with exercises whose uploaded video is
 * ready, being prepared since `moment`, being prepared since 16 minutes before it, and failed, and
 * an archived one whose video is ready — each with its file in the video directory — one ready
 * whose file is missing, one without a video and one with a link; Cas, a colleague who made none of them; the owner; a client. In the second: a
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
    { archivedAt = null }: { archivedAt?: Date | null } = {},
  ) => {
    const videoId = randomUUID();
    const exercise = await makeExercise(creator.account, {
      videoId,
      videoState,
      videoUploadedAt,
      archivedAt,
    });
    const file = await plantedFile(dir, creator.account.organisationId, videoId);
    return { exercise, videoId, file };
  };
  const missingVideoId = randomUUID();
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
    archived: await uploaded(bo, 'ready', moment, { archivedAt: moment }),
    missing: {
      exercise: await makeExercise(bo.account, {
        videoId: missingVideoId,
        videoState: 'ready',
        videoUploadedAt: moment,
      }),
      videoId: missingVideoId,
    },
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
  /** A request to `path`, with the headers given. */
  const request = (
    path: string,
    { cookie, range, method = 'GET' }: RequestOptions = {},
  ): Promise<Response> =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(cookie === undefined ? {} : { Cookie: cookie }),
        ...(range === undefined ? {} : { Range: range }),
      },
    });
  /** A request for the video of the exercise `exerciseId` on the practitioner's route. */
  const get = (exerciseId: string, options?: RequestOptions) =>
    request(filePath(exerciseId), options);
  /** A request for the video of the exercise `exerciseId` on the client's route. */
  const play = (exerciseId: string, options?: RequestOptions) =>
    request(clientFilePath(exerciseId), options);
  return { clock, dir, capture, port, w, get, play };
}

type RequestOptions = { cookie?: string; range?: string; method?: string };

const filePath = (exerciseId: string): string => `/api/exercises/${exerciseId}/video-file`;
const clientFilePath = (exerciseId: string): string => `/api/me/exercises/${exerciseId}/video-file`;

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

  it('answers the ready video of an archived exercise, which keeps its video', async () => {
    const { w, get } = await serve();

    await expectWholeVideo(await get(w.archived.exercise.id, { cookie: w.bo.cookie }));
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
  ])('answers not_found for an exercise %s, and logs nothing', async (_case, idOf) => {
    const { w, get, capture } = await serve();

    await expectRefused(await get(idOf(w), { cookie: w.bo.cookie }), 404, 'not_found');
    expect(linesBesideRequests({ capture })).toEqual([]);
  });

  it('answers not_found for a ready video whose file is missing, and logs it with its ids', async () => {
    const { w, get, capture } = await serve();

    await expectRefused(
      await get(w.missing.exercise.id, { cookie: w.bo.cookie }),
      404,
      'not_found',
    );
    expect(linesBesideRequests({ capture })).toEqual([
      {
        event: 'video file missing',
        requestId: expect.any(String),
        exerciseId: w.missing.exercise.id,
        videoId: w.missing.videoId,
      },
    ]);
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
    ['a range that starts at the end', `bytes=${size}-`],
    ['a range that starts far beyond it', `bytes=${size * 2}-${size * 3}`],
    ['a suffix of 0 bytes', 'bytes=-0'],
  ])('answers %s with 416 and the size, and closes the file', async (_case, range) => {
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
    await until(closed(w.ready.file));
  });

  it('answers an empty file whole, with 200 and a length of 0, and a range of it with 416', async () => {
    const { w, get, dir } = await serve();
    const videoId = randomUUID();
    const empty = await makeExercise(w.bo.account, {
      videoId,
      videoState: 'ready',
      videoUploadedAt: moment,
    });
    const file = await plantedFile(dir, w.first.id, videoId, new Uint8Array(0));

    const whole = await get(empty.id, { cookie: w.bo.cookie });
    expect(whole.status).toBe(200);
    expect(Object.fromEntries(whole.headers)).toMatchObject(fileHeaders(0));
    expect(await whole.arrayBuffer()).toHaveProperty('byteLength', 0);

    const part = await get(empty.id, { cookie: w.bo.cookie, range: 'bytes=0-' });
    expect(part.status).toBe(416);
    expect(part.headers.get('content-range')).toBe('bytes */0');
    await until(closed(file));
  });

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

    await until(closed(w.ready.file));
  });

  it.each([
    ['the whole video', undefined, 200],
    ['a part of it', 'bytes=1000-', 206],
  ])(
    'closes the file when the client goes away part-way through %s',
    async (_what, range, status) => {
      const { w, port, dir } = await serve();
      // Far more than the connection holds in its buffers, so the sending must wait for the
      // client; the file is sparse, and takes no room on the disk.
      const videoId = randomUUID();
      const large = await makeExercise(w.bo.account, {
        videoId,
        videoState: 'ready',
        videoUploadedAt: moment,
      });
      const file = await plantedFile(dir, w.first.id, videoId, { sparseBytes: 256 * 1024 * 1024 });

      const request = httpRequest({
        host: '127.0.0.1',
        port,
        path: filePath(large.id),
        headers: { Cookie: w.bo.cookie, ...(range === undefined ? {} : { Range: range }) },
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
      expect(await firstChunk).toBe(status);
      expect(openFiles(file)).toHaveLength(1);

      request.destroy();

      await until(closed(file), 5_000);
    },
    20_000,
  );

  it('answers HEAD with the headers of the whole video and no body, and closes the file', async () => {
    const { w, get } = await serve();

    const response = await get(w.ready.exercise.id, { cookie: w.bo.cookie, method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject(fileHeaders(size));
    expect(await response.arrayBuffer()).toHaveProperty('byteLength', 0);
    await until(closed(w.ready.file));
  });

  it("answers HEAD with a range with the part's headers and no body, and closes the file", async () => {
    const { w, get } = await serve();

    // A part far larger than what a stream reads ahead, so a part left unread would hold the file.
    const response = await get(w.ready.exercise.id, {
      cookie: w.bo.cookie,
      method: 'HEAD',
      range: 'bytes=1000-',
    });

    expect(response.status).toBe(206);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      ...fileHeaders(size - 1000),
      'content-range': `bytes 1000-${size - 1}/${size}`,
    });
    expect(await response.arrayBuffer()).toHaveProperty('byteLength', 0);
    await until(closed(w.ready.file));
  });

  it('answers HEAD with a range beyond the file with 416, and closes the file', async () => {
    const { w, get } = await serve();

    const response = await get(w.ready.exercise.id, {
      cookie: w.bo.cookie,
      method: 'HEAD',
      range: `bytes=${size}-`,
    });

    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe(`bytes */${size}`);
    await until(closed(w.ready.file));
  });
});

describe('GET /api/me/exercises/:exerciseId/video-file — who may play a video', () => {
  it('answers the ready video of an exercise in the client’s schema to the client', async () => {
    const { w, play } = await serve();
    await makeSchemaVersion(w.client.account, w.bo.account, {
      document: schemaDocumentWith(w.ready.exercise),
    });

    await expectWholeVideo(await play(w.ready.exercise.id, { cookie: w.client.cookie }));
  });

  it('answers it to a client in whose schema it is not, as to any client of the organisation', async () => {
    const { w, play, clock } = await serve();
    const other = await signInAs(w.first, 'client', { clock });
    await makeSchemaVersion(other.account, w.bo.account, {
      document: schemaDocumentWith(w.ready.exercise),
    });

    await expectWholeVideo(await play(w.ready.exercise.id, { cookie: w.client.cookie }));
  });

  it('answers the ready video of an archived exercise', async () => {
    const { w, play } = await serve();

    await expectWholeVideo(await play(w.archived.exercise.id, { cookie: w.client.cookie }));
  });

  /**
   * The cookie of a caller of `notClients` about the world's client. An organisation has one
   * owner, so the owner is the world's own: put on the client's team, with a new full session
   * whose last code was entered at the clock's time.
   */
  async function notClientCookie(
    who: (typeof notClients)[number][0],
    w: World,
    clock: TestClock,
  ): Promise<string | undefined> {
    if (who !== "the owner, on the client's team, their last code fresh") {
      return cookieOfNotClient(who, w.client.account, clock);
    }
    await makeMembership(w.client.account, w.owner.account);
    const session = await makeSession(w.owner.account, {
      expiresAt: new Date(clock.now().getTime() + lifetimeOf('full', 'practitioner')),
      secondStepAt: clock.now(),
    });
    return `__Host-session=${session.token}`;
  }

  it.each(notClients)('refuses %s with %i %s, and changes nothing', async (who, status, code) => {
    const { w, play, clock } = await serve();
    const cookie = await notClientCookie(who, w, clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await play(w.ready.exercise.id, cookie === undefined ? {} : { cookie }),
      status,
      code,
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('refuses the practitioner who uploaded the video and the owner with not_allowed', async () => {
    const { w, play } = await serve();

    for (const who of [w.bo, w.owner]) {
      await expectRefused(
        await play(w.ready.exercise.id, { cookie: who.cookie }),
        403,
        'not_allowed',
      );
    }
  });

  it('answers not_found, with one and the same body, for every video it does not play, logs only the missing file and changes nothing', async () => {
    const { w, play, capture } = await serve();
    const before = await bothOf(w.first, w.second);
    const ids = [
      w.plain.id,
      w.linked.id,
      w.preparing.exercise.id,
      w.overdue.exercise.id,
      w.failed.exercise.id,
      w.elsewhereReady.exercise.id,
      randomUUID(),
      'not-an-id',
      w.missing.exercise.id,
    ];

    const bodies = [];
    for (const id of ids) {
      const response = await play(id, { cookie: w.client.cookie });
      expect(response.status).toBe(404);
      bodies.push(await response.text());
    }

    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0] ?? '')).toEqual({
      error: { code: 'not_found', message: 'No video of this exercise is ready to play.' },
    });
    expect(linesBesideRequests({ capture })).toEqual([
      {
        event: 'video file missing',
        requestId: expect.any(String),
        exerciseId: w.missing.exercise.id,
        videoId: w.missing.videoId,
      },
    ]);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("answers a client of the second organisation not_found for the first's ready video, with the same body as for an unknown id, and serves them their own organisation's", async () => {
    const { w, play, clock } = await serve();
    const elsewhereClient = await signInAs(w.second, 'client', { clock });
    const before = await bothOf(w.first, w.second);

    const refused = await play(w.ready.exercise.id, { cookie: elsewhereClient.cookie });
    const unknown = await play(randomUUID(), { cookie: elsewhereClient.cookie });

    expect(refused.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(await refused.text()).toBe(await unknown.text());
    expect(await bothOf(w.first, w.second)).toEqual(before);
    await expectWholeVideo(
      await play(w.elsewhereReady.exercise.id, { cookie: elsewhereClient.cookie }),
    );
  });

  it('still refuses the client on the practitioner’s route with not_allowed', async () => {
    const { w, get } = await serve();

    await expectRefused(
      await get(w.ready.exercise.id, { cookie: w.client.cookie }),
      403,
      'not_allowed',
    );
  });
});

describe('GET /api/me/exercises/:exerciseId/video-file — answered as the practitioner’s route is', () => {
  it('answers one range with 206, Content-Range and exactly those bytes', async () => {
    const { w, play } = await serve();

    const response = await play(w.ready.exercise.id, {
      cookie: w.client.cookie,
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

  it('answers a range outside the file with 416 and the size, and closes the file', async () => {
    const { w, play } = await serve();

    const response = await play(w.ready.exercise.id, {
      cookie: w.client.cookie,
      range: `bytes=${size}-`,
    });

    expect(response.status).toBe(416);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-range': `bytes */${size}`,
      'accept-ranges': 'bytes',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
      'cache-control': 'no-store',
    });
    expect(await response.arrayBuffer()).toHaveProperty('byteLength', 0);
    await until(closed(w.ready.file));
  });

  it.each([
    ['several ranges', 'bytes=0-9,20-29'],
    ['a bad header', 'bytes=5-2'],
  ])('answers %s with the whole video and 200', async (_case, range) => {
    const { w, play } = await serve();

    await expectWholeVideo(await play(w.ready.exercise.id, { cookie: w.client.cookie, range }));
  });

  it('answers HEAD with the headers of the whole video and no body, and closes the file', async () => {
    const { w, play } = await serve();

    const response = await play(w.ready.exercise.id, { cookie: w.client.cookie, method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject(fileHeaders(size));
    expect(await response.arrayBuffer()).toHaveProperty('byteLength', 0);
    await until(closed(w.ready.file));
  });

  it('closes the file once the whole video was sent', async () => {
    const { w, play } = await serve();

    await expectWholeVideo(await play(w.ready.exercise.id, { cookie: w.client.cookie }));

    await until(closed(w.ready.file));
  });
});
