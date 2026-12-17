import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  exerciseListResponseSchema,
  exerciseResponseSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRow,
  refusedInAFailedTransaction,
  untilALockIsAwaited,
  workerAppPool,
  workerDatabase,
} from '../../test-support/databases.ts';
import { fromOwnApp, testDependencies, testSettings } from '../../test-support/dependencies.ts';
import { type Exercise, makeExercise, twoOrganisations } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
} from '../../test-support/route-tests.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { plantVideo, uploadedVideoIdOf, videoDirectory } from '../../test-support/video-files.ts';
import { authorise, type ExerciseChangeScope } from '../access/authorise.ts';
import { createIdentity } from '../db/identity.ts';
import { ConflictError } from '../errors.ts';
import { createApp } from '../http/create-app.ts';
import { defineRoutes } from '../http/routes.ts';
import { exercisesRoutes } from './exercises.routes.ts';
import {
  acceptUpload,
  finishUpload,
  open,
  removeVideo,
  setVideoLink,
} from './exercises.service.ts';
import { createVideoStore } from './video-store.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-16T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const minute = 60_000;
const preparation = 15 * minute;
const day = 24 * 60 * minute;

const noLink = { video_site: null, video_ref: null, video_key: null };
const noUpload = { video_id: null, video_state: null, video_uploaded_at: null };
const youtubeColumns = { video_site: 'youtube', video_ref: 'M7lc1UVf-VE', video_key: null };

/** The time `ms` milliseconds after `moment`. */
const after = (ms: number): Date => new Date(moment.getTime() + ms);

/**
 * Two organisations. In the first: Bo, a practitioner, with an exercise without a video, one with
 * a link, one each whose uploaded video is being prepared, ready and failed — each uploaded at
 * `moment` — and an archived one whose video is ready; the owner. In the second: a practitioner
 * with an exercise whose video is being prepared since `moment`.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const owner = await signInAs(first, 'owner', { clock, account: { name: 'Olga Eigenaar' } });
  const uploadOf = (videoState: 'being_prepared' | 'ready' | 'failed') => ({
    videoId: randomUUID(),
    videoState,
    videoUploadedAt: moment,
  });
  const plain = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const linked = await makeExercise(bo.account, {
    name: 'Brug',
    videoSite: 'youtube',
    videoRef: 'dQw4w9WgXcQ',
  });
  const preparing = await makeExercise(bo.account, {
    name: 'Opdrukken',
    instructions: 'Handen onder de schouders.',
    ...uploadOf('being_prepared'),
  });
  const ready = await makeExercise(bo.account, { name: 'Hielheffen', ...uploadOf('ready') });
  const failed = await makeExercise(bo.account, { name: 'Uitvalspas', ...uploadOf('failed') });
  const archived = await makeExercise(bo.account, {
    name: 'Plank',
    archivedAt,
    ...uploadOf('ready'),
  });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    account: { name: 'Els Elders' },
  });
  const elsewherePreparing = await makeExercise(elsewhere.account, {
    name: 'Opstappen',
    ...uploadOf('being_prepared'),
  });
  return {
    first,
    second,
    bo,
    owner,
    plain,
    linked,
    preparing,
    ready,
    failed,
    archived,
    elsewhere,
    elsewherePreparing,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

type State = Awaited<ReturnType<typeof bothOf>>;

/** `state` with the first organisation's exercise `id` given `fields`, and nothing else changed. */
function withExercise(state: State, id: string, fields: Record<string, unknown>): State {
  return {
    ...state,
    first: {
      ...state.first,
      exercises: state.first.exercises.map((row) => (row.id === id ? { ...row, ...fields } : row)),
    },
  };
}

const scopeOf = (who: SignedIn, exercise: Exercise): ExerciseChangeScope =>
  authorise.exerciseChange(actorOf(who), exercise);

/** `acceptUpload` of `videoId` for Bo's exercise, uploaded at `moment`, in its own transaction. */
const accept = (w: World, exercise: Exercise, videoId: string) =>
  inOrganisation(w.first, (ctx) =>
    acceptUpload(ctx, scopeOf(w.bo, exercise), { videoId, uploadedAt: moment }),
  );

