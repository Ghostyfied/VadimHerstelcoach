import { randomUUID } from 'node:crypto';
import {
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  exerciseListResponseSchema,
  exerciseResponseSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRow } from '../../test-support/databases.ts';
import {
  type Exercise,
  makeAccount,
  makeExercise,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-16T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const minute = 60_000;
// An authenticator code entered a day before: long past what an owner change asks elsewhere.
const oldCode = new Date(moment.getTime() - 24 * 60 * minute);

const changed = {
  name: 'Zijplank',
  measure: 'seconds',
  instructions: 'Heup omhoog, rug recht.',
} as const;

// Every name and instruction a test of this file stores or sends: none of it may reach the log.
const exerciseTexts = [
  'Kniebuiging',
  'Langzaam zakken',
  'Plank',
  'Buik aanspannen',
  'Hielheffen',
  'Opstappen',
  'Zijplank',
  'Heup omhoog',
];

/**
 * Two organisations. In the first: Bo, a practitioner, with a plain exercise and an archived one,
 * both with instructions; Cas, a colleague who made nothing; Kim, deactivated, with an exercise;
 * the owner, whose last authenticator code was entered at `ownerCode`; a client. In the second: a
 * practitioner with an exercise of their own.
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
  const kim = await makeAccount(first, {
    role: 'practitioner',
    name: 'Kim Oud',
    state: 'deactivated',
  });
  const plain = await makeExercise(bo.account, {
    name: 'Kniebuiging',
    instructions: 'Langzaam zakken, knie boven de voet.',
  });
  const archived = await makeExercise(bo.account, {
    name: 'Plank',
    measure: 'seconds',
    instructions: 'Buik aanspannen.',
    archivedAt,
  });
  const kims = await makeExercise(kim, { name: 'Hielheffen' });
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
    archived,
    kims,
    elsewhere,
    elsewhereExercise,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

type Routes = Awaited<ReturnType<typeof setUp>>;

const exerciseOf = (id: string): string => `/api/exercises/${id}`;

type Change = {
  readonly method: 'PUT' | 'POST';
  readonly route: string;
  readonly pathOf: (id: string) => string;
  readonly body: unknown;
  /** The exercise of `World` the change applies to: one that is not archived, or one that is. */
  readonly targetOf: (w: World) => Exercise;
  /** The columns the change writes, as the owner role reads them. */
  readonly effect: (clock: TestClock) => Record<string, unknown>;
};

const changeRoute: Change = {
  method: 'PUT',
  route: '/api/exercises/:exerciseId',
  pathOf: exerciseOf,
  body: changed,
  targetOf: (w) => w.plain,
  effect: () => ({ ...changed }),
};

const archiveRoute: Change = {
  method: 'POST',
  route: '/api/exercises/:exerciseId/archive',
  pathOf: (id) => `${exerciseOf(id)}/archive`,
  body: {},
  targetOf: (w) => w.plain,
  effect: (clock) => ({ archived_at: clock.now() }),
};

const unarchiveRoute: Change = {
  method: 'POST',
  route: '/api/exercises/:exerciseId/unarchive',
  pathOf: (id) => `${exerciseOf(id)}/unarchive`,
  body: {},
  targetOf: (w) => w.archived,
  effect: () => ({ archived_at: null }),
};

const changes = [changeRoute, archiveRoute, unarchiveRoute] as const;

/** Sends `change` for the exercise `id` as the caller of `cookie`. */
const send = (routes: Routes, change: Change, id: string, cookie: string | undefined) =>
  routes.call(change.method, change.pathOf(id), cookie, change.body);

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

/** The one line a change made as the owner on another's exercise writes. */
const ownerLine = (route: string, exerciseId: string, accountId: string) => ({
  event: 'exercise changed by the owner',
  requestId: expect.any(String),
  route,
  exerciseId,
  accountId,
});

function expectNoExerciseTextIn(routes: Routes): void {
  const logged = JSON.stringify(routes.capture.entries);
  for (const text of exerciseTexts) {
    expect(logged).not.toContain(text);
  }
}

/** A new account of `organisation` signed in with a session of `kind`, pending its second step or its setup. */
async function pendingCookie(
  organisation: Organisation,
  kind: 'second_step' | 'setup',
  clock: TestClock,
): Promise<string> {
  return (await signInAs(organisation, 'practitioner', { clock, kind })).cookie;
}

