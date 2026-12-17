import { randomUUID } from 'node:crypto';
import type { PathLike } from 'node:fs';
import { readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import {
  errorEnvelopeSchema,
  exerciseCreateResponseSchema,
  exerciseResponseSchema,
} from '@herstelcoach/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRow } from '../../test-support/databases.ts';
import { makeExercise, twoOrganisations } from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  linesBesideRequests,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { plantVideo, uploadedVideoIdOf, videoDirectory } from '../../test-support/video-files.ts';
import { errorCode } from '../log.ts';
import { createVideoStore } from './video-store.ts';

// Node's randomUUID, statfs and rm, each through a spy that calls Node's own unless a test stands
// in for one answer: the copy's id a row already holds, the free space a test cannot give the
// real disk, and a removal that fails.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, statfs: vi.fn(actual.statfs), rm: vi.fn(actual.rm) };
});

const actualCrypto = await vi.importActual<typeof import('node:crypto')>('node:crypto');
const actualFs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');

afterEach(() => {
  // Drops a stand-in a test set; each spy calls Node's own again.
  vi.mocked(randomUUID).mockReset();
  vi.mocked(statfs).mockReset();
  vi.mocked(rm).mockReset();
});

/**
 * Stands in for the copy's id: the request's id is the first `randomUUID` of a request, the copy's
 * the second, which answers `taken`; every other call is Node's own.
 */
function copyIdWillBe(taken: string): void {
  vi.mocked(randomUUID)
    .mockImplementationOnce(actualCrypto.randomUUID)
    .mockReturnValueOnce(taken as ReturnType<typeof randomUUID>);
}

/** Stands in for the free space `statfs` reads: `freeBytes`, every other field Node's own. */
function freeSpaceWillBe(freeBytes: number): void {
  vi.mocked(statfs).mockImplementation((async (path: PathLike) => ({
    ...(await actualFs.statfs(path)),
    bavail: freeBytes,
    bsize: 1,
  })) as typeof statfs);
}

/**
 * Makes the first `rm` of a path `matches` accepts fail as a removal without permission does;
 * every other call is Node's own.
 */
function removalFails(matches: (path: string) => boolean): void {
  let failed = false;
  vi.mocked(rm).mockImplementation(async (path, options) => {
    if (!failed && matches(String(path))) {
      failed = true;
      throw Object.assign(new Error('Permission denied.'), { code: 'EACCES' });
    }
    return actualFs.rm(path, options);
  });
}

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-17T09:00:00.000Z');
const uploadedAt = new Date('2026-12-17T08:50:00.000Z');
const minute = 60_000;

const noLink = { video_site: null, video_ref: null, video_key: null };
const noUpload = { video_id: null, video_state: null, video_uploaded_at: null };
const noVideo = { ...noLink, ...noUpload };

const newExercise = { name: 'Zijplank', measure: 'seconds', instructions: '' } as const;

// The bytes `plantVideo` writes: the size the store reads for a copy's room.
const plantedBytes = Buffer.byteLength('not a real video');
const floor = 5 * 1024 ** 3;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Two organisations. In the first: Bo, a practitioner, with an exercise whose uploaded video is
 * ready, one being prepared since 10 minutes before `moment`, one being prepared since 20 minutes
 * before it — read as failed — and one whose video failed; Cas, a colleague who made nothing. In
 * the second: a practitioner with an exercise whose uploaded video is ready.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const cas = await signInAs(first, 'practitioner', { clock, account: { name: 'Cas Collega' } });
  const uploadOf = (
    videoState: 'being_prepared' | 'ready' | 'failed',
    videoUploadedAt = uploadedAt,
  ) => ({ videoId: randomUUID(), videoState, videoUploadedAt });
  const ready = await makeExercise(bo.account, { name: 'Hielheffen', ...uploadOf('ready') });
  const preparing = await makeExercise(bo.account, {
    name: 'Opdrukken',
    ...uploadOf('being_prepared'),
  });
  const overdue = await makeExercise(bo.account, {
    name: 'Brug',
    ...uploadOf('being_prepared', new Date(moment.getTime() - 20 * minute)),
  });
  const failed = await makeExercise(bo.account, { name: 'Uitvalspas', ...uploadOf('failed') });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    account: { name: 'Els Elders' },
  });
  const elsewhereReady = await makeExercise(elsewhere.account, {
    name: 'Opstappen',
    ...uploadOf('ready'),
  });
  return { first, second, bo, cas, ready, preparing, overdue, failed, elsewhere, elsewhereReady };
}

