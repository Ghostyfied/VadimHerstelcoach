import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { makeAccount, makeExercise, twoOrganisations } from '../../test-support/factories.ts';
import {
  freeSpaceFloor as floor,
  freeSpaceWillBe,
  plentyOfSpace as plenty,
} from '../../test-support/free-space.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import {
  appWithRecordingMailer,
  bothOf,
  cookieOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  linesBesideRequests,
  notPractitioners,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { videoDirectory } from '../../test-support/video-files.ts';
import { createConversionQueue, waitingLimit } from './conversion-queue.ts';
import { createVideoStore } from './video-store.ts';

// Node's statfs through a spy that calls Node's own unless a test stands in for the free space
// (`test-support/free-space.ts`).
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, statfs: vi.fn(actual.statfs) };
});

// Room on the disk for every upload, whatever the machine's own disk holds; a test that sets its
// own free space replaces it.
beforeEach(() => {
  freeSpaceWillBe(plenty);
});

// The check writes nothing, so no route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-17T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const minute = 60_000;

// A phone's minute of video, as the form declares it.
const video = { bytes: 31_457_280, contentType: 'video/mp4' } as const;

/**
 * Two organisations. In the first: Bo, a practitioner, with a plain exercise and an archived one;
 * Cas, a colleague who made nothing; the owner, whose last authenticator code was entered at
 * `ownerCode`; a client. In the second: a practitioner with an exercise of their own.
 */
async function practice(clock: TestClock, ownerCode: Date | null = clock.now()) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const cas = await signInAs(first, 'practitioner', { clock, account: { name: 'Cas Collega' } });
  const owner = await signInAs(first, 'owner', {
    clock,
    secondStepAt: ownerCode,
    account: { name: 'Olga Eigenaar' },
  });
  const client = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const plain = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const archived = await makeExercise(bo.account, { name: 'Plank', archivedAt });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    account: { name: 'Els Elders' },
  });
  const elsewhereExercise = await makeExercise(elsewhere.account, { name: 'Opstappen' });
  return { first, second, bo, cas, owner, client, plain, archived, elsewhere, elsewhereExercise };
}

type World = Awaited<ReturnType<typeof practice>>;

/** The app on a real video store on a temporary directory and a real conversion queue. */
async function withVideos(clock: TestClock) {
  const dir = await videoDirectory();
  const queue = createConversionQueue({ log: captureLog().log });
  onTestFinished(() => queue.stop());
  const routes = await appWithRecordingMailer(clock, {
    videoParts: { store: createVideoStore(dir), queue },
  });
  return { dir, queue, routes };
}

type Videos = Awaited<ReturnType<typeof withVideos>>;

const checkOf = (id: string): string => `/api/exercises/${id}/video-upload/check`;

const check = ({ routes }: Videos, id: string, cookie: string | undefined, body: unknown = video) =>
  routes.call('POST', checkOf(id), cookie, body);

/**
 * That the check kept to itself: both organisations' rows as `before`, nothing in the video
 * directory — `incoming/` not even made — and no place reserved in the queue.
 */
async function expectNothingTaken(w: World, { dir, queue }: Videos, before: unknown) {
  expect(await bothOf(w.first, w.second)).toEqual(before);
  expect(await readdir(dir)).toEqual([]);
  expect(queue.waiting()).toBe(0);
}

