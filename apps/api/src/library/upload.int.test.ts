import { randomUUID } from 'node:crypto';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { connect } from 'node:net';
import { dirname, join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { exerciseResponseSchema } from '@herstelcoach/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  ownerRow,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { testDependencies, testSettings } from '../../test-support/dependencies.ts';
import { makeExercise, makeSession, twoOrganisations } from '../../test-support/factories.ts';
import { freeSpaceFloor, freeSpaceWillBe, plentyOfSpace } from '../../test-support/free-space.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { errorCodeOf } from '../../test-support/responses.ts';
import {
  bothOf,
  cookieOf,
  linesBesideRequests,
  notPractitioners,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import {
  convertedContent,
  recordedProbes,
  type StandInTable,
  standInConverter,
} from '../../test-support/stand-in-converter.ts';
import { plantVideo, videoDirectory } from '../../test-support/video-files.ts';
import { buildApp } from '../app.ts';
import { createIdentity } from '../db/identity.ts';
import type { Log, LogEntry } from '../log.ts';
import { startServer } from '../server.ts';
import { createConversionQueue, waitingLimit } from './conversion-queue.ts';
import { largestUploadBytes } from './upload-admission.ts';
import type { ConversionOutcome, ProbeOutcome, RunFailure } from './video-converter.ts';
import { createVideoStore } from './video-store.ts';

// Node's randomUUID, statfs and rm, each through a spy that calls Node's own unless a test stands
// in for one answer: a video id a row of another organisation already holds, the free space a test
// cannot give the real disk (`test-support/free-space.ts`), and a removal that fails.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, statfs: vi.fn(actual.statfs), rm: vi.fn(actual.rm) };
});

const actualFs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');

const signals = ['SIGTERM', 'SIGINT'] as const;
const stops: (() => Promise<void>)[] = [];

beforeEach(() => {
  // Room on the disk for every upload, whatever the machine's own disk holds.
  freeSpaceWillBe(plentyOfSpace);
});

afterEach(async () => {
  for (const stop of stops.splice(0)) {
    await stop();
  }
  // Drops a stand-in a test set; each spy calls Node's own again. `free-space.ts` resets statfs.
  vi.mocked(randomUUID).mockReset();
  vi.mocked(rm).mockReset();
});

const moment = new Date('2026-12-17T09:00:00.000Z');
const minute = 60_000;
const quarterOfAnHour = 15 * minute;

// The bytes of a video as the tests send it: the store keeps them as they arrive.
const video = Buffer.alloc(2048, 7);

const plainProbe: ProbeOutcome = { kind: 'probed', probe: recordedProbes.h264Mp4 };
const hdrProbe: ProbeOutcome = { kind: 'probed', probe: recordedProbes.hdrHevcMov };
const converted: ConversionOutcome = { kind: 'converted' };

/** The plain sample's probe with its format's length, or its video's picture, changed. */
function probeWith(change: { readonly duration?: string; readonly width?: number }): ProbeOutcome {
  const { entries, packets } = recordedProbes.h264Mp4;
  const [first, ...rest] = entries.streams;
  return {
    kind: 'probed',
    probe: {
      entries: {
        ...entries,
        format: { ...entries.format, duration: change.duration ?? entries.format.duration },
        streams: [{ ...first, width: change.width ?? first.width }, ...rest],
      },
      packets,
    },
  };
}

/**
 * Two organisations. In the first: Bo, a practitioner, with a plain exercise and an archived one;
 * Cas and Dee, colleagues who made nothing; the owner; a client. In the second: a practitioner with
 * an exercise of their own.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const cas = await signInAs(first, 'practitioner', { clock, account: { name: 'Cas Collega' } });
  const dee = await signInAs(first, 'practitioner', { clock, account: { name: 'Dee Derde' } });
  const owner = await signInAs(first, 'owner', { clock, account: { name: 'Olga Eigenaar' } });
  const client = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const plain = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const archived = await makeExercise(bo.account, { name: 'Plank', archivedAt: moment });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    account: { name: 'Els Elders' },
  });
  const elsewhereExercise = await makeExercise(elsewhere.account, { name: 'Opstappen' });
  return {
    first,
    second,
    bo,
    cas,
    dee,
    owner,
    client,
    plain,
    archived,
    elsewhere,
    elsewhereExercise,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

type ServeOptions = Partial<StandInTable> & {
  /** Called with each line the app logs, before it is kept; a line it throws on is not. */
  readonly onLog?: (entry: LogEntry) => void;
};

/**
 * The server's app, from `buildApp`, on a real video store on a temporary directory, a real
 * conversion queue and the stand-in converter, answering `probe` and `convert` — the plain
 * sample's probe and a conversion that succeeds unless given — served by `startServer` on a port
 * of its own. The server and the queue are stopped after the test.
 */
async function serve(
  clock: TestClock,
  { probe = plainProbe, convert = converted, onLog }: ServeOptions = {},
) {
  const dir = await videoDirectory();
  const capture = captureLog();
  const log: Log = (entry) => {
    onLog?.(entry);
    capture.log(entry);
  };
  const store = createVideoStore(dir);
  const converter = standInConverter({ probe, convert });
  const queue = createConversionQueue({ log });
  const { app } = buildApp(
    testDependencies({
      config: testSettings,
      db: workerDatabase(),
      identity: createIdentity(workerAppPool()),
      clock,
      log,
      videoParts: { store, converter, queue },
    }),
  );
  const before = signals.map((signal) => process.listeners(signal));
  const server = startServer(app, { host: '127.0.0.1', port: 0 }, log, async () => {});
  // startServer listens for the stop signals; these tests stop the server themselves.
  const added = signals.map((signal, index) =>
    process.listeners(signal).filter((listener) => !before[index]?.includes(listener)),
  );
  stops.push(async () => {
    signals.forEach((signal, index) => {
      for (const listener of added[index] ?? []) {
        process.removeListener(signal, listener);
      }
    });
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await queue.stop();
  });
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { app, port, dir, store, converter, queue, capture, clock };
}

type Served = Awaited<ReturnType<typeof serve>>;

const uploadPath = (exerciseId: string): string => `/api/exercises/${exerciseId}/video-upload`;

