import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import {
  makeExercise,
  makeFavourite,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type PractitionerScope } from '../access/authorise.ts';
import { deleteFavourite, insertFavourite } from './favourites.data.ts';

const moment = new Date('2026-12-16T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const earlier = new Date('2026-12-01T09:00:00.000Z');
const clock = testClock(moment);

/** A signed-in practitioner of `organisation`. */
const signedIn = (organisation: Organisation): Promise<SignedIn> =>
  signInAs(organisation, 'practitioner', { clock });

/** The scope `authorise.practitioner` gives the signed-in practitioner. */
const scopeOf = (practitioner: SignedIn): PractitionerScope =>
  authorise.practitioner(actorOf(practitioner));

/**
 * In the first of two organisations: Bo and a colleague, Bo with an exercise and the colleague with
 * one and an archived one; the colleague marked Bo's exercise. In the second: a practitioner with an
 * exercise they marked.
 */
async function favouritesScene() {
  const [first, second] = await twoOrganisations();
  const bo = await signedIn(first);
  const colleague = await signedIn(first);
  const own = await makeExercise(bo.account, { name: 'Kniebuiging' });
  const colleagues = await makeExercise(colleague.account, { name: 'Brug' });
  const archived = await makeExercise(colleague.account, { name: 'Plank', archivedAt });
  await makeFavourite(own, colleague.account, { createdAt: earlier });
  const elsewhereActor = await signedIn(second);
  const elsewhere = await makeExercise(elsewhereActor.account, { name: 'Opstappen' });
  await makeFavourite(elsewhere, elsewhereActor.account, { createdAt: earlier });
  return { first, second, bo, colleague, own, colleagues, archived, elsewhereActor, elsewhere };
}

type Scene = Awaited<ReturnType<typeof favouritesScene>>;

/** Both organisations' favourite marks, read through the owner role. */
async function marksOf(s: Scene) {
  return {
    first: await ownerRows('exercise_favourites', s.first),
    second: await ownerRows('exercise_favourites', s.second),
  };
}

/** The marks of one organisation as their key, the exercise's id and the practitioner's. */
async function keysOf(organisation: Organisation) {
  return (await ownerRows('exercise_favourites', organisation)).map((row) => [
    row.exercise_id,
    row.practitioner_account_id,
  ]);
}

/** A mark as the owner role reads it. */
const markRow = (
  organisation: Organisation,
  exercise: { readonly id: string },
  practitioner: SignedIn,
  createdAt: Date,
) => ({
  organisation_id: organisation.id,
  exercise_id: exercise.id,
  practitioner_account_id: practitioner.account.id,
  created_at: createdAt,
});

describe('insertFavourite', () => {
  it.each([
    ['an own exercise', 'own'],
    ["a colleague's exercise", 'colleagues'],
  ] as const)(
    "stores, for %s, the scope's practitioner's mark at the time given, in the exercise's organisation, and nothing else",
    async (_what, exerciseOf) => {
      const s = await favouritesScene();
      const exercise = s[exerciseOf];
      const before = await marksOf(s);

      await inOrganisation(s.first, (ctx) =>
        insertFavourite(ctx, scopeOf(s.bo), exercise.id, moment),
      );

      const after = await marksOf(s);
      expect(after.second).toEqual(before.second);
      expect(after.first).toHaveLength(before.first.length + 1);
      expect(after.first).toEqual(
        expect.arrayContaining([...before.first, markRow(s.first, exercise, s.bo, moment)]),
      );
    },
  );

  it('keeps a mark that is there already as it was, its time included', async () => {
    const s = await favouritesScene();
    const scope = scopeOf(s.colleague);
    const before = await marksOf(s);

    await inOrganisation(s.first, (ctx) => insertFavourite(ctx, scope, s.own.id, moment));

    expect(await marksOf(s)).toEqual(before);
    expect(before.first).toEqual([markRow(s.first, s.own, s.colleague, earlier)]);
  });

  it('leaves the mark of another practitioner on the same exercise as it was', async () => {
    const s = await favouritesScene();

    await inOrganisation(s.first, (ctx) => insertFavourite(ctx, scopeOf(s.bo), s.own.id, moment));

    expect(await ownerRows('exercise_favourites', s.first)).toEqual(
      expect.arrayContaining([
        markRow(s.first, s.own, s.colleague, earlier),
        markRow(s.first, s.own, s.bo, moment),
      ]),
    );
    expect(await keysOf(s.first)).toHaveLength(2);
  });

  // Refusing a new mark on an archived exercise is the service's rule; a mark that meets an
  // archiving at the same moment is kept, as every mark is kept through archiving.
  it('stores a mark on an archived exercise, which the service refuses before it gets here', async () => {
    const s = await favouritesScene();

    await inOrganisation(s.first, (ctx) =>
      insertFavourite(ctx, scopeOf(s.bo), s.archived.id, moment),
    );

    expect(await keysOf(s.first)).toContainEqual([s.archived.id, s.bo.account.id]);
  });
});

describe('deleteFavourite', () => {
  it("removes the scope's practitioner's mark, and leaves another practitioner's on the same exercise", async () => {
    const s = await favouritesScene();
    await makeFavourite(s.own, s.bo.account);

    await inOrganisation(s.first, (ctx) => deleteFavourite(ctx, scopeOf(s.bo), s.own.id));

    expect(await ownerRows('exercise_favourites', s.first)).toEqual([
      markRow(s.first, s.own, s.colleague, earlier),
    ]);
  });

  it('removes a mark from an archived exercise', async () => {
    const s = await favouritesScene();
    await makeFavourite(s.archived, s.bo.account);
    const before = await marksOf(s);

    await inOrganisation(s.first, (ctx) => deleteFavourite(ctx, scopeOf(s.bo), s.archived.id));

    expect(await marksOf(s)).toEqual({
      ...before,
      first: before.first.filter((row) => row.exercise_id !== s.archived.id),
    });
    expect(before.first).toHaveLength(2);
  });

  it("changes nothing when the scope's practitioner has no mark on the exercise", async () => {
    const s = await favouritesScene();
    const before = await marksOf(s);

    await inOrganisation(s.first, (ctx) => deleteFavourite(ctx, scopeOf(s.bo), s.own.id));

    expect(await marksOf(s)).toEqual(before);
  });
});

describe("the second organisation's favourite marks", () => {
  it("are neither written nor removed from the first organisation's context, whatever the scope", async () => {
    const s = await favouritesScene();
    const before = await marksOf(s);
    const scopes = [scopeOf(s.bo), scopeOf(s.elsewhereActor)];

    await inOrganisation(s.first, async (ctx) => {
      for (const scope of scopes) {
        await insertFavourite(ctx, scope, s.elsewhere.id, moment);
        await deleteFavourite(ctx, scope, s.elsewhere.id);
      }
    });

    expect(await marksOf(s)).toEqual(before);
  });

  it("is refused by the database, writing nothing, for the second organisation's practitioner on the first's exercise", async () => {
    const s = await favouritesScene();
    const before = await marksOf(s);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        insertFavourite(ctx, scopeOf(s.elsewhereActor), s.colleagues.id, moment),
      ),
    );

    // No account of the first organisation has that id: the mark's foreign key refuses it.
    expect(refused.code).toBe('23503');
    expect(await marksOf(s)).toEqual(before);
  });

  it("are removed from their own organisation's context, which the first's marks are not", async () => {
    const s = await favouritesScene();
    const before = await marksOf(s);

    await inOrganisation(s.second, (ctx) =>
      deleteFavourite(ctx, scopeOf(s.elsewhereActor), s.elsewhere.id),
    );

    expect(await marksOf(s)).toEqual({ first: before.first, second: [] });
  });
});

describe.each([
  [
    'insertFavourite',
    (ctx: Parameters<typeof insertFavourite>[0], scope: PractitionerScope, id: string) =>
      insertFavourite(ctx, scope, id, moment),
  ],
  ['deleteFavourite', deleteFavourite],
] as const)('%s, with a forged scope', (_name, write) => {
  it('refuses, before any query, a value that is not the real PractitionerScope', async () => {
    const s = await favouritesScene();
    await makeFavourite(s.colleagues, s.bo.account);
    const before = await marksOf(s);
    const scope = scopeOf(s.bo);
    const forged: unknown[] = [
      { ...scope },
      { organisation: scope.organisation, practitionerId: scope.practitionerId },
      authorise.exerciseChange(actorOf(s.bo), s.own),
    ];

    const refusals = [];
    for (const wrong of forged) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          write(ctx, wrong as PractitionerScope, s.colleagues.id),
        ),
      );
    }

    expect(refusals).toEqual(Array(3).fill(new Error('Not a practitioner scope.')));
    expect(await marksOf(s)).toEqual(before);
  });
});