describe('POST /api/exercises/:exerciseId/video-upload/check, for those who may change the exercise', () => {
  it('answers 204 for the creator, storing nothing, writing no file and logging no line of its own', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);
    const before = await bothOf(w.first, w.second);

    const response = await check(videos, w.plain.id, w.bo.cookie);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    await expectNothingTaken(w, videos, before);
    expect(linesBesideRequests(videos.routes)).toEqual([]);
  });

  it.each([
    ['a fresh', moment],
    ['an old', new Date(moment.getTime() - 24 * 60 * minute)],
    ['no', null],
  ])(
    "answers 204 for the owner with %s authenticator code on a colleague's exercise, and logs no line: nothing changed",
    async (_code, ownerCode) => {
      const clock = testClock(moment);
      const w = await practice(clock, ownerCode);
      const videos = await withVideos(clock);
      const before = await bothOf(w.first, w.second);

      const response = await check(videos, w.plain.id, w.owner.cookie);

      expect(response.status).toBe(204);
      await expectNothingTaken(w, videos, before);
      expect(linesBesideRequests(videos.routes)).toEqual([]);
    },
  );

  it('takes no place: the same account is answered 204 each time it asks', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);

    for (let round = 0; round < 3; round += 1) {
      expect((await check(videos, w.plain.id, w.bo.cookie)).status).toBe(204);
    }
    expect((await check(videos, w.plain.id, w.owner.cookie)).status).toBe(204);
  });

  it('answers 204 for the owner alone on an exercise whose creator is deactivated: a colleague is not allowed, and nothing changes', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const kim = await makeAccount(w.first, {
      role: 'practitioner',
      name: 'Kim Oud',
      state: 'deactivated',
    });
    const kims = await makeExercise(kim, { name: 'Hielheffen' });
    const videos = await withVideos(clock);
    const before = await bothOf(w.first, w.second);

    for (const colleague of [w.bo, w.cas]) {
      await expectRefused(await check(videos, kims.id, colleague.cookie), 403, 'not_allowed');
    }
    expect((await check(videos, kims.id, w.owner.cookie)).status).toBe(204);

    await expectNothingTaken(w, videos, before);
    expect(linesBesideRequests(videos.routes)).toEqual([]);
  });

  it('answers 204 for a content type in capitals with parameters, and for a file of no known type', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);

    for (const contentType of ['VIDEO/QuickTime; codecs="hvc1"', 'application/octet-stream']) {
      const response = await check(videos, w.plain.id, w.bo.cookie, { ...video, contentType });
      expect(response.status).toBe(204);
    }
  });

  it('answers 204 for exactly 524,288,000 bytes', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);

    const response = await check(videos, w.plain.id, w.bo.cookie, {
      ...video,
      bytes: 524_288_000,
    });

    expect(response.status).toBe(204);
  });
});

type Caller = readonly [
  string,
  number,
  string,
  (w: World, clock: TestClock) => Promise<string | undefined> | string | undefined,
];

// Kind C, caller 11, a colleague who did not create the exercise, and every caller a practitioner
// route refuses.
const refusedCallers: readonly Caller[] = [
  ['a colleague who did not create it', 403, 'not_allowed', (w) => w.cas.cookie],
  ['a practitioner of another organisation', 404, 'not_found', (w) => w.elsewhere.cookie],
  ...notPractitioners.map(
    ([who, status, code]): Caller => [
      who,
      status,
      code,
      (w, clock) => cookieOf(who, w.first, clock),
    ],
  ),
];

