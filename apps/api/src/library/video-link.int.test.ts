import { randomUUID } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  exerciseCreateResponseSchema,
  exerciseListResponseSchema,
  exerciseResponseSchema,
  VIDEO_ADDRESS_MAX_LENGTH,
} from '@herstelcoach/shared';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRow, workerAppPool, workerDatabase } from '../../test-support/databases.ts';
import { testDependencies, testSettings } from '../../test-support/dependencies.ts';
import { makeExercise, twoOrganisations } from '../../test-support/factories.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import {
  appWithRecordingMailer,
  bothOf,
  cookieOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  notPractitioners,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';
import { plantVideo, uploadedVideoIdOf, videoDirectory } from '../../test-support/video-files.ts';
import { authorise } from '../access/authorise.ts';
import { createIdentity } from '../db/identity.ts';
import { createApp } from '../http/create-app.ts';
import { defineRoutes } from '../http/routes.ts';
import { exerciseById, updateVideoLink } from './exercises.data.ts';
import { exercisesRoutes } from './exercises.routes.ts';
import { createVideoStore } from './video-store.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-16T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');

const newExercise = { name: 'Zijplank', measure: 'seconds', instructions: '' } as const;

// Addresses a practitioner pastes, with parts beyond the video that are never stored.
const youtubeAddress = 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=42s';
const youtubeColumns = { video_site: 'youtube', video_ref: 'M7lc1UVf-VE', video_key: null };
const unlistedAddress = 'https://vimeo.com/123456789/0a1b2c3d4e?share=copy';
const unlistedColumns = { video_site: 'vimeo', video_ref: '123456789', video_key: '0a1b2c3d4e' };
const publicVimeoAddress = 'https://vimeo.com/24681357';
const publicVimeoColumns = { video_site: 'vimeo', video_ref: '24681357', video_key: null };
const noLink = { video_site: null, video_ref: null, video_key: null };
const noUpload = { video_id: null, video_state: null, video_uploaded_at: null };

// The parts of every link of this file, stored or sent: none may reach a log line.
const linkParts = [
  'dQw4w9WgXcQ',
  'M7lc1UVf-VE',
  '123456789',
  '0a1b2c3d4e',
  '76979871',
  'f00dfeed',
  '24681357',
  '31415926',
];

/** An address `parseVideoAddress` reads as a YouTube video, `length` characters long. */
function addressOfLength(length: number): string {
  const start = 'https://youtu.be/dQw4w9WgXcQ?si=';
  return `${start}${'a'.repeat(length - start.length)}`;
}

/**
 * A spy on `fetch` for the rest of the test. It is a smoke guard over `fetch` only, not over every
 * way out to the network: the guarantee that neither site is contacted is that the routes contain no
 * outbound call; this catches one added through `fetch`.
 */
function watchFetch() {
  const fetches = vi.spyOn(globalThis, 'fetch');
  onTestFinished(() => fetches.mockRestore());
  return fetches;
}

const refusedAddresses = [
  ['an address of another site', 'https://www.dailymotion.com/video/x7tgad0'],
  ['a javascript: address', "javascript:alert('https://youtu.be/dQw4w9WgXcQ')"],
  ['a name that only contains youtube.com', 'https://youtube.com.example.net/watch?v=dQw4w9WgXcQ'],
] as const;