describe('changing, archiving and unarchiving an exercise, by those who may', () => {
  it.each(changes)(
    'answers $method $route 204 for the creator, changes that exercise alone and logs no line of its own',
    async (change) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const target = change.targetOf(w);
      const before = await bothOf(w.first, w.second);
      clock.advance(7 * minute);

      const response = await send(routes, change, target.id, w.bo.cookie);

      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, target.id, change.effect(clock)),
      );
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );

  it.each(
    changes.flatMap((change) => [
      { ...change, code: 'a fresh', ownerCode: moment as Date | null },
      { ...change, code: 'an old', ownerCode: oldCode as Date | null },
      { ...change, code: 'no', ownerCode: null },
    ]),
  )(
    "answers $method $route 204 for the owner with $code authenticator code on a colleague's exercise, keeps the colleague its creator, and logs one line without its text",
    async (change) => {
      const clock = testClock(moment);
      const w = await practice(clock, change.ownerCode);
      const routes = await setUp(clock);
      const target = change.targetOf(w);
      const before = await bothOf(w.first, w.second);
      clock.advance(7 * minute);

      const response = await send(routes, change, target.id, w.owner.cookie);

      expect(response.status).toBe(204);
      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, target.id, change.effect(clock)),
      );
      expect(await ownerRow('exercises', target.id)).toMatchObject({
        created_by: w.bo.account.id,
      });
      expect(linesBesideRequests(routes)).toEqual([
        ownerLine(change.route, target.id, w.owner.account.id),
      ]);
      expectNoExerciseTextIn(routes);
    },
  );

  it.each(changes)(
    'answers $method $route 204 for the owner on an exercise of their own, and logs no line of its own',
    async (change) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const own = await makeExercise(w.owner.account, {
        name: 'Kniebuiging',
        archivedAt: change === unarchiveRoute ? archivedAt : null,
      });
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, change, own.id, w.owner.cookie);

      expect(response.status).toBe(204);
      expect(await bothOf(w.first, w.second)).toEqual(
        withExercise(before, own.id, change.effect(clock)),
      );
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );

  it("logs no line when the owner opens a colleague's exercise they may change", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('GET', exerciseOf(w.plain.id), w.owner.cookie);

    expect(exerciseResponseSchema.parse(await response.json()).canChange).toBe(true);
    expect(linesBesideRequests(routes)).toEqual([]);
  });

  it('stores empty instructions as none', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    const response = await routes.call('PUT', exerciseOf(w.plain.id), w.bo.cookie, {
      ...changed,
      instructions: '',
    });

    expect(response.status).toBe(204);
    expect(await ownerRow('exercises', w.plain.id)).toMatchObject({
      name: 'Zijplank',
      instructions: null,
    });
  });

  it('stores a name and instructions of the longest length allowed, as they were typed', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const name = ` ${'n'.repeat(EXERCISE_NAME_MAX_LENGTH - 1)}`;
    const instructions = `${'i'.repeat(EXERCISE_INSTRUCTIONS_MAX_LENGTH - 1)} `;

    const response = await routes.call('PUT', exerciseOf(w.plain.id), w.bo.cookie, {
      name,
      measure: 'weighted_repetitions',
      instructions,
    });

    expect(response.status).toBe(204);
    expect(await ownerRow('exercises', w.plain.id)).toMatchObject({
      name,
      measure: 'weighted_repetitions',
      instructions,
    });
  });
});

type Caller = readonly [
  string,
  number,
  string,
  (w: World, clock: TestClock) => Promise<string | undefined> | string | undefined,
];

// Kind C, callers 10 and 11, a colleague who did not create the exercise, and the two pending kinds
// of session, which no route of this file takes.
const refusedCallers: readonly Caller[] = [
  ['a colleague who did not create it', 403, 'not_allowed', (w) => w.cas.cookie],
  ['a client', 403, 'not_allowed', (w) => w.client.cookie],
  ['a practitioner of another organisation', 404, 'not_found', (w) => w.elsewhere.cookie],
  ['nobody signed in', 401, 'not_signed_in', () => undefined],
  [
    'a practitioner with a second-step session',
    401,
    'not_signed_in',
    (w, clock) => pendingCookie(w.first, 'second_step', clock),
  ],
  [
    'a practitioner with a setup session',
    401,
    'not_signed_in',
    (w, clock) => pendingCookie(w.first, 'setup', clock),
  ],
];

