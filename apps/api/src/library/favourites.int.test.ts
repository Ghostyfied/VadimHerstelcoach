import { randomUUID } from 'node:crypto';
import { exerciseListResponseSchema, exerciseResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { ownerRows } from '../../test-support/databases.ts';
import { makeExercise, makeFavourite, twoOrganisations } from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  cookieOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  notPractitioners,
} from '../../test-support/route-tests.ts';
import { signInAs } from '../../test-support/sign-in.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-16T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const earlier = new Date('2026-12-01T09:00:00.000Z');
const minute = 60_000;

/**
 * Two organisations. In the first: Bo, a practitioner, with an exercise; Cas, a colleague, with an
 * exercise and an archived one; the owner; a client. In the second: a practitioner with an
 * exercise they marked a favourite.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const bo = await signInAs(first, 'practitioner', { clock, account: { name: 'Bo Proef' } });
  const cas = await signInAs(first, 'practitioner', { clock, account: { name: 'Cas Collega' } });
  const owner = await signInAs(first, 'owner', { clock, account: { name: 'Olga Eigenaar' } });
  const client = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const own = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const colleagues = await makeExercise(cas.account, { name: 'Brug' });
  const archived = await makeExercise(cas.account, { name: 'Plank', archivedAt });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    account: { name: 'Els Elders' },
  });
  const elsewhereExercise = await makeExercise(elsewhere.account, { name: 'Opstappen' });
  await makeFavourite(elsewhereExercise, elsewhere.account, { createdAt: earlier });
  return {
    first,
    second,
    bo,
    cas,
    owner,
    client,
    own,
    colleagues,
    archived,
    elsewhere,
    elsewhereExercise,
  };
}

type World = Awaited<ReturnType<typeof practice>>;

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

type Routes = Awaited<ReturnType<typeof setUp>>;

type State = Awaited<ReturnType<typeof bothOf>>;

type Mark = Record<string, unknown>;

const favouriteOf = (id: string): string => `/api/exercises/${id}/favourite`;

/** A mark as the owner role reads it. */
const markRow = (
  w: World,
  exercise: { readonly id: string },
  practitioner: { readonly account: { readonly id: string } },
  createdAt: Date,
): Mark => ({
  organisation_id: w.first.id,
  exercise_id: exercise.id,
  practitioner_account_id: practitioner.account.id,
  created_at: createdAt,
});

/** Marks in the order of the table's key, which is how the owner role's rows are read. */
const inKeyOrder = (marks: Mark[]): Mark[] =>
  [...marks].sort((a, b) =>
    `${a.exercise_id},${a.practitioner_account_id}` <
    `${b.exercise_id},${b.practitioner_account_id}`
      ? -1
      : 1,
  );

/** `state` with the first organisation's favourite marks `marks`, and nothing else changed. */
function withMarks(state: State, marks: Mark[]): State {
  return { ...state, first: { ...state.first, exercise_favourites: inKeyOrder(marks) } };
}

/** The ids of the list as the practitioner of `cookie` reads it at `query`. */
async function idsOf(routes: Routes, cookie: string, query: string): Promise<string[]> {
  const response = await routes.call('GET', `/api/exercises?${query}`, cookie);
  expect(response.status).toBe(200);
  return exerciseListResponseSchema.parse(await response.json()).exercises.map(({ id }) => id);
}

/** The favourite mark of the list's entry and of the opened exercise, as the practitioner of `cookie` reads them. */
async function markSeenBy(routes: Routes, cookie: string, id: string) {
  const listed = await routes.call('GET', '/api/exercises?filter=all', cookie);
  const entry = exerciseListResponseSchema
    .parse(await listed.json())
    .exercises.find((exercise) => exercise.id === id);
  const opened = await routes.call('GET', `/api/exercises/${id}`, cookie);
  return {
    listed: entry?.favourite,
    opened: exerciseResponseSchema.parse(await opened.json()).favourite,
  };
}