/** An upload of `body` sent whole, with its length, by `cookie`'s session. */
function put(
  s: Served,
  exerciseId: string,
  cookie: string | undefined,
  body: Uint8Array = video,
  contentType = 'video/mp4',
): Promise<Response> {
  return fetch(`http://127.0.0.1:${s.port}${uploadPath(exerciseId)}`, {
    method: 'PUT',
    headers: {
      Origin: testSettings.publicBaseUrl,
      'Content-Type': contentType,
      ...(cookie === undefined ? {} : { Cookie: cookie }),
    },
    body,
  });
}

/** The check route asked about an upload of the plain size to `exerciseId` by `cookie`'s session. */
function check(s: Served, exerciseId: string, cookie: string): Promise<Response> {
  return fetch(`http://127.0.0.1:${s.port}${uploadPath(exerciseId)}/check`, {
    method: 'POST',
    headers: {
      Origin: testSettings.publicBaseUrl,
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({ bytes: video.length, contentType: 'video/mp4' }),
  });
}

type Answer = {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
};

/**
 * An upload whose body the test sends piece by piece: its head is sent at once, declaring
 * `declared` bytes or, for null, a body in pieces without a length; `sent` counts the bytes of the
 * body written so far, and `answer` resolves with the server's answer.
 */
function startUpload(
  s: Served,
  exerciseId: string,
  cookie: string,
  declared: number | null = video.length,
) {
  const request = httpRequest({
    host: '127.0.0.1',
    port: s.port,
    method: 'PUT',
    path: uploadPath(exerciseId),
    agent: false,
    headers: {
      Origin: testSettings.publicBaseUrl,
      'Content-Type': 'video/mp4',
      Cookie: cookie,
      ...(declared === null
        ? { 'Transfer-Encoding': 'chunked' }
        : { 'Content-Length': String(declared) }),
    },
  });
  // A write after the server closed the connection fails; the answer still counts.
  request.on('error', () => {});
  let sent = 0;
  const answer = new Promise<Answer>((resolve) => {
    request.on('response', (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
      });
      response.on('end', () =>
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body }),
      );
    });
  });
  const closed = new Promise<void>((resolve) => request.on('close', () => resolve()));
  request.flushHeaders();
  return {
    answer,
    closed,
    sent: () => sent,
    send: (bytes: Uint8Array) =>
      new Promise<void>((resolve) => {
        sent += bytes.length;
        request.write(bytes, () => resolve());
      }),
    end: () => request.end(),
    abort: () => request.destroy(),
  };
}

/** The upload folders in the video directory's `incoming/`; none when it was never made. */
async function incomingOf(dir: string): Promise<string[]> {
  try {
    return await readdir(join(dir, 'incoming'));
  } catch {
    return [];
  }
}

/** The names in the organisation's video folder; none when it was never made. */
async function videosOf(dir: string, organisation: { readonly id: string }): Promise<string[]> {
  try {
    return (await readdir(join(dir, organisation.id))).sort();
  } catch {
    return [];
  }
}

/** Waits until an upload's body is being written into a folder of `incoming/`. */
async function untilReceiving(dir: string, folders = 1): Promise<void> {
  await expect.poll(() => incomingOf(dir), { timeout: 5000 }).toHaveLength(folders);
}

/** The exercise's video columns, read through the owner role. */
async function videoColumnsOf(exerciseId: string) {
  const row = await ownerRow('exercises', exerciseId);
  return {
    video_id: row?.video_id,
    video_state: row?.video_state,
    video_uploaded_at: row?.video_uploaded_at,
    video_site: row?.video_site,
  };
}

const noVideo = {
  video_id: null,
  video_state: null,
  video_uploaded_at: null,
  video_site: null,
};

/** Waits until the exercise's video is in `state`, and answers its id. */
async function untilVideoIs(exerciseId: string, state: 'ready' | 'failed'): Promise<string> {
  await expect
    .poll(async () => (await videoColumnsOf(exerciseId)).video_state, { timeout: 5000 })
    .toBe(state);
  return String((await videoColumnsOf(exerciseId)).video_id);
}

/** That the account's receiving place is free again: the check route admits an upload of it. */
async function expectPlaceFree(s: Served, exerciseId: string, cookie: string): Promise<void> {
  expect((await check(s, exerciseId, cookie)).status, 'the check after the upload').toBe(204);
}

/** The lines the app logged of one event, beside the request log's. */
const linesOf = (s: Served, event: string) =>
  linesBesideRequests(s).filter((entry) => entry.event === event);