describe('changing, archiving and unarchiving an exercise, by those who may not', () => {
  it.each(
    changes.flatMap((change) =>
      refusedCallers.map(([who, status, code, cookieOf]) => ({
        ...change,
        who,
        status,
        code,
        cookieOf,
      })),
    ),
  )(
    'answers $method $route $code for $who, naming nothing of the exercise, changing nothing and logging no line of its own',
    async (change) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const cookie = await change.cookieOf(w, clock);
      const routes = await setUp(clock);
      const target = change.targetOf(w);
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, change, target.id, cookie);

      const text = await response.clone().text();
      for (const name of exerciseTexts) {
        expect(text).not.toContain(name);
      }
      await expectRefused(response, change.status, change.code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );

  it.each(changes)(
    'answers $method $route not_found for a practitioner of another organisation on each exercise of this one, and serves them their own',
    async (change) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      for (const exercise of [w.plain, w.archived, w.kims]) {
        await expectRefused(
          await send(routes, change, exercise.id, w.elsewhere.cookie),
          404,
          'not_found',
        );
      }
      expect((await bothOf(w.first, w.second)).first).toEqual(before.first);

      const own = await makeExercise(w.elsewhere.account, {
        name: 'Opstappen',
        archivedAt: change === unarchiveRoute ? archivedAt : null,
      });
      expect((await send(routes, change, own.id, w.elsewhere.cookie)).status).toBe(204);
    },
  );

  it.each(
    changes.flatMap((change) => [
      { ...change, what: 'an id that is no exercise', idOf: () => randomUUID() },
      { ...change, what: 'a text that is not an id', idOf: () => 'oefening' },
      { ...change, what: 'an id in capitals', idOf: (w: World) => w.plain.id.toUpperCase() },
    ]),
  )('answers $method $route not_found for $what, and changes nothing', async (change) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await send(routes, change, change.idOf(w), w.bo.cookie);

    await expectRefused(response, 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
    // The route serves the same caller an exercise of their own: the refusal is the route's.
    expect((await send(routes, change, change.targetOf(w).id, w.bo.cookie)).status).toBe(204);
  });

  it.each<[string, unknown]>([
    ['a body that is not JSON', 'not json'],
    ['a field beyond the three', { ...changed, createdBy: randomUUID() }],
    ['an empty name', { ...changed, name: '' }],
  ])(
    'answers PUT not_allowed for a client who sends %s: the access check comes before the body',
    async (_what, body) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('PUT', exerciseOf(w.plain.id), w.client.cookie, body);

      await expectRefused(response, 403, 'not_allowed');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each<[string, unknown]>([
    ['a body that is not JSON', 'not json'],
    ['an empty body', ''],
    ['no name', { measure: 'seconds', instructions: '' }],
    ['an empty name', { ...changed, name: '' }],
    ['a name of white space only', { ...changed, name: '   ' }],
    [
      'a name one character too long',
      { ...changed, name: 'n'.repeat(EXERCISE_NAME_MAX_LENGTH + 1) },
    ],
    ['a name with a null character', { ...changed, name: 'Zij\u0000plank' }],
    ['no measure', { name: 'Zijplank', instructions: '' }],
    ['a measure it does not know', { ...changed, measure: 'minutes' }],
    ['no instructions', { name: 'Zijplank', measure: 'seconds' }],
    ['instructions of null', { ...changed, instructions: null }],
    [
      'instructions one character too long',
      { ...changed, instructions: 'i'.repeat(EXERCISE_INSTRUCTIONS_MAX_LENGTH + 1) },
    ],
    ['a creator', { ...changed, createdBy: randomUUID() }],
    ['an organisation', { ...changed, organisationId: randomUUID() }],
    ['an id', { ...changed, id: randomUUID() }],
    ['an archive time', { ...changed, archivedAt: null }],
    ['a video address', { ...changed, videoAddress: 'https://youtu.be/dQw4w9WgXcQ' }],
  ])('answers PUT invalid_input for %s, and changes nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('PUT', exerciseOf(w.plain.id), w.bo.cookie, body);

    await expectRefused(response, 400, 'invalid_input');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('an exercise whose creator is deactivated', () => {
  it('stays in the list of every practitioner, and is changed, archived and unarchived by the owner alone', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const listed = async (cookie: string) => {
      const response = await routes.call('GET', '/api/exercises?filter=all', cookie);
      return exerciseListResponseSchema.parse(await response.json()).exercises.map(({ id }) => id);
    };

    for (const cookie of [w.bo.cookie, w.cas.cookie, w.owner.cookie]) {
      expect(await listed(cookie)).toContain(w.kims.id);
    }
    const before = await bothOf(w.first, w.second);
    for (const change of changes) {
      for (const cookie of [w.bo.cookie, w.cas.cookie]) {
        await expectRefused(await send(routes, change, w.kims.id, cookie), 403, 'not_allowed');
      }
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);

    expect((await send(routes, changeRoute, w.kims.id, w.owner.cookie)).status).toBe(204);
    expect((await send(routes, archiveRoute, w.kims.id, w.owner.cookie)).status).toBe(204);
    expect((await send(routes, unarchiveRoute, w.kims.id, w.owner.cookie)).status).toBe(204);
    expect(await ownerRow('exercises', w.kims.id)).toMatchObject({
      ...changed,
      archived_at: null,
      created_by: w.kim.id,
    });
    expect(linesBesideRequests(routes)).toEqual(
      [changeRoute, archiveRoute, unarchiveRoute].map(({ route }) =>
        ownerLine(route, w.kims.id, w.owner.account.id),
      ),
    );
  });
});

describe('an archived exercise and the conflicts of archiving', () => {
  it.each([
    ['the creator', 'bo'],
    ['the owner', 'owner'],
  ] as const)(
    'answers %s conflict to a change of an archived exercise, and changes nothing',
    async (_who, callerOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await send(routes, changeRoute, w.archived.id, w[callerOf].cookie);

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );

  it.each([
    ['archiving an archived exercise', archiveRoute, 'archived'],
    ['unarchiving one that is not archived', unarchiveRoute, 'plain'],
  ] as const)(
    'answers conflict to %s, for the creator and the owner, keeps the time it was first archived and changes nothing',
    async (_what, change, targetOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      clock.advance(7 * minute);

      for (const cookie of [w.bo.cookie, w.owner.cookie]) {
        await expectRefused(await send(routes, change, w[targetOf].id, cookie), 409, 'conflict');
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
      expect(linesBesideRequests(routes)).toEqual([]);
    },
  );

  it.each(changes)(
    'answers $method $route not_allowed, not conflict, for a colleague who did not create the exercise, whatever its state',
    async (change) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      // The other state than the one the change applies to: the change itself would be a conflict.
      const target = change === unarchiveRoute ? w.plain : w.archived;

      await expectRefused(await send(routes, change, target.id, w.cas.cookie), 403, 'not_allowed');
    },
  );
});

/** The list as the practitioner of `cookie` reads it at `filter`. */
async function listOf(routes: Routes, cookie: string, filter: 'all' | 'mine' | 'archived') {
  const response = await routes.call('GET', `/api/exercises?filter=${filter}`, cookie);
  expect(response.status).toBe(200);
  return exerciseListResponseSchema.parse(await response.json()).exercises;
}

describe('what every practitioner reads after a change', () => {
  it('hides an archived exercise from all and mine, shows it under archived to every practitioner, and after unarchiving shows it as it was', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const readers = [w.bo, w.cas, w.owner];
    const lists = async () =>
      Promise.all(
        readers.map(async ({ cookie }) => ({
          all: await listOf(routes, cookie, 'all'),
          mine: await listOf(routes, cookie, 'mine'),
          archived: await listOf(routes, cookie, 'archived'),
        })),
      );
    const before = await lists();
    expect(before[0]?.mine.map(({ id }) => id)).toContain(w.plain.id);

    expect((await send(routes, archiveRoute, w.plain.id, w.bo.cookie)).status).toBe(204);

    for (const { cookie } of readers) {
      const ids = async (filter: 'all' | 'mine' | 'archived') =>
        (await listOf(routes, cookie, filter)).map(({ id }) => id);
      expect(await ids('all')).not.toContain(w.plain.id);
      expect(await ids('mine')).not.toContain(w.plain.id);
      expect(await ids('archived')).toContain(w.plain.id);
    }
    const opened = await routes.call('GET', exerciseOf(w.plain.id), w.cas.cookie);
    expect(exerciseResponseSchema.parse(await opened.json()).archived).toBe(true);

    expect((await send(routes, unarchiveRoute, w.plain.id, w.bo.cookie)).status).toBe(204);

    expect(await lists()).toEqual(before);
  });

  it("shows a change in the next read of every practitioner, the list's and the opened exercise's", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    expect((await send(routes, changeRoute, w.plain.id, w.bo.cookie)).status).toBe(204);

    for (const { cookie } of [w.bo, w.cas, w.owner]) {
      const entry = (await listOf(routes, cookie, 'all')).find(({ id }) => id === w.plain.id);
      expect(entry).toMatchObject({
        name: 'Zijplank',
        measure: 'seconds',
        creatorName: 'Bo Proef',
      });
      const opened = await routes.call('GET', exerciseOf(w.plain.id), cookie);
      expect(exerciseResponseSchema.parse(await opened.json())).toMatchObject({
        ...changed,
        creatorName: 'Bo Proef',
        archived: false,
      });
    }
  });
});