type World = Awaited<ReturnType<typeof practice>>;

/** The app on a real video store on a temporary directory. */
async function withVideos(clock: TestClock) {
  const dir = await videoDirectory();
  const routes = await appWithRecordingMailer(clock, { videoStore: createVideoStore(dir) });
  return { dir, routes };
}

type Routes = Awaited<ReturnType<typeof withVideos>>['routes'];

const createCopyOf = (routes: Routes, cookie: string, videoOf: string) =>
  routes.call('POST', '/api/exercises', cookie, { ...newExercise, videoOf });

/** The new exercise's id and `videoCopied` from a 201 answer. */
async function created(response: Response) {
  expect(response.status).toBe(201);
  return exerciseCreateResponseSchema.parse(await response.json());
}

/** The names in the folder at `path`; none when there is no folder. */
async function namesIn(path: string): Promise<string[]> {
  try {
    return (await readdir(path)).sort();
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

type State = Awaited<ReturnType<typeof bothOf>>;

/** `state` without the first organisation's exercise `id`. */
function without(state: State, id: string): State {
  return {
    ...state,
    first: { ...state.first, exercises: state.first.exercises.filter((row) => row.id !== id) },
  };
}

describe('POST /api/exercises copying an uploaded video', () => {
  it("copies a ready video's file under a new video id into the caller's organisation, stores the new exercise with it ready, and answers videoCopied true; the two files are separate", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
    const elsewhere = await plantVideo(dir, w.second.id, uploadedVideoIdOf(w.elsewhereReady));
    const before = await bothOf(w.first, w.second);

    const { id, videoCopied } = await created(await createCopyOf(routes, w.cas.cookie, w.ready.id));

    expect(videoCopied).toBe(true);
    const row = await ownerRow('exercises', id);
    expect(row).toMatchObject({
      ...noLink,
      name: 'Zijplank',
      created_by: w.cas.account.id,
      organisation_id: w.first.id,
      video_state: 'ready',
      video_uploaded_at: moment,
    });
    const copyId = String(row?.video_id);
    expect(copyId).toMatch(uuidPattern);
    expect(copyId).not.toBe(uploadedVideoIdOf(w.ready));
    const copy = `${copyId}.mp4`;
    expect(await namesIn(join(dir, w.first.id))).toEqual([source, copy].sort());
    expect(await namesIn(join(dir, w.second.id))).toEqual([elsewhere]);
    expect(await namesIn(join(dir, 'incoming'))).toEqual([]);
    const [original, copied] = await Promise.all([
      stat(join(dir, w.first.id, source)),
      stat(join(dir, w.first.id, copy)),
    ]);
    expect(copied.ino).not.toBe(original.ino);
    expect(await readFile(join(dir, w.first.id, copy), 'utf8')).toBe('not a real video');
    expect(without(await bothOf(w.first, w.second), id)).toEqual(before);
    const opened = await routes.call('GET', `/api/exercises/${id}`, w.cas.cookie);
    expect(exerciseResponseSchema.parse(await opened.json()).video).toEqual({
      kind: 'upload',
      state: 'ready',
    });
    expect(linesBesideRequests(routes)).toEqual([]);
  });

  it('gives each of two copies of one video a video id and a file of its own', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));

    const ids = [
      (await created(await createCopyOf(routes, w.cas.cookie, w.ready.id))).id,
      (await created(await createCopyOf(routes, w.bo.cookie, w.ready.id))).id,
    ];

    const copyIds = await Promise.all(
      ids.map(async (id) => String((await ownerRow('exercises', id))?.video_id)),
    );
    expect(new Set([...copyIds, uploadedVideoIdOf(w.ready)]).size).toBe(3);
    expect(await namesIn(join(dir, w.first.id))).toEqual(
      [source, ...copyIds.map((id) => `${id}.mp4`)].sort(),
    );
  });

  it.each([
    ['being prepared', 'preparing'],
    ['being prepared for more than 15 minutes, read as failed', 'overdue'],
    ['failed', 'failed'],
  ] as const)(
    'stores the new exercise without a video and answers videoCopied false for a video %s, copying no file',
    async (_what, originalOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock);
      // A file by the video's name, so only the video's state keeps it from being copied.
      const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w[originalOf]));

      const { id, videoCopied } = await created(
        await createCopyOf(routes, w.cas.cookie, w[originalOf].id),
      );

      expect(videoCopied).toBe(false);
      expect(await ownerRow('exercises', id)).toMatchObject(noVideo);
      expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
      expect(await namesIn(join(dir, 'incoming'))).toEqual([]);
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );

  it('stores the new exercise without a video and answers videoCopied false when the ready video has no file, and logs it by ids', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);

    const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

    const { id, videoCopied } = await created(response);
    expect(videoCopied).toBe(false);
    expect(await ownerRow('exercises', id)).toMatchObject(noVideo);
    expect(await namesIn(join(dir, w.first.id))).toEqual([]);
    expect(await namesIn(join(dir, 'incoming'))).toEqual([]);
    expect(linesBesideRequests(routes)).toEqual([
      {
        event: 'video not copied',
        requestId: response.headers.get('X-Request-Id'),
        reason: 'no_file',
        exerciseId: w.ready.id,
        videoId: uploadedVideoIdOf(w.ready),
      },
    ]);
  });

  it.each([
    ['one byte less than 5 gigabytes', floor + plantedBytes - 1, false],
    ['exactly 5 gigabytes', floor + plantedBytes, true],
  ] as const)(
    'with the free space the copy would leave %s, copies the video only when that is at least 5 gigabytes',
    async (_what, freeBytes, copies) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock);
      freeSpaceWillBe(freeBytes);
      const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));

      const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

      const { id, videoCopied } = await created(response);
      expect(videoCopied).toBe(copies);
      const row = await ownerRow('exercises', id);
      if (copies) {
        expect(row).toMatchObject({ video_state: 'ready' });
        expect(await namesIn(join(dir, w.first.id))).toEqual(
          [source, `${String(row?.video_id)}.mp4`].sort(),
        );
        expect(linesBesideRequests(routes)).toEqual([]);
      } else {
        expect(row).toMatchObject(noVideo);
        expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
        expect(linesBesideRequests(routes)).toEqual([
          {
            event: 'video not copied',
            requestId: response.headers.get('X-Request-Id'),
            reason: 'no_room',
            exerciseId: w.ready.id,
            videoId: uploadedVideoIdOf(w.ready),
          },
        ]);
      }
    },
  );

  it('stores the new exercise without a video and answers videoCopied false when the copy fails, and logs the failure by class and code', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
    // A file where the store makes its folder for a copy in progress: the copy cannot be written.
    await writeFile(join(dir, 'incoming'), 'not a folder');

    const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

    const { id, videoCopied } = await created(response);
    expect(videoCopied).toBe(false);
    expect(await ownerRow('exercises', id)).toMatchObject(noVideo);
    expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
    expect(linesBesideRequests(routes)).toEqual([
      {
        event: 'video not copied',
        requestId: response.headers.get('X-Request-Id'),
        reason: 'failed',
        exerciseId: w.ready.id,
        videoId: uploadedVideoIdOf(w.ready),
        copyId: expect.stringMatching(uuidPattern),
        error: 'Error',
        code: 'EEXIST',
      },
    ]);
  });

  it("removes the file of a copy that fails after it was moved into place, and logs the failure with the copy's id", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
    const taken = randomUUID();
    copyIdWillBe(taken);
    // The copy's own clean-up of its folder in incoming/, after the file was moved into place.
    removalFails((path) => path.startsWith(`${join(dir, 'incoming')}${sep}`));

    const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

    const { id, videoCopied } = await created(response);
    expect(videoCopied).toBe(false);
    expect(await ownerRow('exercises', id)).toMatchObject(noVideo);
    expect(vi.mocked(rm).mock.calls.map(([path]) => path)).toContain(
      join(dir, w.first.id, `${taken}.mp4`),
    );
    expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
    expect(linesBesideRequests(routes)).toEqual([
      {
        event: 'video not copied',
        requestId: response.headers.get('X-Request-Id'),
        reason: 'failed',
        exerciseId: w.ready.id,
        videoId: uploadedVideoIdOf(w.ready),
        copyId: taken,
        error: 'Error',
        code: 'EACCES',
      },
    ]);
  });

  it('answers conflict for an archived exercise with a ready video, copying no file and logging nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    const archived = await makeExercise(w.bo.account, {
      name: 'Plank',
      archivedAt: uploadedAt,
      videoId: randomUUID(),
      videoState: 'ready',
      videoUploadedAt: uploadedAt,
    });
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(archived));
    const before = await bothOf(w.first, w.second);

    await expectRefused(await createCopyOf(routes, w.cas.cookie, archived.id), 409, 'conflict');

    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
    expect(await namesIn(join(dir, 'incoming'))).toEqual([]);
    expect(linesBesideRequests(routes)).toEqual([]);
  });

  it("answers not_found for another organisation's ready video, stores nothing and copies no file", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    const elsewhere = await plantVideo(dir, w.second.id, uploadedVideoIdOf(w.elsewhereReady));
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await createCopyOf(routes, w.cas.cookie, w.elsewhereReady.id),
      404,
      'not_found',
    );

    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(await namesIn(dir)).toEqual([w.second.id]);
    expect(await namesIn(join(dir, w.second.id))).toEqual([elsewhere]);
  });
});