describe('PUT /api/exercises/:exerciseId/video-upload, to a ready video', {
  timeout: 30_000,
}, () => {
  it("answers 202 for the creator; the job converts the body inside the upload's folder, places the result and marks it ready; the folder is gone and the place free", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);

    const response = await put(s, w.plain.id, w.bo.cookie);

    expect(response.status).toBe(202);
    expect(await response.text()).toBe('');
    const videoId = await untilVideoIs(w.plain.id, 'ready');
    expect(await videoColumnsOf(w.plain.id)).toEqual({
      video_id: videoId,
      video_state: 'ready',
      video_uploaded_at: moment,
      video_site: null,
    });
    expect(await videosOf(s.dir, w.first)).toEqual([`${videoId}.mp4`]);
    expect(await readFile(join(s.dir, w.first.id, `${videoId}.mp4`), 'utf8')).toBe(
      convertedContent,
    );
    await expect.poll(() => incomingOf(s.dir)).toEqual([]);
    const [probed] = s.converter.calls;
    const folder = probed?.kind === 'probe' ? dirname(probed.path) : '';
    expect(relative(s.dir, folder)).toMatch(/^incoming\/[0-9a-f-]{36}$/);
    expect(s.converter.calls).toEqual([
      { kind: 'probe', path: join(folder, 'input') },
      {
        kind: 'convert',
        inputPath: join(folder, 'input'),
        outputPath: join(folder, 'output.mp4'),
        hdr: false,
      },
    ]);
    expect(s.queue.waiting()).toBe(0);
    await expectPlaceFree(s, w.plain.id, w.bo.cookie);
    expect(linesBesideRequests(s)).toEqual([]);
  });

  it("answers 202 for the owner on a colleague's exercise and logs the owner's line once the upload is stored", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);

    const response = await put(s, w.plain.id, w.owner.cookie);

    expect(response.status).toBe(202);
    await untilVideoIs(w.plain.id, 'ready');
    expect(linesBesideRequests(s)).toEqual([
      {
        event: 'exercise changed by the owner',
        requestId: response.headers.get('X-Request-Id'),
        route: '/api/exercises/:exerciseId/video-upload',
        exerciseId: w.plain.id,
        accountId: w.owner.account.id,
      },
    ]);
  });

  it.each([
    ['an HDR-tagged', true, hdrProbe],
    ['a plain', false, plainProbe],
  ] as const)('converts the upload of %s probe with hdr %s', async (_what, hdr, probe) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock, { probe });

    expect((await put(s, w.plain.id, w.bo.cookie)).status).toBe(202);

    await untilVideoIs(w.plain.id, 'ready');
    expect(s.converter.calls.filter((call) => call.kind === 'convert')).toEqual([
      expect.objectContaining({ hdr }),
    ]);
  });

  it('replaces a ready uploaded video: its file is removed before the new one is converted', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const earlier = randomUUID();
    const withVideo = await makeExercise(w.bo.account, {
      name: 'Hielheffen',
      videoId: earlier,
      videoState: 'ready',
      videoUploadedAt: new Date(moment.getTime() - 60 * minute),
    });
    await plantVideo(s.dir, w.first.id, earlier);

    expect((await put(s, withVideo.id, w.bo.cookie)).status).toBe(202);

    const videoId = await untilVideoIs(withVideo.id, 'ready');
    expect(videoId).not.toBe(earlier);
    expect(await videosOf(s.dir, w.first)).toEqual([`${videoId}.mp4`]);
  });

  it("replaces a link: the exercise's link is cleared when the upload is stored", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const linked = await makeExercise(w.bo.account, {
      name: 'Zijplank',
      videoSite: 'youtube',
      videoRef: 'M7lc1UVf-VE',
    });

    expect((await put(s, linked.id, w.bo.cookie)).status).toBe(202);

    const videoId = await untilVideoIs(linked.id, 'ready');
    expect(await ownerRow('exercises', linked.id)).toMatchObject({
      video_site: null,
      video_ref: null,
      video_key: null,
      video_id: videoId,
    });
  });

  it("logs a failed removal of the replaced video's file and still starts the conversion", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const earlier = randomUUID();
    const withVideo = await makeExercise(w.bo.account, {
      name: 'Hielheffen',
      videoId: earlier,
      videoState: 'ready',
      videoUploadedAt: new Date(moment.getTime() - 60 * minute),
    });
    const planted = await plantVideo(s.dir, w.first.id, earlier);
    vi.mocked(rm).mockImplementation(async (path, options) => {
      if (String(path).endsWith(planted)) {
        throw Object.assign(new Error('Permission denied.'), { code: 'EACCES' });
      }
      return actualFs.rm(path, options);
    });

    const response = await put(s, withVideo.id, w.bo.cookie);

    expect(response.status).toBe(202);
    const videoId = await untilVideoIs(withVideo.id, 'ready');
    expect(await videosOf(s.dir, w.first)).toEqual([planted, `${videoId}.mp4`].sort());
    expect(linesBesideRequests(s)).toEqual([
      {
        event: 'video file not removed',
        requestId: response.headers.get('X-Request-Id'),
        exerciseId: withVideo.id,
        videoId: earlier,
        error: 'Error',
        code: 'EACCES',
      },
    ]);
  });

  it('takes two uploads to one exercise one after the other: the first, replaced while it converts, has its file removed, and the second is ready', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    let releaseFirst = (): void => {};
    const firstHeld = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let conversions = 0;
    const s = await serve(clock, {
      convert: async () => {
        conversions += 1;
        if (conversions === 1) {
          await firstHeld;
        }
        return converted;
      },
    });

    const first = await put(s, w.plain.id, w.bo.cookie);
    await expect.poll(() => conversions).toBe(1);
    const firstId = (await videoColumnsOf(w.plain.id)).video_id;
    const second = await put(s, w.plain.id, w.owner.cookie);
    const secondId = (await videoColumnsOf(w.plain.id)).video_id;
    releaseFirst();

    expect([first.status, second.status]).toEqual([202, 202]);
    expect(secondId).not.toBe(firstId);
    expect(await untilVideoIs(w.plain.id, 'ready')).toBe(secondId);
    await expect.poll(() => videosOf(s.dir, w.first)).toEqual([`${secondId}.mp4`]);
    await expect.poll(() => incomingOf(s.dir)).toEqual([]);
    expect(linesOf(s, 'converted video not kept')).toEqual([
      {
        event: 'converted video not kept',
        requestId: first.headers.get('X-Request-Id'),
        exerciseId: w.plain.id,
        videoId: firstId,
        accountId: w.bo.account.id,
      },
    ]);
  });

  it('removes the converted file when the video was replaced by a link during its conversion, and keeps the link', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock, {
      convert: async () => {
        await workerOwnerPool().query(
          `update exercises set video_id = null, video_state = null, video_uploaded_at = null,
             video_site = 'youtube', video_ref = 'M7lc1UVf-VE' where id = $1`,
          [w.plain.id],
        );
        return converted;
      },
    });

    expect((await put(s, w.plain.id, w.bo.cookie)).status).toBe(202);

    await expect.poll(() => linesOf(s, 'converted video not kept')).toHaveLength(1);
    await expect.poll(() => incomingOf(s.dir)).toEqual([]);
    expect(await videosOf(s.dir, w.first)).toEqual([]);
    expect(await videoColumnsOf(w.plain.id)).toEqual({ ...noVideo, video_site: 'youtube' });
  });

  it.each([
    ['exactly 15 minutes', 'ready', quarterOfAnHour],
    ['15 minutes and a millisecond', 'being_prepared', quarterOfAnHour + 1],
  ] as const)(
    'with a conversion that ends %s after the upload was accepted, leaves the video %s',
    async (_after, state, ms) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock, {
        convert: async () => {
          clock.advance(ms);
          return converted;
        },
      });

      expect((await put(s, w.plain.id, w.bo.cookie)).status).toBe(202);

      await expect.poll(() => incomingOf(s.dir)).toEqual([]);
      await expect.poll(async () => s.queue.waiting()).toBe(0);
      await expect.poll(async () => (await videoColumnsOf(w.plain.id)).video_state).toBe(state);
      const { video_id: videoId } = await videoColumnsOf(w.plain.id);
      expect(await videosOf(s.dir, w.first)).toEqual(state === 'ready' ? [`${videoId}.mp4`] : []);
      if (state === 'being_prepared') {
        // Read as failed from now on: 15 minutes have passed since it was accepted.
        expect(linesOf(s, 'converted video not kept')).toHaveLength(1);
      }
    },
  );
});