describe('PUT /api/exercises/:exerciseId/favourite', () => {
  it.each([
    ['Bo', 'an own exercise', 'bo', 'own'],
    ['Bo', "a colleague's exercise", 'bo', 'colleagues'],
    ['the owner', "a colleague's exercise", 'owner', 'colleagues'],
  ] as const)(
    "for %s on %s, stores the caller's mark at the clock's time, answers 204 and changes nothing else",
    async (_who, _what, callerOf, exerciseOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      clock.advance(7 * minute);

      const response = await routes.call('PUT', favouriteOf(w[exerciseOf].id), w[callerOf].cookie);

      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
      expect(await bothOf(w.first, w.second)).toEqual(
        withMarks(before, [markRow(w, w[exerciseOf], w[callerOf], clock.now())]),
      );
    },
  );

  it('answers 204 to a second mark of the same exercise, and keeps the one mark as it was', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    expect((await routes.call('PUT', favouriteOf(w.own.id), w.bo.cookie)).status).toBe(204);
    clock.advance(7 * minute);
    const again = await routes.call('PUT', favouriteOf(w.own.id), w.bo.cookie);

    expect(again.status).toBe(204);
    expect(await bothOf(w.first, w.second)).toEqual(
      withMarks(before, [markRow(w, w.own, w.bo, moment)]),
    );
  });

  it("writes the mark for the caller alone, whatever account the body or the query names, and leaves a colleague's mark on the exercise as it was", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const casMark = markRow(w, w.own, w.cas, earlier);
    await makeFavourite(w.own, w.cas.account, { createdAt: earlier });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call(
      'PUT',
      `${favouriteOf(w.own.id)}?practitionerAccountId=${w.cas.account.id}`,
      w.bo.cookie,
      { practitionerAccountId: w.cas.account.id, accountId: w.cas.account.id },
    );

    expect(response.status).toBe(204);
    expect(await bothOf(w.first, w.second)).toEqual(
      withMarks(before, [casMark, markRow(w, w.own, w.bo, moment)]),
    );
  });
});