/**
 * Two organisations. In the first: Bo, a practitioner, with an exercise without a video, one with
 * a YouTube link, one with an unlisted Vimeo video's link, one with a public Vimeo video's link, an
 * archived one with a link and one with an uploaded video; Cas, a colleague who made nothing; the owner; a client. In the second: a
 * practitioner with an exercise with a link.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const cas = await signInAs(first, 'practitioner', { clock, account: { name: 'Cas Collega' } });
  const owner = await signInAs(first, 'owner', { clock, account: { name: 'Olga Eigenaar' } });
  const client = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const plain = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const linked = await makeExercise(bo.account, {
    name: 'Brug',
    videoSite: 'youtube',
    videoRef: 'dQw4w9WgXcQ',
  });
  const unlisted = await makeExercise(bo.account, {
    name: 'Hielheffen',
    videoSite: 'vimeo',
    videoRef: '76979871',
    videoKey: 'f00dfeed',
  });
  const publicVimeo = await makeExercise(bo.account, {
    name: 'Uitvalspas',
    videoSite: 'vimeo',
    videoRef: '31415926',
  });
  const archived = await makeExercise(bo.account, {
    name: 'Plank',
    archivedAt,
    videoSite: 'youtube',
    videoRef: 'dQw4w9WgXcQ',
  });
  const uploaded = await makeExercise(bo.account, {
    name: 'Opdrukken',
    videoId: randomUUID(),
    videoState: 'ready',
    videoUploadedAt: archivedAt,
  });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    account: { name: 'Els Elders' },
  });
  const elsewhereExercise = await makeExercise(elsewhere.account, {
    name: 'Opstappen',
    videoSite: 'youtube',
    videoRef: 'dQw4w9WgXcQ',
  });
  return {
    first,
    second,
    bo,
    cas,
    owner,
    client,
    plain,
    linked,
    unlisted,
    publicVimeo,
    archived,
    uploaded,
    elsewhere,
    elsewhereExercise,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

type Routes = Awaited<ReturnType<typeof setUp>>;

const exerciseOf = (id: string): string => `/api/exercises/${id}`;

type VideoRoute = {
  readonly method: 'PUT' | 'DELETE';
  readonly route: string;
  readonly pathOf: (id: string) => string;
  readonly body: unknown;
  /** The link columns the route leaves on an exercise it changes. */
  readonly effect: Record<string, unknown>;
};

const setLink: VideoRoute = {
  method: 'PUT',
  route: '/api/exercises/:exerciseId/video-link',
  pathOf: (id) => `${exerciseOf(id)}/video-link`,
  body: { address: unlistedAddress },
  effect: unlistedColumns,
};

const removeLink: VideoRoute = {
  method: 'DELETE',
  route: '/api/exercises/:exerciseId/video',
  pathOf: (id) => `${exerciseOf(id)}/video`,
  body: undefined,
  effect: noLink,
};

const videoRoutes = [setLink, removeLink] as const;

const send = (routes: Routes, route: VideoRoute, id: string, cookie: string | undefined) =>
  routes.call(route.method, route.pathOf(id), cookie, route.body);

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

/** The lines the app logged beside the request log's own, which every request writes. */
const linesBesideRequests = (routes: Routes) =>
  routes.capture.entries.filter((entry) => !('durationMs' in entry));

function expectNoLinkIn(text: string, more: readonly string[] = []): void {
  for (const part of [...linkParts, ...more]) {
    expect(text).not.toContain(part);
  }
}

/** The exercise `id` opened by the caller of `cookie`, parsed with its shared schema. */
async function opened(routes: Routes, id: string, cookie: string) {
  const response = await routes.call('GET', exerciseOf(id), cookie);
  expect(response.status).toBe(200);
  const text = await response.text();
  return { text, exercise: exerciseResponseSchema.parse(JSON.parse(text)) };
}

/** The kind of video the list shows for the exercise `id`. */
async function listedVideo(routes: Routes, id: string, cookie: string) {
  const response = await routes.call('GET', '/api/exercises?filter=all', cookie);
  const { exercises } = exerciseListResponseSchema.parse(await response.json());
  return exercises.find((entry) => entry.id === id)?.video;
}