/** A body that records whether anything read it: nothing is pulled from it until a reader asks. */
function recordingBody(bytes: Uint8Array = video) {
  const record = { read: false };
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        record.read = true;
        controller.enqueue(bytes);
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, record };
}

/**
 * An upload handed to the app in this process, with the head `headers` — a `Content-Length` among
 * them, as the test writes it — and `body`, a stream the app reads as it is.
 */
function putInProcess(
  s: Served,
  exerciseId: string,
  cookie: string | undefined,
  body: ReadableStream<Uint8Array>,
  headers: Readonly<Record<string, string>>,
): Promise<Response> {
  return Promise.resolve(
    s.app.request(
      new Request(`http://localhost${uploadPath(exerciseId)}`, {
        method: 'PUT',
        headers: {
          Origin: testSettings.publicBaseUrl,
          'Content-Type': 'video/mp4',
          ...(cookie === undefined ? {} : { Cookie: cookie }),
          ...headers,
        },
        body,
        duplex: 'half',
      }),
    ),
  );
}

const declaring = (bytes: number | string) => ({ 'Content-Length': String(bytes) });

type Refusal = readonly [
  string,
  number,
  string,
  (
    w: World,
    clock: TestClock,
  ) => Promise<{
    readonly exerciseId: string;
    readonly cookie: string | undefined;
    readonly headers: Readonly<Record<string, string>>;
  }>,
];

// Each refusal the route makes before it reads the body, with the request that meets it.
const refusalsBeforeTheBody: readonly Refusal[] = [
  [
    'a colleague who did not create the exercise',
    403,
    'not_allowed',
    async (w) => ({ exerciseId: w.plain.id, cookie: w.cas.cookie, headers: declaring(2048) }),
  ],
  [
    'a client',
    403,
    'not_allowed',
    async (w) => ({ exerciseId: w.plain.id, cookie: w.client.cookie, headers: declaring(2048) }),
  ],
  [
    'a practitioner of another organisation',
    404,
    'not_found',
    async (w) => ({ exerciseId: w.plain.id, cookie: w.elsewhere.cookie, headers: declaring(2048) }),
  ],
  [
    'an id that is no exercise',
    404,
    'not_found',
    async (w) => ({ exerciseId: randomUUID(), cookie: w.bo.cookie, headers: declaring(2048) }),
  ],
  [
    'an archived exercise',
    409,
    'conflict',
    async (w) => ({ exerciseId: w.archived.id, cookie: w.bo.cookie, headers: declaring(2048) }),
  ],
  [
    'a declared length of 524,288,001 bytes',
    413,
    'video_too_large',
    async (w) => ({
      exerciseId: w.plain.id,
      cookie: w.bo.cookie,
      headers: declaring(largestUploadBytes + 1),
    }),
  ],
  ...(
    [
      ['no declared length', {}],
      ['a declared length that is not a number', declaring('abc')],
      ['a declared length of 0', declaring(0)],
      ['a negative declared length', declaring(-5)],
      ['a declared length that is not whole', declaring('1.5')],
      ['a declared length with a sign', declaring('+2048')],
      ['an empty declared length', declaring('')],
    ] as const
  ).map(
    ([what, headers]): Refusal => [
      what,
      400,
      'invalid_input',
      async (w) => ({ exerciseId: w.plain.id, cookie: w.bo.cookie, headers }),
    ],
  ),
];