describe('POST /api/exercises/:exerciseId/video-upload/check, refused', () => {
  it.each(refusedCallers)(
    'answers %s with %i %s, storing nothing and writing no file',
    async (_who, status, code, cookieOfCaller) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await cookieOfCaller(w, clock);
      const videos = await withVideos(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(await check(videos, w.plain.id, cookie), status, code);

      await expectNothingTaken(w, videos, before);
      expect(linesBesideRequests(videos.routes)).toEqual([]);
    },
  );

  it("answers not_found for a practitioner on another organisation's exercise, and serves them their own", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(await check(videos, w.elsewhereExercise.id, w.bo.cookie), 404, 'not_found');

    await expectNothingTaken(w, videos, before);
    expect((await check(videos, w.elsewhereExercise.id, w.elsewhere.cookie)).status).toBe(204);
  });

  it.each([
    ['an id that is no exercise', () => randomUUID()],
    ['a text that is not an id', () => 'oefening'],
    ['an id in capitals', (w: World) => w.plain.id.toUpperCase()],
  ])(
    'answers not_found for %s before any other check, storing nothing and writing no file',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const videos = await withVideos(clock);
      const before = await bothOf(w.first, w.second);
      freeSpaceWillBe(0);

      const response = await check(videos, idOf(w), w.bo.cookie, {
        bytes: 524_288_001,
        contentType: 'image/png',
      });

      await expectRefused(response, 404, 'not_found');
      await expectNothingTaken(w, videos, before);
      // The route serves the same caller an exercise of their own: the refusal is the route's.
      freeSpaceWillBe(plenty);
      expect((await check(videos, w.plain.id, w.bo.cookie)).status).toBe(204);
    },
  );

  it.each([
    ['the creator', 'bo'],
    ['the owner', 'owner'],
    ['a colleague who did not create it', 'cas'],
  ] as const)(
    'answers %s conflict for an archived exercise, before whether they may change it',
    async (_who, callerOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const videos = await withVideos(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(await check(videos, w.archived.id, w[callerOf].cookie), 409, 'conflict');

      await expectNothingTaken(w, videos, before);
      expect(linesBesideRequests(videos.routes)).toEqual([]);
    },
  );

  it.each(['image/png', 'text/plain', 'video'])(
    'answers the content type %j not_allowed, storing nothing and writing no file',
    async (contentType) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const videos = await withVideos(clock);
      const before = await bothOf(w.first, w.second);

      const response = await check(videos, w.plain.id, w.bo.cookie, { ...video, contentType });

      await expectRefused(response, 403, 'not_allowed');
      await expectNothingTaken(w, videos, before);
    },
  );

  it('answers 524,288,001 bytes video_too_large, storing nothing and writing no file', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);
    const before = await bothOf(w.first, w.second);

    const response = await check(videos, w.plain.id, w.bo.cookie, {
      ...video,
      bytes: 524_288_001,
    });

    await expectRefused(response, 413, 'video_too_large');
    await expectNothingTaken(w, videos, before);
  });

  it('answers conflict while the queue holds its limit of waiting places, and 204 once one is freed', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);
    const before = await bothOf(w.first, w.second);
    const places = Array.from({ length: waitingLimit }, () => videos.queue.reserve());

    await expectRefused(await check(videos, w.plain.id, w.bo.cookie), 409, 'conflict');

    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(await readdir(videos.dir)).toEqual([]);
    expect(videos.queue.waiting()).toBe(waitingLimit);
    expect(linesBesideRequests(videos.routes)).toEqual([]);
    places[0]?.release();
    expect((await check(videos, w.plain.id, w.bo.cookie)).status).toBe(204);
    expect(videos.queue.waiting()).toBe(waitingLimit - 1);
  });

  it.each([
    ['one byte less than 5 gigabytes', 409, floor + video.bytes - 1],
    ['exactly 5 gigabytes', 204, floor + video.bytes],
  ] as const)(
    'with the free space the upload would leave %s, answers %i, logging one line for a refusal',
    async (_what, status, freeBytes) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const videos = await withVideos(clock);
      const before = await bothOf(w.first, w.second);
      freeSpaceWillBe(freeBytes);

      const response = await check(videos, w.plain.id, w.bo.cookie);

      expect(response.status).toBe(status);
      await expectNothingTaken(w, videos, before);
      expect(linesBesideRequests(videos.routes)).toEqual(
        status === 204
          ? []
          : [
              {
                event: 'upload refused for want of disk space',
                requestId: response.headers.get('X-Request-Id'),
                exerciseId: w.plain.id,
                bytes: video.bytes,
                freeBytes,
              },
            ],
      );
    },
  );

  it.each<[string, unknown]>([
    ['a body that is not JSON', 'not json'],
    ['no size', { contentType: 'video/mp4' }],
    ['no content type', { bytes: video.bytes }],
    ['a size of 0', { ...video, bytes: 0 }],
    ['a size that is not whole', { ...video, bytes: 1.5 }],
    ['a field beyond the two', { ...video, videoId: randomUUID() }],
  ])('answers invalid_input for %s, storing nothing and writing no file', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(await check(videos, w.plain.id, w.bo.cookie, body), 400, 'invalid_input');

    await expectNothingTaken(w, videos, before);
  });

  it('answers not_allowed for a client who sends a body that is not valid: the access check comes before the body', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videos = await withVideos(clock);

    await expectRefused(
      await check(videos, w.plain.id, w.client.cookie, { bytes: 0 }),
      403,
      'not_allowed',
    );
  });
});