describe('PUT /api/exercises/:exerciseId/video-link', () => {
  it.each([
    ['an unlisted Vimeo video', 'plain', unlistedAddress, unlistedColumns],
    [
      'a YouTube video, in place of a Vimeo link and its key',
      'unlisted',
      youtubeAddress,
      youtubeColumns,
    ],
    [
      'an unlisted Vimeo video, in place of a YouTube link',
      'linked',
      unlistedAddress,
      unlistedColumns,
    ],
    [
      'a public Vimeo video, without a key, in place of an unlisted one and its key',
      'unlisted',
      publicVimeoAddress,
      publicVimeoColumns,
    ],
  ] as const)(
    'stores the site, the video and a key of %s for the creator, answers 204 and changes nothing else, without contacting the site',
    async (_what, targetOf, address, columns) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const target = w[targetOf];
      const before = await bothOf(w.first, w.second);
      const fetches = watchFetch();

      const response = await routes.call('PUT', setLink.pathOf(target.id), w.bo.cookie, {
        address,
      });

      expect(response.status).toBe(204);
      expect(fetches).not.toHaveBeenCalled();
      expect(await bothOf(w.first, w.second)).toEqual(withExercise(before, target.id, columns));
    },
  );

  it('shows the link in the list as a link, and opened as its site, video and key, with nothing of the address as typed', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await send(routes, setLink, w.plain.id, w.bo.cookie);

    for (const cookie of [w.bo.cookie, w.cas.cookie]) {
      expect(await listedVideo(routes, w.plain.id, cookie)).toBe('link');
      const { text, exercise } = await opened(routes, w.plain.id, cookie);
      expect(exercise.video).toEqual({
        kind: 'link',
        site: 'vimeo',
        ref: '123456789',
        key: '0a1b2c3d4e',
      });
      for (const typed of ['vimeo.com', 'share=copy', 'https']) {
        expect(text).not.toContain(typed);
      }
    }
    await routes.call('PUT', setLink.pathOf(w.plain.id), w.bo.cookie, { address: youtubeAddress });
    const { text, exercise } = await opened(routes, w.plain.id, w.cas.cookie);
    expect(exercise.video).toEqual({ kind: 'link', site: 'youtube', ref: 'M7lc1UVf-VE' });
    expect(text).not.toContain('t=42s');
  });

  it.each(refusedAddresses)(
    'answers invalid_input for %s with a fixed text that repeats nothing of it, and keeps the video as it was',
    async (_what, address) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      for (const target of [w.plain, w.linked, w.unlisted]) {
        const response = await routes.call('PUT', setLink.pathOf(target.id), w.bo.cookie, {
          address,
        });

        const text = await response.clone().text();
        expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.message).toBe(
          'The address is not one of a YouTube or Vimeo video.',
        );
        expectNoLinkIn(text, [address, 'dailymotion', 'example.net', 'javascript']);
        await expectRefused(response, 400, 'invalid_input');
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expectNoLinkIn(JSON.stringify(routes.capture.entries), [address]);
    },
  );

  // An empty address is no video's address, not a request to remove the link.
  it('answers invalid_input for an empty address with the fixed text, and keeps the video as it was', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    for (const target of [w.plain, w.linked, w.unlisted]) {
      const response = await routes.call('PUT', setLink.pathOf(target.id), w.bo.cookie, {
        address: '',
      });

      expect(errorEnvelopeSchema.parse(await response.clone().json()).error.message).toBe(
        'The address is not one of a YouTube or Vimeo video.',
      );
      await expectRefused(response, 400, 'invalid_input');
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  // The body is the shared strict schema, whose limits its own tests hold; these show the route is
  // wired to it.
  it.each<[string, unknown]>([
    ['a body that is not JSON', 'not json'],
    ['no address', {}],
    [
      "a video's address one character too long",
      { address: addressOfLength(VIDEO_ADDRESS_MAX_LENGTH + 1) },
    ],
    ['a field beyond the address', { address: youtubeAddress, site: 'youtube' }],
  ])('answers invalid_input for %s, and changes nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('PUT', setLink.pathOf(w.plain.id), w.bo.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers not_allowed for a client who sends an address it does not recognise: the access check comes before the body', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('PUT', setLink.pathOf(w.plain.id), w.client.cookie, {
      address: 'https://www.dailymotion.com/video/x7tgad0',
    });

    await expectRefused(response, 403, 'not_allowed');
  });
});

