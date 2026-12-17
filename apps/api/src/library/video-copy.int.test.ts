import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  exerciseCreateResponseSchema,
  exerciseResponseSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRow } from '../../test-support/databases.ts';
import { makeExercise, twoOrganisations } from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { plantVideo, uploadedVideoIdOf, videoDirectory } from '../../test-support/video-files.ts';
import { createVideoStore, type VideoStore } from './video-store.ts';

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

/**
 * The app on a real video store on a temporary directory; `adapt` may give some of the store's
 * functions a stand-in, every other call going to the real store.
 */
async function withVideos(clock: TestClock, adapt: (store: VideoStore) => VideoStore = (s) => s) {
  const dir = await videoDirectory();
  const routes = await appWithRecordingMailer(clock, {
    videoStore: adapt(createVideoStore(dir)),
  });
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
  } catch {
    return [];
  }
}

/** The lines the app logged beside the request log's own, which every request writes. */
const linesBesideRequests = (routes: Routes) =>
  routes.capture.entries.filter((entry) => !('durationMs' in entry));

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

  // Stand-in: the store's `freeBytes`, the free space a test cannot make the real disk have; every
  // other call of the store goes to the real one.
  it.each([
    ['one byte less than 5 gigabytes', floor + plantedBytes - 1, false],
    ['exactly 5 gigabytes', floor + plantedBytes, true],
  ] as const)(
    'with the free space the copy would leave %s, copies the video only when that is at least 5 gigabytes',
    async (_what, freeBytes, copies) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock, (store) => ({
        ...store,
        freeBytes: async () => freeBytes,
      }));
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
        error: 'Error',
        code: 'EEXIST',
      },
    ]);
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

/**
 * A store whose `copy` makes the real copy, records where it was asked to copy, and then has
 * `afterCopy` act on the copy: the stand-in a test needs to make the insert, or the removal of the
 * copy, fail after a copy that succeeded. Every other call goes to the real store.
 */
function recordingCopies(
  copies: { organisation: unknown; from: string; to: string }[],
  afterCopy: (to: string) => Promise<void>,
) {
  return (store: VideoStore): VideoStore => ({
    ...store,
    async copy(organisation, from, to) {
      await store.copy(organisation, from, to);
      copies.push({ organisation, from, to });
      await afterCopy(to);
    },
  });
}

describe('POST /api/exercises when the insert fails after a copy', () => {
  it("removes the copy's file, answers an unexpected error and stores nothing", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const copies: { organisation: unknown; from: string; to: string }[] = [];
    let copiedFile = '';
    const { dir, routes } = await withVideos(
      clock,
      recordingCopies(copies, async (to) => {
        copiedFile = (await stat(join(dir, w.first.id, `${to}.mp4`))).isFile() ? to : '';
        // A row of the other organisation holding the copy's id, committed before the insert:
        // the table refuses the insert, which `video_id` being unique across organisations does.
        await makeExercise(w.elsewhere.account, {
          name: 'Botsing',
          videoId: to,
          videoState: 'ready',
          videoUploadedAt: uploadedAt,
        });
      }),
    );
    const source = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
    const before = await bothOf(w.first, w.second);

    const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

    expect(response.status).toBe(500);
    expect(errorEnvelopeSchema.parse(await response.json()).error.code).toBe('unexpected');
    expect(copies).toEqual([
      {
        organisation: expect.anything(),
        from: uploadedVideoIdOf(w.ready),
        to: expect.stringMatching(uuidPattern),
      },
    ]);
    expect(copiedFile).toBe(copies[0]?.to);
    expect(await namesIn(join(dir, w.first.id))).toEqual([source]);
    const after = await bothOf(w.first, w.second);
    expect(after.first).toEqual(before.first);
  });

  it('logs a removal of the copy that fails, by ids, class and code, and still answers the unexpected error', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const copies: { organisation: unknown; from: string; to: string }[] = [];
    const { dir, routes } = await withVideos(
      clock,
      recordingCopies(copies, async (to) => {
        // A folder in place of the copy's file: the store's removal of a file fails on it.
        const file = join(dir, w.first.id, `${to}.mp4`);
        await rm(file);
        await mkdir(file);
        await makeExercise(w.elsewhere.account, {
          name: 'Botsing',
          videoId: to,
          videoState: 'ready',
          videoUploadedAt: uploadedAt,
        });
      }),
    );
    await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));

    const response = await createCopyOf(routes, w.cas.cookie, w.ready.id);

    expect(response.status).toBe(500);
    expect(linesBesideRequests(routes)).toContainEqual({
      event: 'video file not removed',
      requestId: response.headers.get('X-Request-Id'),
      exerciseId: w.ready.id,
      videoId: copies[0]?.to,
      error: 'SystemError',
      code: 'ERR_FS_EISDIR',
    });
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