/** `finishUpload` for the exercise's video — or `videoId` — in the organisation's context. */
const finish = (
  organisation: { readonly id: string },
  exercise: Exercise,
  outcome: 'ready' | 'failed',
  now: Date,
  videoId: string = uploadedVideoIdOf(exercise),
) =>
  inOrganisation(organisation, (ctx) =>
    finishUpload(ctx, { exerciseId: exercise.id, videoId, outcome, now }),
  );

type Routes = Awaited<ReturnType<typeof appWithRecordingMailer>>;

const exerciseOf = (id: string): string => `/api/exercises/${id}`;

/** The video of the exercise `id` as the caller of `cookie` opens it. */
async function openedVideo(routes: Routes, id: string, cookie: string) {
  const response = await routes.call('GET', exerciseOf(id), cookie);
  expect(response.status).toBe(200);
  return exerciseResponseSchema.parse(await response.json()).video;
}

/** The kind of video the list shows for the exercise `id`, archived or not. */
async function listedVideo(routes: Routes, id: string, cookie: string) {
  const entries = [];
  for (const filter of ['all', 'archived']) {
    const response = await routes.call('GET', `/api/exercises?filter=${filter}`, cookie);
    entries.push(...exerciseListResponseSchema.parse(await response.json()).exercises);
  }
  return entries.find((entry) => entry.id === id)?.video;
}

/**
 * Accepts the upload `videoId` for the scope's exercise in a transaction it holds open, starts
 * `send`, waits until `send` waits for a lock — or has settled, which `waited` then says — and
 * commits the acceptance; answers what the acceptance and `send` answered.
 */
async function whileAnUploadIsAccepted<T>(
  organisation: { readonly id: string },
  scope: ExerciseChangeScope,
  videoId: string,
  send: () => Promise<T>,
): Promise<{ accepted: string | null; sent: T; waited: boolean }> {
  let commit = () => {};
  const committing = new Promise<void>((resolve) => {
    commit = resolve;
  });
  let hold = () => {};
  const held = new Promise<void>((resolve) => {
    hold = resolve;
  });
  const accepting = inOrganisation(organisation, async (ctx) => {
    const letGo = await acceptUpload(ctx, scope, { videoId, uploadedAt: moment });
    hold();
    await committing;
    return letGo;
  });
  await Promise.race([held, accepting]);
  let settled = false;
  const sending = send().finally(() => {
    settled = true;
  });
  // A send that fails is reported where it is awaited below, not as an unhandled rejection.
  sending.catch(() => {});
  await untilALockIsAwaited(() => settled);
  const waited = !settled;
  commit();
  return { accepted: await accepting, sent: await sending, waited };
}

describe('the state of an uploaded video', () => {
  it('opens a video being prepared as being_prepared up to 15 minutes after its upload and as failed from then on, and stays failed when its conversion ends later; the list shows an upload throughout', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await appWithRecordingMailer(clock);

    expect(await openedVideo(routes, w.preparing.id, w.bo.cookie)).toEqual({
      kind: 'upload',
      state: 'being_prepared',
    });
    clock.advance(preparation);
    expect(await openedVideo(routes, w.preparing.id, w.bo.cookie)).toEqual({
      kind: 'upload',
      state: 'being_prepared',
    });
    expect(await listedVideo(routes, w.preparing.id, w.bo.cookie)).toBe('upload');

    clock.advance(1);
    expect(await openedVideo(routes, w.preparing.id, w.bo.cookie)).toEqual({
      kind: 'upload',
      state: 'failed',
    });
    expect(await listedVideo(routes, w.preparing.id, w.bo.cookie)).toBe('upload');

    expect(await finish(w.first, w.preparing, 'ready', clock.now())).toBe(false);
    clock.advance(day);
    expect(await openedVideo(routes, w.preparing.id, w.bo.cookie)).toEqual({
      kind: 'upload',
      state: 'failed',
    });
  });

  it.each(['ready', 'failed', 'archived'] as const)(
    "opens the %s exercise's uploaded video with its stored state a day after its upload, for the creator and the owner, and lists it as an upload",
    async (targetOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await appWithRecordingMailer(clock);
      const exercise = w[targetOf];
      clock.advance(day);

      for (const cookie of [w.bo.cookie, w.owner.cookie]) {
        expect(await openedVideo(routes, exercise.id, cookie)).toEqual({
          kind: 'upload',
          state: exercise.videoState,
        });
        expect(await listedVideo(routes, exercise.id, cookie)).toBe('upload');
      }
    },
  );
});