describe('DELETE /api/exercises/:exerciseId/video', () => {
  it.each(['linked', 'unlisted'] as const)(
    'removes the link of the %s exercise for the creator, answers 204 and changes nothing else',
    async (targetOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const target = w[targetOf];
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, removeLink, target.id, w.bo.cookie);

      expect(response.status).toBe(204);
      expect(await bothOf(w.first, w.second)).toEqual(withExercise(before, target.id, noLink));
      expect(await listedVideo(routes, target.id, w.bo.cookie)).toBe('none');
      expect((await opened(routes, target.id, w.bo.cookie)).exercise.video).toBeNull();
    },
  );

  it('answers 204 for an exercise without a video, and changes nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await send(routes, removeLink, w.plain.id, w.bo.cookie);

    expect(response.status).toBe(204);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('the two video routes, by those who may change the exercise', () => {
  it.each(videoRoutes)(
    "answers $method $route 204 for the owner on a colleague's exercise, keeps the colleague its creator, and logs one line with no part of the link",
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, route, w.unlisted.id, w.owner.cookie);

      expect(response.status).toBe(204);
      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, w.unlisted.id, route.effect),
      );
      expect(await ownerRow('exercises', w.unlisted.id)).toMatchObject({
        created_by: w.bo.account.id,
      });
      expect(linesBesideRequests(routes)).toEqual([
        {
          event: 'exercise changed by the owner',
          requestId: expect.any(String),
          route: route.route,
          exerciseId: w.unlisted.id,
          accountId: w.owner.account.id,
        },
      ]);
      expectNoLinkIn(JSON.stringify(routes.capture.entries), [unlistedAddress]);
    },
  );

  it.each(videoRoutes)(
    'answers $method $route 204 for the creator and logs no line of its own',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);

      expect((await send(routes, route, w.unlisted.id, w.bo.cookie)).status).toBe(204);
      expect(linesBesideRequests(routes)).toEqual([]);
      expectNoLinkIn(JSON.stringify(routes.capture.entries), [unlistedAddress]);
    },
  );

  it.each(videoRoutes)(
    'answers $method $route conflict for an archived exercise, for the creator and the owner, and changes nothing',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      for (const cookie of [w.bo.cookie, w.owner.cookie]) {
        await expectRefused(await send(routes, route, w.archived.id, cookie), 409, 'conflict');
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );
});

/** A new temporary video directory, removed when the test has finished, and the app on a store there. */
async function withVideos(clock: TestClock) {
  const dir = await videoDirectory();
  return {
    dir,
    routes: await appWithRecordingMailer(clock, { videoStore: createVideoStore(dir) }),
  };
}

// A link and an uploaded video are never both set: a link replaces an uploaded video, and its file
// is removed once the change has committed.
describe('the two video routes, on an exercise with an uploaded video', () => {
  it.each(
    videoRoutes.flatMap((route) => [
      { ...route, who: 'the creator', cookieOf: (w: World) => w.bo.cookie, asOwner: false },
      {
        ...route,
        who: "the owner on a colleague's exercise",
        cookieOf: (w: World) => w.owner.cookie,
        asOwner: true,
      },
    ]),
  )(
    '$method $route for $who clears the upload columns with the link columns, removes the uploaded file and no other, and answers 204',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock);
      await plantVideo(dir, w.first.id, uploadedVideoIdOf(w.uploaded));
      const kept = await plantVideo(dir, w.first.id, randomUUID());
      const elsewhere = await plantVideo(dir, w.second.id, randomUUID());
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, route, w.uploaded.id, route.cookieOf(w));

      expect(response.status).toBe(204);
      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, w.uploaded.id, { ...route.effect, ...noUpload }),
      );
      expect(await readdir(join(dir, w.first.id))).toEqual([kept]);
      expect(await readdir(join(dir, w.second.id))).toEqual([elsewhere]);
      expect(linesBesideRequests(routes)).toEqual(
        route.asOwner
          ? [
              {
                event: 'exercise changed by the owner',
                requestId: expect.any(String),
                route: route.route,
                exerciseId: w.uploaded.id,
                accountId: w.owner.account.id,
              },
            ]
          : [],
      );
      expect(await listedVideo(routes, w.uploaded.id, w.bo.cookie)).toBe(
        route.method === 'PUT' ? 'link' : 'none',
      );
    },
  );

  it.each(videoRoutes)(
    "$method $route keeps the change and answers 204 when the file cannot be removed, and logs the failure with the video's id, by class and code",
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock);
      // A folder where the file should be: the store's removal of a file fails on it.
      await mkdir(join(dir, w.first.id, `${uploadedVideoIdOf(w.uploaded)}.mp4`), {
        recursive: true,
      });
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, route, w.uploaded.id, w.bo.cookie);

      expect(response.status).toBe(204);
      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, w.uploaded.id, { ...route.effect, ...noUpload }),
      );
      expect(linesBesideRequests(routes)).toEqual([
        {
          event: 'video file not removed',
          requestId: response.headers.get('X-Request-Id'),
          exerciseId: w.uploaded.id,
          videoId: uploadedVideoIdOf(w.uploaded),
          error: 'SystemError',
          code: 'ERR_FS_EISDIR',
        },
      ]);
    },
  );

  it.each(videoRoutes)(
    '$method $route answers conflict for an archived exercise with a ready uploaded video, for the creator and the owner, and keeps its row and its file',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { dir, routes } = await withVideos(clock);
      const archivedUpload = await makeExercise(w.bo.account, {
        name: 'Zijwaarts stappen',
        archivedAt,
        videoId: randomUUID(),
        videoState: 'ready',
        videoUploadedAt: archivedAt,
      });
      const file = await plantVideo(dir, w.first.id, uploadedVideoIdOf(archivedUpload));
      const before = await bothOf(w.first, w.second);

      for (const cookie of [w.bo.cookie, w.owner.cookie]) {
        await expectRefused(await send(routes, route, archivedUpload.id, cookie), 409, 'conflict');
      }

      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(await readdir(join(dir, w.first.id))).toEqual([file]);
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );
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