describe('POST /api/exercises when the insert fails after a copy', () => {
  // The copy's id stands in for one another organisation's row holds: the copy lands in the
  // caller's own folder, and the table's unique index refuses the insert.
  it("removes the copy's file, answers an unexpected error and stores nothing", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
    const taken = uploadedVideoIdOf(w.elsewhereReady);
    const elsewhere = await plantVideo(dir, w.second.id, taken);
    const before = await bothOf(w.first, w.second);
    copyIdWillBe(taken);

    const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

    expect(response.status).toBe(500);
    expect(errorEnvelopeSchema.parse(await response.json()).error.code).toBe('unexpected');
    // The refusal was the unique index's: PostgreSQL's code for a unique violation.
    expect(routes.capture.entries).toContainEqual({
      requestId: response.headers.get('X-Request-Id'),
      error: 'DrizzleQueryError',
      code: '23505',
    });
    expect(vi.mocked(rm).mock.calls.map(([path]) => path)).toContain(
      join(dir, w.first.id, `${taken}.mp4`),
    );
    expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
    expect(await namesIn(join(dir, w.second.id))).toEqual([elsewhere]);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("logs a removal of the copy that fails, by the copy's id and the original's, class and code, and still answers the unexpected error", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { dir, routes } = await withVideos(clock);
    await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
    const taken = uploadedVideoIdOf(w.elsewhereReady);
    const copyFile = join(dir, w.first.id, `${taken}.mp4`);
    copyIdWillBe(taken);
    removalFails((path) => path === copyFile);

    const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

    expect(response.status).toBe(500);
    expect((await stat(copyFile)).isFile()).toBe(true);
    expect(linesBesideRequests(routes)).toEqual([
      {
        event: 'video file not removed',
        requestId: response.headers.get('X-Request-Id'),
        copiedFrom: w.ready.id,
        videoId: taken,
        error: 'Error',
        code: 'EACCES',
      },
      {
        requestId: response.headers.get('X-Request-Id'),
        error: 'DrizzleQueryError',
        code: '23505',
      },
    ]);
  });
});