describe('finishUpload', () => {
  it.each(['ready', 'failed'] as const)(
    'marks a video being prepared %s up to 15 minutes after its upload, changes nothing else of the exercise or any other, and answers true',
    async (outcome) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await appWithRecordingMailer(clock);
      const before = await bothOf(w.first, w.second);

      expect(await finish(w.first, w.preparing, outcome, after(preparation))).toBe(true);

      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, w.preparing.id, { video_state: outcome }),
      );
      clock.advance(preparation);
      expect(await openedVideo(routes, w.preparing.id, w.bo.cookie)).toEqual({
        kind: 'upload',
        state: outcome,
      });
    },
  );

  it.each(['ready', 'failed'] as const)(
    'changes nothing and answers false for %s 1 ms more than 15 minutes after the upload',
    async (outcome) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const before = await bothOf(w.first, w.second);

      expect(await finish(w.first, w.preparing, outcome, after(preparation + 1))).toBe(false);

      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each<[string, (w: World) => Promise<unknown>]>([
    ['replaced by another upload', (w) => accept(w, w.preparing, randomUUID())],
    [
      'replaced by a link',
      (w) =>
        inOrganisation(w.first, (ctx) =>
          setVideoLink(ctx, scopeOf(w.bo, w.preparing), { site: 'youtube', ref: 'M7lc1UVf-VE' }),
        ),
    ],
    [
      'removed',
      (w) => inOrganisation(w.first, (ctx) => removeVideo(ctx, scopeOf(w.bo, w.preparing))),
    ],
  ])(
    'changes nothing and answers false, either outcome, for a video %s while it was being prepared',
    async (_what, replace) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await replace(w);
      const before = await bothOf(w.first, w.second);

      for (const outcome of ['ready', 'failed'] as const) {
        expect(await finish(w.first, w.preparing, outcome, after(minute))).toBe(false);
      }

      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it('changes nothing and answers false for a video that is ready or failed already', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const before = await bothOf(w.first, w.second);

    expect(await finish(w.first, w.ready, 'failed', after(minute))).toBe(false);
    expect(await finish(w.first, w.failed, 'ready', after(minute))).toBe(false);

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("changes nothing and answers false for an exercise named with another exercise's video being prepared", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const before = await bothOf(w.first, w.second);

    for (const outcome of ['ready', 'failed'] as const) {
      expect(
        await finish(w.first, w.plain, outcome, after(minute), uploadedVideoIdOf(w.preparing)),
      ).toBe(false);
    }

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each<[string, (w: World) => { exerciseId: string; videoId: string }]>([
    [
      'an exercise id in capitals',
      (w) => ({
        exerciseId: w.preparing.id.toUpperCase(),
        videoId: uploadedVideoIdOf(w.preparing),
      }),
    ],
    [
      'a video id in capitals',
      (w) => ({
        exerciseId: w.preparing.id,
        videoId: uploadedVideoIdOf(w.preparing).toUpperCase(),
      }),
    ],
    [
      'an exercise id that is no id',
      (w) => ({ exerciseId: 'oefening', videoId: uploadedVideoIdOf(w.preparing) }),
    ],
    ['a video id that is no id', (w) => ({ exerciseId: w.preparing.id, videoId: 'video' })],
  ])(
    'answers false for %s before any query, throwing nothing and changing nothing',
    async (_what, idsOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const before = await bothOf(w.first, w.second);
      const answers: boolean[] = [];

      // In a transaction that has failed already, any query would throw.
      const thrown = await refusedInAFailedTransaction(w.first, async (ctx) => {
        answers.push(
          await finishUpload(ctx, { ...idsOf(w), outcome: 'ready', now: after(minute) }),
        );
      });

      expect(thrown).toBeUndefined();
      expect(answers).toEqual([false]);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it("changes nothing of the second organisation's video from the first's context, and answers false", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const before = await bothOf(w.first, w.second);

    expect(await finish(w.first, w.elsewherePreparing, 'ready', after(minute))).toBe(false);

    expect(await bothOf(w.first, w.second)).toEqual(before);
    expect(await finish(w.second, w.elsewherePreparing, 'ready', after(minute))).toBe(true);
  });
});

describe('acceptUpload', () => {
  it.each([
    ['no video', 'plain', false],
    ['a link, which it clears', 'linked', false],
    ['a video being prepared', 'preparing', true],
    ['a ready video', 'ready', true],
    ['a failed video', 'failed', true],
  ] as const)(
    'stores the upload as being prepared since the time given in place of %s, changes nothing else, and answers the uploaded video it replaced',
    async (_what, targetOf, replacesAnUpload) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const target = w[targetOf];
      const videoId = randomUUID();
      const uploadedAt = after(5 * minute);
      const before = await bothOf(w.first, w.second);

      const replaced = await inOrganisation(w.first, (ctx) =>
        acceptUpload(ctx, scopeOf(w.bo, target), { videoId, uploadedAt }),
      );

      expect(replaced).toBe(replacesAnUpload ? uploadedVideoIdOf(target) : null);
      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, target.id, {
          ...noLink,
          video_id: videoId,
          video_state: 'being_prepared',
          video_uploaded_at: uploadedAt,
        }),
      );
    },
  );

  it("stores the owner's upload on a colleague's exercise and keeps the colleague its creator", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const videoId = randomUUID();

    await inOrganisation(w.first, (ctx) =>
      acceptUpload(ctx, scopeOf(w.owner, w.plain), { videoId, uploadedAt: moment }),
    );

    expect(await ownerRow('exercises', w.plain.id)).toMatchObject({
      video_id: videoId,
      created_by: w.bo.account.id,
    });
  });

  it('answers conflict for an archived exercise and changes nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const before = await bothOf(w.first, w.second);

    await expect(accept(w, w.archived, randomUUID())).rejects.toThrow(ConflictError);

    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('runs two acceptances for one exercise one after the other: the second waits for the first, then answers its video', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const firstId = randomUUID();
    const secondId = randomUUID();

    const { accepted, sent, waited } = await whileAnUploadIsAccepted(
      w.first,
      scopeOf(w.bo, w.ready),
      firstId,
      () => accept(w, w.ready, secondId),
    );

    expect(waited).toBe(true);
    expect(accepted).toBe(uploadedVideoIdOf(w.ready));
    expect(sent).toBe(firstId);
    expect(await ownerRow('exercises', w.ready.id)).toMatchObject({
      video_id: secondId,
      video_state: 'being_prepared',
    });
  });
});