describe('DELETE /api/exercises/:exerciseId/favourite', () => {
  it("removes the caller's mark, answers 204, and leaves a colleague's mark on the same exercise as it was", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const casMark = markRow(w, w.own, w.cas, earlier);
    await makeFavourite(w.own, w.cas.account, { createdAt: earlier });
    await makeFavourite(w.own, w.bo.account);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('DELETE', favouriteOf(w.own.id), w.bo.cookie);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(before.first.exercise_favourites).toHaveLength(2);
    expect(await bothOf(w.first, w.second)).toEqual(withMarks(before, [casMark]));
  });

  it("answers 204 for an exercise the caller has not marked, whatever account the query names, and changes nothing, a colleague's mark included", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeFavourite(w.own, w.cas.account, { createdAt: earlier });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call(
      'DELETE',
      `${favouriteOf(w.own.id)}?practitionerAccountId=${w.cas.account.id}`,
      w.bo.cookie,
    );

    expect(response.status).toBe(204);
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('what each practitioner reads of a mark', () => {
  it("shows a mark to its practitioner alone — in the list, the opened exercise and the favourites filter — on an own exercise and a colleague's, and no more once it is removed", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    for (const exercise of [w.own, w.colleagues]) {
      expect((await routes.call('PUT', favouriteOf(exercise.id), w.bo.cookie)).status).toBe(204);
    }

    // Brug before Kniebuiging: the list's order of names.
    expect(await idsOf(routes, w.bo.cookie, 'filter=favourites')).toEqual([
      w.colleagues.id,
      w.own.id,
    ]);
    for (const exercise of [w.own, w.colleagues]) {
      expect(await markSeenBy(routes, w.bo.cookie, exercise.id)).toEqual({
        listed: true,
        opened: true,
      });
      for (const other of [w.cas, w.owner]) {
        expect(await markSeenBy(routes, other.cookie, exercise.id)).toEqual({
          listed: false,
          opened: false,
        });
      }
    }
    for (const other of [w.cas, w.owner]) {
      expect(await idsOf(routes, other.cookie, 'filter=favourites')).toEqual([]);
    }

    expect((await routes.call('DELETE', favouriteOf(w.own.id), w.bo.cookie)).status).toBe(204);

    expect(await idsOf(routes, w.bo.cookie, 'filter=favourites')).toEqual([w.colleagues.id]);
    expect(await markSeenBy(routes, w.bo.cookie, w.own.id)).toEqual({
      listed: false,
      opened: false,
    });
  });
});

describe('a mark and an archived exercise', () => {
  it.each([
    ['a practitioner', 'bo'],
    ["the exercise's creator", 'cas'],
    ['the owner', 'owner'],
  ] as const)(
    'answers %s conflict to a new mark on an archived exercise, and changes nothing',
    async (_who, callerOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call('PUT', favouriteOf(w.archived.id), w[callerOf].cookie);

      await expectRefused(response, 409, 'conflict');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it('removes a mark made before the exercise was archived, and answers 204', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeFavourite(w.archived, w.bo.account);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('DELETE', favouriteOf(w.archived.id), w.bo.cookie);

    expect(response.status).toBe(204);
    expect(before.first.exercise_favourites).toHaveLength(1);
    expect(await bothOf(w.first, w.second)).toEqual(withMarks(before, []));
  });

  it('keeps a mark through archiving, leaves the exercise out of the favourites while it is archived, and lists it there again after unarchiving', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    expect((await routes.call('PUT', favouriteOf(w.own.id), w.bo.cookie)).status).toBe(204);
    const marks = await ownerRows('exercise_favourites', w.first);
    expect(marks).toEqual([markRow(w, w.own, w.bo, moment)]);

    clock.advance(7 * minute);
    const archived = await routes.call('POST', `/api/exercises/${w.own.id}/archive`, w.bo.cookie);
    expect(archived.status).toBe(204);

    expect(await ownerRows('exercise_favourites', w.first)).toEqual(marks);
    expect(await idsOf(routes, w.bo.cookie, 'filter=favourites')).toEqual([]);
    expect(await idsOf(routes, w.bo.cookie, 'filter=archived')).toEqual([w.own.id, w.archived.id]);
    const opened = await routes.call('GET', `/api/exercises/${w.own.id}`, w.bo.cookie);
    expect(exerciseResponseSchema.parse(await opened.json())).toMatchObject({
      archived: true,
      favourite: true,
    });

    const unarchived = await routes.call(
      'POST',
      `/api/exercises/${w.own.id}/unarchive`,
      w.bo.cookie,
    );
    expect(unarchived.status).toBe(204);

    expect(await ownerRows('exercise_favourites', w.first)).toEqual(marks);
    expect(await idsOf(routes, w.bo.cookie, 'filter=favourites')).toEqual([w.own.id]);
  });
});

const methods = ['PUT', 'DELETE'] as const;

describe('marking and unmarking, by those who may not', () => {
  it.each(
    methods.flatMap((method) =>
      notPractitioners.map(([who, status, code]) => ({ method, who, status, code })),
    ),
  )(
    'answers $method $code for $who, and changes nothing',
    async ({ method, who, status, code }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await makeFavourite(w.colleagues, w.bo.account);
      const cookie = await cookieOf(who, w.first, clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(method, favouriteOf(w.colleagues.id), cookie);

      await expectRefused(response, status, code);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each(methods)(
    'answers %s not_found to a practitioner of another organisation for each exercise of this one, changes neither organisation, and serves them their own',
    async (method) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await makeFavourite(w.colleagues, w.bo.account);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      for (const exercise of [w.own, w.colleagues, w.archived]) {
        const response = await routes.call(method, favouriteOf(exercise.id), w.elsewhere.cookie);
        await expectRefused(response, 404, 'not_found');
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);

      const own = await routes.call(
        method,
        favouriteOf(w.elsewhereExercise.id),
        w.elsewhere.cookie,
      );
      expect(own.status).toBe(204);
      expect((await bothOf(w.first, w.second)).first).toEqual(before.first);
    },
  );

  it.each(methods)(
    "answers %s not_found to a practitioner for another organisation's exercise, and leaves its mark as it was",
    async (method) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);
      expect(before.second.exercise_favourites).toHaveLength(1);

      const response = await routes.call(method, favouriteOf(w.elsewhereExercise.id), w.bo.cookie);

      await expectRefused(response, 404, 'not_found');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each(
    methods.flatMap((method) => [
      { method, what: 'an id that is no exercise', idOf: (_w: World): string => randomUUID() },
      { method, what: 'a text that is not an id', idOf: (_w: World): string => 'oefening' },
      { method, what: 'an id in capitals', idOf: (w: World): string => w.own.id.toUpperCase() },
    ]),
  )('answers $method not_found for $what, and changes nothing', async ({ method, idOf }) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeFavourite(w.own, w.bo.account);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call(method, favouriteOf(idOf(w)), w.bo.cookie);

    await expectRefused(response, 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});