describe('an original and its copy, each changed after the copy', () => {
  /** A copy of `w.ready` made by Bo, with the two files' names. */
  async function copied(w: World, dir: string, routes: Routes) {
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
    const { id } = await created(await createCopyOf(routes, w.bo.cookie, w.ready.id));
    const copy = await ownerRow('exercises', id);
    return { id, copy, source, copyFile: `${String(copy?.video_id)}.mp4` };
  }

  it.each([
    ['removed', 'DELETE', 'video', undefined],
    ['replaced by a link', 'PUT', 'video-link', { address: 'https://youtu.be/dQw4w9WgXcQ' }],
  ] as const)(
    "with the copy's video %s, keeps the original's file and row as they were",
    async (_what, method, path, body) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock);
      const { id, source } = await copied(w, dir, routes);
      const original = await ownerRow('exercises', w.ready.id);

      const response = await routes.call(method, `/api/exercises/${id}/${path}`, w.bo.cookie, body);

      expect(response.status).toBe(204);
      expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
      expect(await ownerRow('exercises', w.ready.id)).toEqual(original);
      expect(await ownerRow('exercises', id)).toMatchObject(noUpload);
    },
  );

  it.each([
    ['removed', 'DELETE', 'video', undefined],
    ['replaced by a link', 'PUT', 'video-link', { address: 'https://youtu.be/dQw4w9WgXcQ' }],
  ] as const)(
    "with the original's video %s, keeps the copy's file and row as they were",
    async (_what, method, path, body) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock);
      const { id, copy, copyFile } = await copied(w, dir, routes);

      const response = await routes.call(
        method,
        `/api/exercises/${w.ready.id}/${path}`,
        w.bo.cookie,
        body,
      );

      expect(response.status).toBe(204);
      expect(await namesIn(join(dir, w.first.id))).toEqual([copyFile]);
      expect(await ownerRow('exercises', id)).toEqual(copy);
      expect(await ownerRow('exercises', w.ready.id)).toMatchObject(noUpload);
    },
  );
});