describe('the two video routes, by those who may not change the exercise', () => {
  it.each(
    videoRoutes.flatMap((route) =>
      refusedCallers.map(([who, status, code, cookieOf]) => ({
        ...route,
        who,
        status,
        code,
        cookieOf,
      })),
    ),
  )(
    'answers $method $route $code for $who, naming nothing of the exercise, changing nothing and logging no line of its own',
    async (route) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await route.cookieOf(w, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, route, w.unlisted.id, cookie);

      const text = await response.clone().text();
      expectNoLinkIn(text, ['Hielheffen']);
      await expectRefused(response, route.status, route.code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );

  it.each(
    videoRoutes.flatMap((route) => [
      {
        ...route,
        what: "another organisation's exercise",
        idOf: (w: World) => w.elsewhereExercise.id,
      },
      { ...route, what: 'an id that is no exercise', idOf: () => randomUUID() },
      { ...route, what: 'a text that is not an id', idOf: () => 'oefening' },
    ]),
  )('answers $method $route not_found for $what, and changes nothing', async (route) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(await send(routes, route, route.idOf(w), w.bo.cookie), 404, 'not_found');

    expect(await bothOf(w.first, w.second)).toEqual(before);
    // The route serves each organisation's practitioner an exercise of their own: the refusal is
    // the route's.
    expect((await send(routes, route, w.linked.id, w.bo.cookie)).status).toBe(204);
    expect((await send(routes, route, w.elsewhereExercise.id, w.elsewhere.cookie)).status).toBe(
      204,
    );
  });
});

/** Creates an exercise as the caller of `cookie` with `video`, the two video fields of the body. */
const createWith = (routes: Routes, cookie: string, video: Record<string, string>) =>
  routes.call('POST', '/api/exercises', cookie, { ...newExercise, ...video });