describe('PUT /api/exercises/:exerciseId/video-upload, refused before its body', {
  timeout: 30_000,
}, () => {
  it.each(refusalsBeforeTheBody)(
    'answers %s with %i %s and Connection: close, reading no byte of the body and writing no file',
    async (_what, status, code, requestOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock);
      const { exerciseId, cookie, headers } = await requestOf(w, clock);
      const before = await bothOf(w.first, w.second);
      const body = recordingBody();

      const response = await putInProcess(s, exerciseId, cookie, body.stream, headers);

      expect(response.status).toBe(status);
      expect(await errorCodeOf(response)).toBe(code);
      expect(response.headers.get('Connection')).toBe('close');
      expect(body.record.read).toBe(false);
      expect(await readdir(s.dir)).toEqual([]);
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(s.queue.waiting()).toBe(0);
      expect(s.converter.calls).toEqual([]);
      expect(linesBesideRequests(s)).toEqual([]);
    },
  );

  it.each(notPractitioners.filter(([who]) => who !== 'a client'))(
    'answers %s with %i %s before the route runs, reading no byte of the body',
    async (who, status, code) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock);
      const body = recordingBody();

      const response = await putInProcess(
        s,
        w.plain.id,
        await cookieOf(who, w.first, clock),
        body.stream,
        declaring(2048),
      );

      expect(response.status).toBe(status);
      expect(await errorCodeOf(response)).toBe(code);
      expect(body.record.read).toBe(false);
      expect(await readdir(s.dir)).toEqual([]);
    },
  );

  it.each(['image/png', 'text/plain', 'application/json'])(
    'answers the content type %j not_allowed, reading no byte of the body',
    async (contentType) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock);
      const body = recordingBody();

      const response = await putInProcess(s, w.plain.id, w.bo.cookie, body.stream, {
        ...declaring(2048),
        'Content-Type': contentType,
      });

      expect(response.status).toBe(403);
      expect(await errorCodeOf(response)).toBe('not_allowed');
      expect(body.record.read).toBe(false);
      expect(await readdir(s.dir)).toEqual([]);
    },
  );

  it.each(['application/octet-stream', 'VIDEO/QuickTime; codecs="hvc1"'])(
    'takes an upload whose content type is %j',
    async (contentType) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock);

      expect((await put(s, w.plain.id, w.bo.cookie, video, contentType)).status).toBe(202);
      await untilVideoIs(w.plain.id, 'ready');
    },
  );

  it('answers conflict while the queue holds its limit of waiting places, reading no byte', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const places = Array.from({ length: waitingLimit }, () => s.queue.reserve());
    const body = recordingBody();

    const response = await putInProcess(s, w.plain.id, w.bo.cookie, body.stream, declaring(2048));

    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe('conflict');
    expect(response.headers.get('Connection')).toBe('close');
    expect(body.record.read).toBe(false);
    expect(s.queue.waiting()).toBe(waitingLimit);
    for (const place of places) {
      place?.release();
    }
    expect((await put(s, w.plain.id, w.bo.cookie)).status).toBe(202);
  });

  it.each([
    ['one byte less than 5 gigabytes', 409, freeSpaceFloor + video.length - 1],
    ['exactly 5 gigabytes', 202, freeSpaceFloor + video.length],
  ] as const)(
    'with the free space the upload would leave %s, answers %i, logging one line for a refusal',
    async (_what, status, freeBytes) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock);
      freeSpaceWillBe(freeBytes);

      const response = await put(s, w.plain.id, w.bo.cookie);

      expect(response.status).toBe(status);
      if (status === 409) {
        expect(response.headers.get('Connection')).toBe('close');
        expect(await readdir(s.dir)).toEqual([]);
        expect(linesBesideRequests(s)).toEqual([
          {
            event: 'upload refused for want of disk space',
            requestId: response.headers.get('X-Request-Id'),
            exerciseId: w.plain.id,
            bytes: video.length,
            freeBytes,
          },
        ]);
      } else {
        await untilVideoIs(w.plain.id, 'ready');
      }
    },
  );

  it.each([
    ['a colleague who did not create the exercise', 'cas', 'plain', video.length, 403],
    ['a declared length over 500 megabytes', 'bo', 'plain', largestUploadBytes + 1, 413],
    ['a declared length of 0', 'bo', 'plain', 0, 400],
    ['no declared length, the body sent in pieces', 'bo', 'plain', null, 400],
  ] as const)(
    'on the wire, answers %s before a byte of the body is sent, and ends the connection',
    async (_what, caller, exercise, declared, status) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock);

      const upload = startUpload(s, w[exercise].id, w[caller].cookie, declared);
      const answer = await upload.answer;

      expect(answer.status).toBe(status);
      expect(answer.headers.connection).toBe('close');
      expect(upload.sent()).toBe(0);
      await upload.closed;
      expect(await readdir(s.dir)).toEqual([]);
    },
  );
});

/**
 * Sends an upload of the plain size whose body stops halfway until its folder is being written and
 * `meanwhile` has run, and then arrives whole; answers the server's answer.
 */
async function uploadWhile(
  s: Served,
  exerciseId: string,
  cookie: string,
  meanwhile: () => unknown,
): Promise<Answer> {
  const upload = startUpload(s, exerciseId, cookie);
  await upload.send(video.subarray(0, 1024));
  await untilReceiving(s.dir);
  await meanwhile();
  await upload.send(video.subarray(1024));
  upload.end();
  return upload.answer;
}

/**
 * Bo signed in again, with a new full session: the account made active again if it was not, the
 * session lasting a day from the clock's time. Answers the cookie.
 */
async function signedInAgain(w: World, clock: TestClock): Promise<string> {
  await workerOwnerPool().query("update accounts set state = 'active' where id = $1", [
    w.bo.account.id,
  ]);
  const session = await makeSession(w.bo.account, {
    expiresAt: new Date(clock.now().getTime() + 24 * 60 * minute),
  });
  return `__Host-session=${session.token}`;
}

/** The error code of an answer's body. */
const codeOf = (answer: Answer): unknown => JSON.parse(answer.body).error.code;

/**
 * That an upload refused after its body was received left nothing behind: the exercise's video as
 * `before`, no upload folder, no conversion place held, and the account's receiving place free.
 */
async function expectLeftNothing(
  s: Served,
  w: World,
  before: Awaited<ReturnType<typeof videoColumnsOf>>,
  cookie = w.bo.cookie,
): Promise<void> {
  expect(await videoColumnsOf(w.plain.id)).toEqual(before);
  expect(await incomingOf(s.dir)).toEqual([]);
  expect(await videosOf(s.dir, w.first)).toEqual([]);
  expect(s.queue.waiting()).toBe(0);
  expect(s.converter.calls.filter((call) => call.kind === 'convert')).toEqual([]);
  await expectPlaceFree(s, w.plain.id, cookie);
}

/** That the queue still takes an upload and runs its job: one to the exercise `exerciseId`. */
async function expectNextUploadConverted(s: Served, exerciseId: string, cookie: string) {
  expect((await put(s, exerciseId, cookie)).status).toBe(202);
  await untilVideoIs(exerciseId, 'ready');
}