describe('while its video is being prepared', () => {
  it('an exercise can be read, changed, marked and archived, and its video stays as it was', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await appWithRecordingMailer(clock);
    const before = await ownerRow('exercises', w.preparing.id);
    clock.advance(minute);
    const changed = {
      name: 'Opdrukken op de knieën',
      measure: 'seconds',
      instructions: 'Rug recht.',
    } as const;

    expect(await openedVideo(routes, w.preparing.id, w.bo.cookie)).toEqual({
      kind: 'upload',
      state: 'being_prepared',
    });
    const answers = [
      await routes.call('PUT', exerciseOf(w.preparing.id), w.bo.cookie, changed),
      await routes.call('PUT', `${exerciseOf(w.preparing.id)}/favourite`, w.bo.cookie),
      await routes.call('POST', `${exerciseOf(w.preparing.id)}/archive`, w.bo.cookie),
    ];

    expect(answers.map(({ status }) => status)).toEqual([204, 204, 204]);
    expect(await ownerRow('exercises', w.preparing.id)).toEqual({
      ...before,
      ...changed,
      archived_at: after(minute),
    });
    const response = await routes.call('GET', exerciseOf(w.preparing.id), w.bo.cookie);
    expect(exerciseResponseSchema.parse(await response.json())).toMatchObject({
      ...changed,
      archived: true,
      favourite: true,
      video: { kind: 'upload', state: 'being_prepared' },
    });
  });
});