describe('POST /api/exercises with a video', () => {
  it('stores the link of a videoAddress, answers videoCopied false and shows the link, without contacting the site', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const fetches = watchFetch();

    const response = await createWith(routes, w.cas.cookie, { videoAddress: unlistedAddress });

    expect(response.status).toBe(201);
    const { id, videoCopied } = exerciseCreateResponseSchema.parse(await response.json());
    expect(videoCopied).toBe(false);
    expect(fetches).not.toHaveBeenCalled();
    expect(await ownerRow('exercises', id)).toMatchObject({
      ...unlistedColumns,
      created_by: w.cas.account.id,
      video_id: null,
    });
    expect(await listedVideo(routes, id, w.bo.cookie)).toBe('link');
    expect((await opened(routes, id, w.bo.cookie)).exercise.video).toEqual({
      kind: 'link',
      site: 'vimeo',
      ref: '123456789',
      key: '0a1b2c3d4e',
    });
  });

  it('stores the link of a public Vimeo videoAddress without a key, and opens it with no key', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await createWith(routes, w.bo.cookie, { videoAddress: publicVimeoAddress });

    expect(response.status).toBe(201);
    const { id } = exerciseCreateResponseSchema.parse(await response.json());
    expect(await ownerRow('exercises', id)).toMatchObject(publicVimeoColumns);
    const { text, exercise } = await opened(routes, id, w.bo.cookie);
    expect(exercise.video).toStrictEqual({ kind: 'link', site: 'vimeo', ref: '24681357' });
    expect(JSON.parse(text).video).toStrictEqual({ kind: 'link', site: 'vimeo', ref: '24681357' });
  });

  // An empty videoAddress is no video's address, not a request for an exercise without a video.
  it('answers invalid_input for an empty videoAddress with the fixed text, and stores nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await createWith(routes, w.bo.cookie, { videoAddress: '' });

    expect(errorEnvelopeSchema.parse(await response.clone().json()).error.message).toBe(
      'The address is not one of a YouTube or Vimeo video.',
    );
    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each(refusedAddresses)(
    'answers invalid_input for a videoAddress that is %s, with the fixed text of the link route, and stores nothing',
    async (_what, address) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await createWith(routes, w.bo.cookie, { videoAddress: address });

      const text = await response.clone().text();
      expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.message).toBe(
        'The address is not one of a YouTube or Vimeo video.',
      );
      expectNoLinkIn(text, [address]);
      await expectRefused(response, 400, 'invalid_input');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    [
      'a YouTube link',
      'linked',
      { video_site: 'youtube', video_ref: 'dQw4w9WgXcQ', video_key: null },
    ],
    [
      'an unlisted Vimeo link with its key',
      'unlisted',
      { video_site: 'vimeo', video_ref: '76979871', video_key: 'f00dfeed' },
    ],
    [
      'a public Vimeo link without a key',
      'publicVimeo',
      { video_site: 'vimeo', video_ref: '31415926', video_key: null },
    ],
  ] as const)(
    "copies %s of the exercise videoOf names into the caller's new exercise, answers videoCopied true and leaves the original as it was",
    async (_what, originalOf, columns) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const original = w[originalOf];
      const before = await bothOf(w.first, w.second);

      const response = await createWith(routes, w.cas.cookie, { videoOf: original.id });

      expect(response.status).toBe(201);
      const { id, videoCopied } = exerciseCreateResponseSchema.parse(await response.json());
      expect(videoCopied).toBe(true);
      expect(await ownerRow('exercises', id)).toMatchObject({
        ...columns,
        name: 'Zijplank',
        created_by: w.cas.account.id,
        organisation_id: w.first.id,
      });
      const after = await bothOf(w.first, w.second);
      expect({
        ...after,
        first: { ...after.first, exercises: after.first.exercises.filter((row) => row.id !== id) },
      }).toEqual(before);
    },
  );

  it.each([
    ['without a video', 'plain'],
    // Copying an uploaded video's file is not built yet: the new exercise starts without one.
    ['with an uploaded video', 'uploaded'],
  ] as const)(
    'answers videoCopied false and stores no video for an exercise to copy %s',
    async (_what, originalOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);

      const response = await createWith(routes, w.bo.cookie, { videoOf: w[originalOf].id });

      expect(response.status).toBe(201);
      const { id, videoCopied } = exerciseCreateResponseSchema.parse(await response.json());
      expect(videoCopied).toBe(false);
      expect(await ownerRow('exercises', id)).toMatchObject({
        ...noLink,
        video_id: null,
        video_state: null,
        video_uploaded_at: null,
      });
    },
  );

  it.each<[string, number, string, (w: World) => string]>([
    ['an archived exercise', 409, 'conflict', (w) => w.archived.id],
    ["another organisation's exercise", 404, 'not_found', (w) => w.elsewhereExercise.id],
    ['an id that is no exercise', 404, 'not_found', () => randomUUID()],
    ['a text that is not an id', 404, 'not_found', () => 'oefening'],
    ['a text of 64 characters that is not an id', 404, 'not_found', () => 'x'.repeat(64)],
    ['an id in capitals', 404, 'not_found', (w) => w.linked.id.toUpperCase()],
  ])(
    'answers %s named by videoOf with %i %s, naming nothing of it, and stores nothing',
    async (_what, status, code, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await createWith(routes, w.bo.cookie, { videoOf: idOf(w) });

      const text = await response.clone().text();
      expectNoLinkIn(text, ['Opstappen', 'Plank']);
      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it("changes or removes the link of either exercise after a copy and leaves the other's as it was", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const created = await createWith(routes, w.bo.cookie, { videoOf: w.unlisted.id });
    const { id: copy } = exerciseCreateResponseSchema.parse(await created.json());
    const originalColumns = { video_site: 'vimeo', video_ref: '76979871', video_key: 'f00dfeed' };

    expect((await send(routes, setLink, copy, w.bo.cookie)).status).toBe(204);
    expect(await ownerRow('exercises', copy)).toMatchObject(unlistedColumns);
    expect(await ownerRow('exercises', w.unlisted.id)).toMatchObject(originalColumns);

    expect((await send(routes, removeLink, w.unlisted.id, w.bo.cookie)).status).toBe(204);
    expect(await ownerRow('exercises', w.unlisted.id)).toMatchObject(noLink);
    expect(await ownerRow('exercises', copy)).toMatchObject(unlistedColumns);

    const again = await createWith(routes, w.bo.cookie, { videoOf: copy });
    const { id: second } = exerciseCreateResponseSchema.parse(await again.json());
    expect((await send(routes, removeLink, copy, w.bo.cookie)).status).toBe(204);
    expect(await ownerRow('exercises', second)).toMatchObject(unlistedColumns);
  });
});