describe('PUT /api/exercises/:exerciseId/video-upload, refused after its body', {
  timeout: 30_000,
}, () => {
  it('answers a body longer than it declared video_too_large, reading no more than the declared bytes, and removes its folder', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const before = await videoColumnsOf(w.plain.id);
    const body = recordingBody(Buffer.alloc(video.length + 1, 7));

    const response = await putInProcess(
      s,
      w.plain.id,
      w.bo.cookie,
      body.stream,
      declaring(video.length),
    );

    expect(response.status).toBe(413);
    expect(await errorCodeOf(response)).toBe('video_too_large');
    expect(s.converter.calls).toEqual([]);
    await expectLeftNothing(s, w, before);
  });

  it('on the wire, counts no more than the declared bytes of a body sent longer', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const sizes: number[] = [];
    const s = await serve(clock, {
      probe: async ({ path }) => {
        sizes.push((await stat(path)).size);
        return plainProbe;
      },
    });
    const socket = connect(s.port, '127.0.0.1');
    socket.on('error', () => {});
    let raw = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      raw += chunk;
    });
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()));

    socket.write(
      [
        `PUT ${uploadPath(w.plain.id)} HTTP/1.1`,
        `Host: 127.0.0.1:${s.port}`,
        `Origin: ${testSettings.publicBaseUrl}`,
        'Content-Type: video/mp4',
        `Cookie: ${w.bo.cookie}`,
        'Content-Length: 10',
        '',
        '',
      ].join('\r\n'),
    );
    // Ten bytes past the declared ten, which Node reads as the start of a next request.
    socket.write('0123456789PUT /extr');

    await expect.poll(() => raw.slice(0, 12), { timeout: 5000 }).toBe('HTTP/1.1 202');
    socket.destroy();
    expect(sizes).toEqual([10]);
    await untilVideoIs(w.plain.id, 'ready');
  });

  it('removes the folder of an upload broken off halfway, stores nothing, and hands its place back', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const before = await videoColumnsOf(w.plain.id);
    const upload = startUpload(s, w.plain.id, w.bo.cookie);
    await upload.send(video.subarray(0, 1024));
    await untilReceiving(s.dir);

    upload.abort();

    await expect.poll(() => incomingOf(s.dir), { timeout: 5000 }).toEqual([]);
    await expect.poll(() => check(s, w.plain.id, w.bo.cookie).then((r) => r.status)).toBe(204);
    expect(s.converter.calls).toEqual([]);
    await expectLeftNothing(s, w, before);
  });

  it.each([
    [
      'a file ffprobe refuses',
      415,
      'not_a_video',
      { kind: 'probed', probe: recordedProbes.refused },
      { reason: 'not_a_video' },
    ],
    [
      'a file ffprobe crashed on',
      415,
      'not_a_video',
      { kind: 'probed', probe: recordedProbes.refused, crashedBy: 'SIGSEGV' },
      { reason: 'crashed', signal: 'SIGSEGV' },
    ],
    [
      'a video of 61 seconds',
      422,
      'video_too_long',
      probeWith({ duration: '61.000000' }),
      { reason: 'video_too_long' },
    ],
    [
      'a picture 4,000 points wide',
      413,
      'video_too_large',
      probeWith({ width: 4000 }),
      { reason: 'video_too_large' },
    ],
  ] as const)(
    "answers %s with %i %s, logs its reason and removes the upload's folder",
    async (_what, status, code, probe, reason) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock, { probe });
      const before = await videoColumnsOf(w.plain.id);

      const response = await put(s, w.plain.id, w.bo.cookie);

      expect(response.status).toBe(status);
      expect(await errorCodeOf(response)).toBe(code);
      expect(linesBesideRequests(s)).toEqual([
        {
          event: 'upload refused',
          ...reason,
          requestId: response.headers.get('X-Request-Id'),
          exerciseId: w.plain.id,
          accountId: w.bo.account.id,
        },
      ]);
      await expectLeftNothing(s, w, before);
    },
  );

  it.each<RunFailure>(['timed_out', 'not_started', 'cancelled', 'killed', 'output_failed'])(
    "answers a probe that ends %s as unexpected, never not_a_video, logs its reason and removes the upload's folder",
    async (reason) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock, { probe: { kind: 'failed', reason } });
      const before = await videoColumnsOf(w.plain.id);

      const response = await put(s, w.plain.id, w.bo.cookie);

      expect(response.status).toBe(500);
      expect(await errorCodeOf(response)).toBe('unexpected');
      const requestId = response.headers.get('X-Request-Id');
      expect(linesBesideRequests(s)).toEqual([
        {
          event: 'upload probe failed',
          reason,
          requestId,
          exerciseId: w.plain.id,
          accountId: w.bo.account.id,
        },
        { requestId, error: 'ProbeFailedError' },
      ]);
      await expectLeftNothing(s, w, before);
    },
  );

  it("answers a probe that rejects as unexpected, logs the error's class and removes the upload's folder", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock, {
      probe: () => Promise.reject(new TypeError('The converter takes absolute paths only.')),
    });
    const before = await videoColumnsOf(w.plain.id);

    const response = await put(s, w.plain.id, w.bo.cookie);

    expect(response.status).toBe(500);
    expect(await errorCodeOf(response)).toBe('unexpected');
    expect(linesBesideRequests(s)).toEqual([
      { requestId: response.headers.get('X-Request-Id'), error: 'TypeError' },
    ]);
    await expectLeftNothing(s, w, before);
  });

  it.each<[string, (w: World, clock: TestClock) => unknown]>([
    [
      'ended',
      (w) =>
        workerOwnerPool().query('update sessions set ended_at = $2 where id = $1', [
          w.bo.session.id,
          moment,
        ]),
    ],
    ['expired', (w, clock) => clock.advance(w.bo.session.expiresAt.getTime() - moment.getTime())],
    [
      'of an account deactivated',
      (w) =>
        workerOwnerPool().query("update accounts set state = 'deactivated' where id = $1", [
          w.bo.account.id,
        ]),
    ],
  ])(
    "answers not_signed_in for a session %s while the body arrived, and removes the upload's folder",
    async (_what, endSession) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock);
      const before = await videoColumnsOf(w.plain.id);

      const answer = await uploadWhile(s, w.plain.id, w.bo.cookie, () => endSession(w, clock));

      expect(answer.status).toBe(401);
      expect(codeOf(answer)).toBe('not_signed_in');
      expect(s.converter.calls.map(({ kind }) => kind)).toEqual(['probe']);
      await expectLeftNothing(s, w, before, await signedInAgain(w, clock));
    },
  );

  it("answers conflict when the queue filled up while the body arrived, removes the upload's folder, and takes the next upload once places are free", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const before = await videoColumnsOf(w.plain.id);
    const places: ReturnType<Served['queue']['reserve']>[] = [];

    const answer = await uploadWhile(s, w.plain.id, w.bo.cookie, () => {
      for (let place = 0; place < waitingLimit; place += 1) {
        places.push(s.queue.reserve());
      }
    });

    expect(answer.status).toBe(409);
    expect(codeOf(answer)).toBe('conflict');
    expect(s.queue.waiting()).toBe(waitingLimit);
    for (const place of places) {
      place?.release();
    }
    await expectLeftNothing(s, w, before);
    await expectNextUploadConverted(s, w.plain.id, w.bo.cookie);
  });
});

