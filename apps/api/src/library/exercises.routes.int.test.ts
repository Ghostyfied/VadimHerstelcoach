import { randomUUID } from 'node:crypto';
import {
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  EXERCISE_SEARCH_MAX_LENGTH,
  exerciseCreateResponseSchema,
  exerciseListResponseSchema,
  exerciseResponseSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRow, ownerRows } from '../../test-support/databases.ts';
import {
  makeAccount,
  makeExercise,
  makeFavourite,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  cookieOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  notPractitioners,
  stateOf,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-16T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const minute = 60_000;
const newExercise = {
  name: 'Zijplank',
  measure: 'seconds',
  instructions: 'Heup omhoog, rug recht.',
} as const;

/**
 * Two organisations. In the first: Bo, a practitioner, with a plain exercise, one with
 * instructions and a link, and an archived one; Kim, deactivated, with an uploaded video's
 * exercise; Cas, a colleague who made nothing; the owner; a client. Bo marked the linked exercise
 * and Kim's, Cas the plain one. In the second: a practitioner with an exercise of their own.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const cas = await signInAs(first, 'practitioner', { clock, account: { name: 'Cas Collega' } });
  const owner = await signInAs(first, 'owner', { clock, account: { name: 'Olga Eigenaar' } });
  const client = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const kim = await makeAccount(first, {
    role: 'practitioner',
    name: 'Kim Oud',
    state: 'deactivated',
  });
  const plain = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const linked = await makeExercise(bo.account, {
    name: 'Brug',
    measure: 'seconds',
    instructions: 'Langzaam omhoog, twee tellen vasthouden.',
    videoSite: 'youtube',
    videoRef: 'dQw4w9WgXcQ',
  });
  const archived = await makeExercise(bo.account, { name: 'Plank', archivedAt });
  const uploaded = await makeExercise(kim, {
    name: 'Hielheffen',
    measure: 'weighted_repetitions',
    videoId: randomUUID(),
    videoState: 'ready',
    videoUploadedAt: archivedAt,
  });
  await makeFavourite(linked, bo.account);
  await makeFavourite(uploaded, bo.account);
  await makeFavourite(plain, cas.account);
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
    owner,
    client,
    kim,
    plain,
    linked,
    archived,
    uploaded,
    elsewhere,
    elsewhereExercise,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

const exerciseOf = (id: string): string => `/api/exercises/${id}`;

const routesOfThisFile = [
  ['GET', (_w: World) => '/api/exercises?filter=all'],
  ['POST', (_w: World) => '/api/exercises'],
  ['GET', (w: World) => exerciseOf(w.linked.id)],
] as const;

describe('the exercise routes, for a caller who is not a practitioner with a full session', () => {
  it.each(
    routesOfThisFile.flatMap(([method, pathOf], index) =>
      notPractitioners.map(([who, status, code]) => ({
        method,
        route: ['GET /api/exercises', 'POST /api/exercises', 'GET /api/exercises/:exerciseId'][
          index
        ],
        pathOf,
        who,
        status,
        code,
      })),
    ),
  )(
    'answers $route $code for $who, naming no exercise and changing nothing',
    async ({ method, pathOf, who, status, code }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await cookieOf(who, w.first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(method, pathOf(w), cookie, newExercise);

      const text = await response.clone().text();
      for (const name of ['Kniebuiging', 'Brug', 'Plank', 'Hielheffen', 'Zijplank']) {
        expect(text).not.toContain(name);
      }
      expect(text).not.toContain(w.linked.id);
      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['a body that is not JSON', 'not json'],
    ['a field beyond the three', { ...newExercise, createdBy: randomUUID() }],
    ['an empty name', { ...newExercise, name: '' }],
  ])(
    'answers POST /api/exercises not_allowed for a client who sends %s: the access check comes before the body',
    async (_what, body) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('POST', '/api/exercises', w.client.cookie, body);

      await expectRefused(response, 403, 'not_allowed');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['a filter it does not know', '/api/exercises?filter=everything'],
    ['no filter', '/api/exercises'],
  ])(
    'answers GET /api/exercises not_allowed for a client who sends %s: the access check comes before the query',
    async (_what, path) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);

      await expectRefused(await routes.call('GET', path, w.client.cookie), 403, 'not_allowed');
    },
  );
});

/** The list as the practitioner of `cookie` reads it at `query`, parsed with its shared schema. */
async function listOf(routes: Awaited<ReturnType<typeof setUp>>, cookie: string, query: string) {
  const response = await routes.call('GET', `/api/exercises?${query}`, cookie);
  expect(response.status).toBe(200);
  return exerciseListResponseSchema.parse(await response.json()).exercises;
}

describe('GET /api/exercises', () => {
  it("gives a practitioner every exercise of the organisation that is not archived, each with its creator, the kind of its video and the caller's own favourite mark, and changes nothing", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', '/api/exercises?filter=all', w.bo.cookie);

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(exerciseListResponseSchema.parse(JSON.parse(text))).toEqual({
      exercises: [
        {
          id: w.linked.id,
          name: 'Brug',
          measure: 'seconds',
          creatorName: 'Bo Proef',
          video: 'link',
          favourite: true,
          archived: false,
        },
        {
          id: w.uploaded.id,
          name: 'Hielheffen',
          measure: 'weighted_repetitions',
          creatorName: 'Kim Oud',
          video: 'upload',
          favourite: true,
          archived: false,
        },
        {
          id: w.plain.id,
          name: 'Kniebuiging',
          measure: 'repetitions',
          creatorName: 'Bo Proef',
          video: 'none',
          favourite: false,
          archived: false,
        },
      ],
    });
    for (const value of [w.elsewhereExercise.id, 'Opstappen', 'Langzaam', 'dQw4w9WgXcQ']) {
      expect(text).not.toContain(value);
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('gives two practitioners of one organisation the same exercises, each with their own favourite marks', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const bos = await listOf(routes, w.bo.cookie, 'filter=all');
    const cass = await listOf(routes, w.cas.cookie, 'filter=all');

    expect(cass.map(({ favourite, ...rest }) => rest)).toEqual(
      bos.map(({ favourite, ...rest }) => rest),
    );
    expect(bos.map(({ favourite }) => favourite)).toEqual([true, true, false]);
    expect(cass.map(({ favourite }) => favourite)).toEqual([false, false, true]);
  });

  it("answers mine, favourites, archived and a search with the data access's filters, for the owner too", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const ids = async (cookie: string, query: string) =>
      (await listOf(routes, cookie, query)).map(({ id }) => id);

    expect(await ids(w.bo.cookie, 'filter=mine')).toEqual([w.linked.id, w.plain.id]);
    expect(await ids(w.cas.cookie, 'filter=mine')).toEqual([]);
    expect(await ids(w.bo.cookie, 'filter=favourites')).toEqual([w.linked.id, w.uploaded.id]);
    expect(await ids(w.cas.cookie, 'filter=favourites')).toEqual([w.plain.id]);
    expect(await ids(w.owner.cookie, 'filter=favourites')).toEqual([]);
    expect(await ids(w.bo.cookie, 'filter=favourites&search=HIEL')).toEqual([w.uploaded.id]);
    expect(await ids(w.bo.cookie, 'filter=favourites&search=knie')).toEqual([]);
    expect(await ids(w.owner.cookie, 'filter=archived')).toEqual([w.archived.id]);
    expect(await ids(w.owner.cookie, 'filter=all&search=TELLEN')).toEqual([w.linked.id]);
    expect(await ids(w.bo.cookie, 'filter=all&search=')).toEqual([
      w.linked.id,
      w.uploaded.id,
      w.plain.id,
    ]);
    expect(
      await ids(w.bo.cookie, `filter=all&search=${'k'.repeat(EXERCISE_SEARCH_MAX_LENGTH)}`),
    ).toEqual([]);
  });

  it("gives a practitioner of another organisation their own organisation's exercises alone", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const theirs = await listOf(routes, w.elsewhere.cookie, 'filter=all');

    expect(theirs).toEqual([
      {
        id: w.elsewhereExercise.id,
        name: 'Opstappen',
        measure: 'repetitions',
        creatorName: 'Els Elders',
        video: 'none',
        favourite: false,
        archived: false,
      },
    ]);
  });

  it.each([
    ['no filter', ''],
    ['a filter it does not know', 'filter=everything'],
    ['a filter in capitals', 'filter=ALL'],
    [
      'a search one character too long',
      `filter=all&search=${'k'.repeat(EXERCISE_SEARCH_MAX_LENGTH + 1)}`,
    ],
    ['a search with a null character', 'filter=all&search=a%00b'],
    ['a parameter beyond the two', 'filter=all&creator=me'],
  ])('answers invalid_input for %s, and changes nothing', async (_what, query) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', `/api/exercises?${query}`, w.bo.cookie);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('POST /api/exercises', () => {
  it.each([
    ['a practitioner', 'cas'],
    ['the owner', 'owner'],
  ] as const)(
    "for %s, stores the exercise in the caller's organisation, made by the caller at the clock's time with no video, and answers 201 with its id and videoCopied false",
    async (_who, creatorOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const creator = w[creatorOf];
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      clock.advance(7 * minute);

      const response = await routes.call('POST', '/api/exercises', creator.cookie, newExercise);

      expect(response.status).toBe(201);
      const body = exerciseCreateResponseSchema.parse(await response.json());
      expect(body).toEqual({ id: expect.any(String), videoCopied: false });
      expect(await ownerRow('exercises', body.id)).toEqual({
        id: body.id,
        organisation_id: w.first.id,
        name: 'Zijplank',
        measure: 'seconds',
        instructions: 'Heup omhoog, rug recht.',
        created_by: creator.account.id,
        created_at: new Date(moment.getTime() + 7 * minute),
        archived_at: null,
        video_site: null,
        video_ref: null,
        video_key: null,
        video_id: null,
        video_state: null,
        video_uploaded_at: null,
      });
      const after = await bothOf(w.first, w.second);
      expect({
        ...after,
        first: {
          ...after.first,
          exercises: after.first.exercises.filter(({ id }) => id !== body.id),
        },
      }).toEqual(before);
    },
  );

  it.each([
    ['empty', ''],
    ['of white space only', ' \n\t '],
  ])('stores instructions that are %s as none', async (_what, instructions) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('POST', '/api/exercises', w.bo.cookie, {
      ...newExercise,
      instructions,
    });

    const { id } = exerciseCreateResponseSchema.parse(await response.json());
    expect(await ownerRow('exercises', id)).toMatchObject({ instructions: null });
  });

  it('stores a name and instructions of the longest length allowed, as they were typed', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const name = ` ${'n'.repeat(EXERCISE_NAME_MAX_LENGTH - 1)}`;
    const instructions = `${'i'.repeat(EXERCISE_INSTRUCTIONS_MAX_LENGTH - 1)} `;

    const response = await routes.call('POST', '/api/exercises', w.bo.cookie, {
      name,
      measure: 'weighted_repetitions',
      instructions,
    });

    expect(response.status).toBe(201);
    const { id } = exerciseCreateResponseSchema.parse(await response.json());
    expect(await ownerRow('exercises', id)).toMatchObject({
      name,
      measure: 'weighted_repetitions',
      instructions,
    });
  });

  it('shows the new exercise in the list of every practitioner of the organisation, and opened', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const created = await routes.call('POST', '/api/exercises', w.bo.cookie, newExercise);
    const { id } = exerciseCreateResponseSchema.parse(await created.json());

    const listed = {
      entry: {
        id,
        name: 'Zijplank',
        measure: 'seconds',
        creatorName: 'Bo Proef',
        video: 'none',
        favourite: false,
        archived: false,
      },
    };
    for (const cookie of [w.bo.cookie, w.cas.cookie, w.owner.cookie]) {
      expect((await listOf(routes, cookie, 'filter=all')).find((entry) => entry.id === id)).toEqual(
        listed.entry,
      );
    }
    expect((await listOf(routes, w.elsewhere.cookie, 'filter=all')).map((e) => e.id)).not.toContain(
      id,
    );
    const opened = await routes.call('GET', exerciseOf(id), w.cas.cookie);
    expect(exerciseResponseSchema.parse(await opened.json())).toMatchObject({
      id,
      instructions: 'Heup omhoog, rug recht.',
      createdAt: moment.toISOString(),
      canChange: false,
      video: null,
    });
  });

  it("stores a practitioner of another organisation's exercise in that organisation, and nothing in this one", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const beforeFirst = await stateOf(w.first);

    const response = await routes.call('POST', '/api/exercises', w.elsewhere.cookie, newExercise);

    const { id } = exerciseCreateResponseSchema.parse(await response.json());
    expect(await ownerRow('exercises', id)).toMatchObject({
      organisation_id: w.second.id,
      created_by: w.elsewhere.account.id,
    });
    expect(await stateOf(w.first)).toEqual(beforeFirst);
  });

  it.each<[string, unknown]>([
    ['a body that is not JSON', 'not json'],
    ['an empty body', ''],
    ['no name', { measure: 'seconds', instructions: '' }],
    ['an empty name', { ...newExercise, name: '' }],
    ['a name of white space only', { ...newExercise, name: '   ' }],
    [
      'a name one character too long',
      { ...newExercise, name: 'n'.repeat(EXERCISE_NAME_MAX_LENGTH + 1) },
    ],
    ['a name with a null character', { ...newExercise, name: 'Zij\u0000plank' }],
    ['a name with half of a surrogate pair', { ...newExercise, name: 'Zij\ud800plank' }],
    ['a name that is not text', { ...newExercise, name: 12 }],
    ['no measure', { name: 'Zijplank', instructions: '' }],
    ['a measure it does not know', { ...newExercise, measure: 'minutes' }],
    ['no instructions', { name: 'Zijplank', measure: 'seconds' }],
    ['instructions of null', { ...newExercise, instructions: null }],
    [
      'instructions one character too long',
      { ...newExercise, instructions: 'i'.repeat(EXERCISE_INSTRUCTIONS_MAX_LENGTH + 1) },
    ],
    ['instructions with a null character', { ...newExercise, instructions: 'a\u0000b' }],
    ['a creator', { ...newExercise, createdBy: randomUUID() }],
    ['an organisation', { ...newExercise, organisationId: randomUUID() }],
    ['an id', { ...newExercise, id: randomUUID() }],
    ['a time of creation', { ...newExercise, createdAt: archivedAt.toISOString() }],
    ['an archive time', { ...newExercise, archivedAt: archivedAt.toISOString() }],
    [
      'a video address and an exercise to copy together',
      {
        ...newExercise,
        videoAddress: 'https://youtu.be/dQw4w9WgXcQ',
        videoOf: randomUUID(),
      },
    ],
    ['a video address that names no video', { ...newExercise, videoAddress: 'https://youtu.be/' }],
    [
      'an exercise to copy one character too long',
      { ...newExercise, videoOf: `${randomUUID()}${'0'.repeat(29)}` },
    ],
  ])('answers invalid_input for %s, and stores nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', '/api/exercises', w.bo.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('GET /api/exercises/:exerciseId', () => {
  it("gives the creator the exercise, with the caller's favourite mark, canChange true and its link, and changes nothing", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', exerciseOf(w.linked.id), w.bo.cookie);

    expect(response.status).toBe(200);
    expect(exerciseResponseSchema.parse(await response.json())).toEqual({
      id: w.linked.id,
      name: 'Brug',
      measure: 'seconds',
      instructions: 'Langzaam omhoog, twee tellen vasthouden.',
      creatorName: 'Bo Proef',
      createdAt: w.linked.createdAt.toISOString(),
      archived: false,
      favourite: true,
      canChange: true,
      video: { kind: 'link', site: 'youtube', ref: 'dQw4w9WgXcQ' },
    });
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers canChange true for the creator and for the owner, and false for another practitioner, each with their own favourite mark', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const read = async (cookie: string, id: string) => {
      const response = await routes.call('GET', exerciseOf(id), cookie);
      const { canChange, favourite } = exerciseResponseSchema.parse(await response.json());
      return { canChange, favourite };
    };

    expect(await read(w.bo.cookie, w.plain.id)).toEqual({ canChange: true, favourite: false });
    expect(await read(w.owner.cookie, w.plain.id)).toEqual({ canChange: true, favourite: false });
    expect(await read(w.cas.cookie, w.plain.id)).toEqual({ canChange: false, favourite: true });
    // Kim's account is deactivated: Bo did not make it, the owner may change it.
    expect(await read(w.bo.cookie, w.uploaded.id)).toEqual({ canChange: false, favourite: true });
    expect(await read(w.owner.cookie, w.uploaded.id)).toEqual({
      canChange: true,
      favourite: false,
    });
  });

  it('opens an archived exercise and one without instructions, for any practitioner', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('GET', exerciseOf(w.archived.id), w.cas.cookie);

    expect(exerciseResponseSchema.parse(await response.json())).toEqual({
      id: w.archived.id,
      name: 'Plank',
      measure: 'repetitions',
      instructions: null,
      creatorName: 'Bo Proef',
      createdAt: w.archived.createdAt.toISOString(),
      archived: true,
      favourite: false,
      canChange: false,
      video: null,
    });
  });

  it('opens an exercise with an uploaded video with the kind and state of its video, and changes nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', exerciseOf(w.uploaded.id), w.bo.cookie);

    expect(response.status).toBe(200);
    expect(exerciseResponseSchema.parse(await response.json())).toEqual({
      id: w.uploaded.id,
      name: 'Hielheffen',
      measure: 'weighted_repetitions',
      instructions: null,
      creatorName: 'Kim Oud',
      createdAt: w.uploaded.createdAt.toISOString(),
      archived: false,
      favourite: true,
      canChange: false,
      video: { kind: 'upload', state: 'ready' },
    });
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each<[string, (w: World) => string]>([
    ["another organisation's exercise", (w) => w.elsewhereExercise.id],
    ['an id that is no exercise', () => randomUUID()],
    ['a text that is not an id', () => 'oefening'],
    ['an id in capitals', (w) => w.plain.id.toUpperCase()],
  ])('answers not_found for %s, naming nothing of it, and changes nothing', async (_what, idOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('GET', exerciseOf(idOf(w)), w.bo.cookie);

    // The route serves the same caller an exercise of their own: the refusal is the route's.
    expect((await routes.call('GET', exerciseOf(w.plain.id), w.bo.cookie)).status).toBe(200);
    expect(await response.clone().text()).not.toContain('Opstappen');
    await expectRefused(response, 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("answers a practitioner of another organisation not_found for each of this organisation's exercises", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const own = await routes.call('GET', exerciseOf(w.elsewhereExercise.id), w.elsewhere.cookie);
    expect(own.status).toBe(200);
    for (const exercise of [w.plain, w.linked, w.archived, w.uploaded]) {
      const response = await routes.call('GET', exerciseOf(exercise.id), w.elsewhere.cookie);
      expect(await response.clone().text()).not.toContain(exercise.name);
      await expectRefused(response, 404, 'not_found');
    }
  });
});

describe("stateOf, the route tests' snapshot", () => {
  it('reads the exercises and the favourite marks of the organisation, and no other', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);

    const { first, second } = await bothOf(w.first, w.second);

    expect(first.exercises).toEqual(await ownerRows('exercises', w.first));
    expect(first.exercises.map(({ id }) => id).sort()).toEqual(
      [w.plain.id, w.linked.id, w.archived.id, w.uploaded.id].sort(),
    );
    expect(
      first.exercise_favourites.map((row) => [row.exercise_id, row.practitioner_account_id]),
    ).toEqual(
      [
        [w.linked.id, w.bo.account.id],
        [w.uploaded.id, w.bo.account.id],
        [w.plain.id, w.cas.account.id],
        // The table's key, in the order the database sorts a lower-case id: character by character.
      ].sort((a, b) => (a.join() < b.join() ? -1 : 1)),
    );
    expect(second.exercises.map(({ id }) => id)).toEqual([w.elsewhereExercise.id]);
    expect(second.exercise_favourites).toEqual([]);
  });
});