describe('a key the table refuses', () => {
  it("answers an unexpected error through the central handler, with neither the key nor the constraint's detail in the answer or the log", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const capture = captureLog();
    // Writes a key past the service and the shared schema, which would refuse its capitals.
    const forbiddenKey = 'UnlistedKeyMarker42';
    const pastTheService = defineRoutes().full(
      'PUT',
      '/forced-key/:exerciseId',
      async (c, { db }, actor) => {
        await db.inOrganisation(actor, async (ctx) => {
          const exercise = await exerciseById(
            ctx,
            authorise.practitioner(actor),
            c.req.param('exerciseId') ?? '',
          );
          if (exercise === null) {
            throw new Error('No such exercise.');
          }
          await updateVideoLink(ctx, authorise.exerciseChange(actor, exercise), {
            site: 'vimeo',
            ref: '123456789',
            key: forbiddenKey,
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
      routeSets: [exercisesRoutes(videoParts), pastTheService],
    });
    const before = await bothOf(w.first, w.second);

    const response = await app.request(`/api/forced-key/${w.plain.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: testSettings.publicBaseUrl,
        Cookie: w.bo.cookie,
      },
      body: '{}',
    });

    expect(response.status).toBe(500);
    const text = await response.text();
    expect(errorEnvelopeSchema.parse(JSON.parse(text)).error.code).toBe('unexpected');
    // The refusal was the key check's: PostgreSQL's code for a check constraint.
    expect(capture.entries).toContainEqual({
      requestId: response.headers.get('X-Request-Id'),
      error: 'DrizzleQueryError',
      code: '23514',
    });
    const logged = JSON.stringify(capture.entries);
    for (const shown of [text, logged]) {
      for (const detail of [
        forbiddenKey,
        'exercises_video_key_pattern',
        'Failing row',
        '123456789',
      ]) {
        expect(shown).not.toContain(detail);
      }
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});