describe('PUT /api/exercises/:exerciseId/video-upload, failing after a conversion place was reserved', {
  timeout: 30_000,
}, () => {
  it("answers conflict for an exercise archived while the body arrived, leaves its video, hands the queue's place back and removes the folder; the queue runs the next upload's job", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const before = await videoColumnsOf(w.plain.id);

    const answer = await uploadWhile(s, w.plain.id, w.bo.cookie, () =>
      workerOwnerPool().query('update exercises set archived_at = $2 where id = $1', [
        w.plain.id,
        moment,
      ]),
    );

    expect(answer.status).toBe(409);
    expect(codeOf(answer)).toBe('conflict');
    await workerOwnerPool().query('update exercises set archived_at = null where id = $1', [
      w.plain.id,
    ]);
    await expectLeftNothing(s, w, before);
    await expectNextUploadConverted(s, w.plain.id, w.bo.cookie);
  });

  it("answers an error thrown by acceptUpload — a video id another organisation holds — as unexpected, with nothing of the constraint's detail; the queue runs the next upload's job", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const taken = randomUUID();
    await makeExercise(w.elsewhere.account, {
      name: 'Hielheffen',
      videoId: taken,
      videoState: 'ready',
      videoUploadedAt: moment,
    });
    let armed = true;
    const s = await serve(clock, {
      probe: async () => {
        // The route's next randomUUID, once the probe has answered, is the video's id.
        if (armed) {
          armed = false;
          vi.mocked(randomUUID).mockReturnValueOnce(taken as ReturnType<typeof randomUUID>);
        }
        return plainProbe;
      },
    });
    const before = await videoColumnsOf(w.plain.id);

    const response = await put(s, w.plain.id, w.bo.cookie);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text).error.code).toBe('unexpected');
    expect(text).not.toMatch(/video_id|unique|exercises/);
    expect(JSON.stringify(s.capture.entries)).not.toMatch(/video_id|unique|exercises_/);
    expect(linesBesideRequests(s)).toEqual([
      { requestId: response.headers.get('X-Request-Id'), error: expect.any(String), code: '23505' },
    ]);
    await expectLeftNothing(s, w, before);
    await expectNextUploadConverted(s, w.plain.id, w.bo.cookie);
  });

  it("answers an error of the owner's line after the upload was stored as unexpected: the video stays being prepared, the queue's place is handed back and the folder removed; the queue runs the next upload's job", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    let failing = true;
    const s = await serve(clock, {
      onLog: (entry) => {
        if (failing && entry.event === 'exercise changed by the owner') {
          failing = false;
          throw new Error('The log failed.');
        }
      },
    });

    const response = await put(s, w.plain.id, w.owner.cookie);

    expect(response.status).toBe(500);
    expect(await errorCodeOf(response)).toBe('unexpected');
    expect(linesBesideRequests(s)).toEqual([
      { requestId: response.headers.get('X-Request-Id'), error: 'Error' },
    ]);
    expect(await videoColumnsOf(w.plain.id)).toEqual({
      video_id: expect.any(String),
      video_state: 'being_prepared',
      video_uploaded_at: moment,
      video_site: null,
    });
    expect(await incomingOf(s.dir)).toEqual([]);
    expect(s.queue.waiting()).toBe(0);
    expect(s.converter.calls.map(({ kind }) => kind)).toEqual(['probe']);
    await expectPlaceFree(s, w.plain.id, w.owner.cookie);
    await expectNextUploadConverted(s, w.plain.id, w.bo.cookie);
  });

  it("answers 202 when the queue stopped after the upload was stored, removing the upload's folder; the video stays being prepared, which its 15 minutes turn into failed", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const served: { s?: Served } = {};
    const s = await serve(clock, {
      onLog: (entry) => {
        if (entry.event === 'exercise changed by the owner') {
          void served.s?.queue.stop();
        }
      },
    });
    served.s = s;

    const response = await put(s, w.plain.id, w.owner.cookie);

    expect(response.status).toBe(202);
    expect(await incomingOf(s.dir)).toEqual([]);
    expect(await videoColumnsOf(w.plain.id)).toMatchObject({ video_state: 'being_prepared' });
    expect(s.converter.calls.map(({ kind }) => kind)).toEqual(['probe']);
    expect(s.queue.reserve()).toBeUndefined();
    await expectPlaceFree(s, w.plain.id, w.owner.cookie);
  });
});

/** A conversion that leaves part of its output, as ffmpeg killed part-way does, and ends so. */
const leavingPart =
  (outcome: ConversionOutcome) =>
  async ({ outputPath }: { readonly outputPath: string }): Promise<ConversionOutcome> => {
    await actualFs.writeFile(outputPath, 'part of a conversion');
    return outcome;
  };