const setLink = {
  method: 'PUT',
  route: '/api/exercises/:exerciseId/video-link',
  pathOf: (id: string) => `${exerciseOf(id)}/video-link`,
  body: { address: 'https://www.youtube.com/watch?v=M7lc1UVf-VE' },
  effect: youtubeColumns,
} as const;

const removeLink = {
  method: 'DELETE',
  route: '/api/exercises/:exerciseId/video',
  pathOf: (id: string) => `${exerciseOf(id)}/video`,
  body: undefined,
  effect: noLink,
} as const;

describe('a link set or a video removed while an upload is accepted', () => {
  it.each([setLink, removeLink])(
    '$method $route waits for the acceptance that holds the exercise, then lets go of the video it accepted and removes that file, not the one the acceptance replaced',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const dir = await videoDirectory();
      const routes = await appWithRecordingMailer(clock, {
        videoParts: { store: createVideoStore(dir) },
      });
      const acceptedId = randomUUID();
      const replacedFile = await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.ready));
      await plantVideo(dir, w.first.id, acceptedId);

      const { accepted, sent, waited } = await whileAnUploadIsAccepted(
        w.first,
        scopeOf(w.bo, w.ready),
        acceptedId,
        async () => routes.call(route.method, route.pathOf(w.ready.id), w.bo.cookie, route.body),
      );

      expect(waited).toBe(true);
      expect(accepted).toBe(uploadedVideoIdOf(w.ready));
      expect(sent.status).toBe(204);
      // The file the acceptance replaced is its caller's to remove.
      expect(await readdir(join(dir, w.first.id))).toEqual([replacedFile]);
      expect(await ownerRow('exercises', w.ready.id)).toMatchObject({
        ...route.effect,
        ...noUpload,
      });
    },
  );
});

describe('a clash on exercises_video_id_unique', () => {
  it("answers an unexpected error through the central handler, with nothing of the constraint's detail in the answer or the log, and changes nothing", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const capture = captureLog();
    // Another organisation's video id, which no server-made id can be: only a server fault could
    // hand acceptUpload one.
    const taken = uploadedVideoIdOf(w.elsewherePreparing);
    const clashing = defineRoutes().full(
      'PUT',
      '/forced-clash/:exerciseId',
      async (c, { db, clock: routeClock }, actor) => {
        await db.inOrganisation(actor, async (ctx) => {
          const exercise = await open(
            ctx,
            authorise.practitioner(actor),
            c.req.param('exerciseId') ?? '',
          );
          await acceptUpload(ctx, authorise.exerciseChange(actor, exercise), {
            videoId: taken,
            uploadedAt: routeClock.now(),
          });
        });
        return c.body(null, 204);
      },
    );
    const { videoParts, ...deps } = testDependencies({
      config: testSettings,
      db: workerDatabase(),
      log: capture.log,
      clock,
      identity: createIdentity(workerAppPool()),
    });
    const { app } = createApp({
      ...deps,
      routeSets: [exercisesRoutes(videoParts), clashing],
    });
    const before = await bothOf(w.first, w.second);

    const response = await app.request(`/api/forced-clash/${w.plain.id}`, {
      method: 'PUT',
      headers: { ...fromOwnApp, Cookie: w.bo.cookie },
      body: '{}',
    });

    expect(response.status).toBe(500);
    const text = await response.text();
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe('unexpected');
    // The refusal was the unique index's: PostgreSQL's code for a unique violation.
    expect(capture.entries).toContainEqual({
      requestId: response.headers.get('X-Request-Id'),
      error: 'DrizzleQueryError',
      code: '23505',
    });
    const logged = JSON.stringify(capture.entries);
    for (const shown of [text, logged]) {
      for (const detail of ['exercises_video_id_unique', 'already exists', 'video_id', taken]) {
        expect(shown).not.toContain(detail);
      }
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});