describe('the conversion job', { timeout: 30_000 }, () => {
  it.each<[string, ConversionOutcome, Readonly<Record<string, string>>]>([
    ['refused', { kind: 'failed', reason: 'refused' }, { reason: 'refused' }],
    [
      'crashed on the file',
      { kind: 'failed', reason: 'refused', crashedBy: 'SIGABRT' },
      { reason: 'crashed', signal: 'SIGABRT' },
    ],
    ['timed out', { kind: 'failed', reason: 'timed_out' }, { reason: 'timed_out' }],
    ['killed', { kind: 'failed', reason: 'killed' }, { reason: 'killed' }],
    ['not started', { kind: 'failed', reason: 'not_started' }, { reason: 'not_started' }],
    [
      'with its output broken off',
      { kind: 'failed', reason: 'output_failed' },
      { reason: 'output_failed' },
    ],
  ])(
    "marks a conversion %s failed, logs its reason, and removes the upload's folder with what it left",
    async (_what, outcome, reason) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const s = await serve(clock, { convert: leavingPart(outcome) });

      const response = await put(s, w.plain.id, w.bo.cookie);

      expect(response.status).toBe(202);
      const videoId = await untilVideoIs(w.plain.id, 'failed');
      await expect.poll(() => incomingOf(s.dir)).toEqual([]);
      expect(await videosOf(s.dir, w.first)).toEqual([]);
      expect(linesBesideRequests(s)).toEqual([
        {
          event: 'video not converted',
          requestId: response.headers.get('X-Request-Id'),
          exerciseId: w.plain.id,
          videoId,
          accountId: w.bo.account.id,
          ...reason,
        },
      ]);
    },
  );

  it("catches a rejected conversion as a failure: marks the video failed, logs the error's class and removes the folder", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock, {
      convert: () =>
        Promise.reject(new TypeError("The converter writes only into its input's folder.")),
    });

    const response = await put(s, w.plain.id, w.bo.cookie);

    expect(response.status).toBe(202);
    const videoId = await untilVideoIs(w.plain.id, 'failed');
    await expect.poll(() => incomingOf(s.dir)).toEqual([]);
    // Caught by the job itself: the queue logged no failed job.
    expect(linesBesideRequests(s)).toEqual([
      {
        event: 'video not converted',
        requestId: response.headers.get('X-Request-Id'),
        exerciseId: w.plain.id,
        videoId,
        accountId: w.bo.account.id,
        reason: 'rejected',
        error: 'TypeError',
      },
    ]);
  });

  it("leaves a conversion cancelled by the queue's stop being prepared, which its 15 minutes turn into failed, and removes the folder", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    let started = false;
    const s = await serve(clock, {
      convert: (call, signal) =>
        new Promise<ConversionOutcome>((resolve) => {
          started = true;
          signal?.addEventListener(
            'abort',
            () => void leavingPart({ kind: 'failed', reason: 'cancelled' })(call).then(resolve),
          );
        }),
    });

    const response = await put(s, w.plain.id, w.bo.cookie);
    expect(response.status).toBe(202);
    await expect.poll(() => started).toBe(true);
    await s.queue.stop();

    expect(await incomingOf(s.dir)).toEqual([]);
    const { video_id: videoId } = await videoColumnsOf(w.plain.id);
    expect(await videoColumnsOf(w.plain.id)).toMatchObject({ video_state: 'being_prepared' });
    expect(linesBesideRequests(s)).toEqual([
      {
        event: 'video not converted',
        requestId: response.headers.get('X-Request-Id'),
        exerciseId: w.plain.id,
        videoId,
        accountId: w.bo.account.id,
        reason: 'cancelled',
      },
    ]);
    const opened = async () => {
      const answer = await fetch(`http://127.0.0.1:${s.port}/api/exercises/${w.plain.id}`, {
        headers: { Cookie: w.bo.cookie },
      });
      return exerciseResponseSchema.parse(await answer.json()).video;
    };
    clock.advance(quarterOfAnHour);
    expect(await opened()).toEqual({ kind: 'upload', state: 'being_prepared' });
    clock.advance(1);
    expect(await opened()).toEqual({ kind: 'upload', state: 'failed' });
  });
});

describe('the receiving places of uploads', { timeout: 30_000 }, () => {
  it("answers the check conflict while an upload of the same account is being received, and the check of another account 204; Bo's place is free once the upload is answered", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const upload = startUpload(s, w.plain.id, w.bo.cookie);
    await upload.send(video.subarray(0, 1024));
    await untilReceiving(s.dir);

    expect((await check(s, w.plain.id, w.bo.cookie)).status).toBe(409);
    expect((await check(s, w.plain.id, w.owner.cookie)).status).toBe(204);
    const second = startUpload(s, w.plain.id, w.bo.cookie);
    expect((await second.answer).status).toBe(409);

    await upload.send(video.subarray(1024));
    upload.end();
    expect((await upload.answer).status).toBe(202);
    await expectPlaceFree(s, w.plain.id, w.bo.cookie);
  });

  it('answers the check and an upload conflict while two uploads of other accounts are being received, and 204 once one has ended', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const casExercise = await makeExercise(w.cas.account, { name: 'Brug' });
    const deeExercise = await makeExercise(w.dee.account, { name: 'Uitvalspas' });
    const cas = startUpload(s, casExercise.id, w.cas.cookie);
    await cas.send(video.subarray(0, 1024));
    const dee = startUpload(s, deeExercise.id, w.dee.cookie);
    await dee.send(video.subarray(0, 1024));
    await untilReceiving(s.dir, 2);

    expect((await check(s, w.plain.id, w.bo.cookie)).status).toBe(409);
    expect((await startUpload(s, w.plain.id, w.bo.cookie).answer).status).toBe(409);

    dee.abort();
    await expect.poll(() => incomingOf(s.dir)).toHaveLength(1);
    await expect.poll(() => check(s, w.plain.id, w.bo.cookie).then((r) => r.status)).toBe(204);
    await cas.send(video.subarray(1024));
    cas.end();
    expect((await cas.answer).status).toBe(202);
  });

  it('logs a place held more than 10 minutes once, with the ids of the request, the account and the exercise', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);
    const upload = startUpload(s, w.plain.id, w.bo.cookie);
    await upload.send(video.subarray(0, 1024));
    await untilReceiving(s.dir);

    clock.advance(10 * minute);
    // The watch reads the clock every second: two readings at exactly 10 minutes log nothing.
    await sleep(2100);
    expect(linesOf(s, 'upload place held long')).toEqual([]);
    clock.advance(1);
    await expect
      .poll(() => linesOf(s, 'upload place held long'), { timeout: 3000 })
      .toHaveLength(1);
    clock.advance(30 * minute);
    await sleep(2100);
    await upload.send(video.subarray(1024));
    upload.end();
    const answer = await upload.answer;

    expect(answer.status).toBe(202);
    expect(linesOf(s, 'upload place held long')).toEqual([
      {
        event: 'upload place held long',
        requestId: answer.headers['x-request-id'],
        exerciseId: w.plain.id,
        accountId: w.bo.account.id,
      },
    ]);
  });

  it('logs nothing for a place handed back before 10 minutes: the watch ends with the request', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const s = await serve(clock);

    expect((await put(s, w.plain.id, w.bo.cookie)).status).toBe(202);
    clock.advance(11 * minute);
    await sleep(2100);

    expect(linesOf(s, 'upload place held long')).toEqual([]);
  });
});
