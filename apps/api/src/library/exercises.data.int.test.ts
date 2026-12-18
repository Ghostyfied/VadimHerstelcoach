import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRow,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Exercise,
  makeAccount,
  makeExercise,
  makeFavourite,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import type { Actor } from '../access/actor.ts';
import {
  authorise,
  type ClientSelfScope,
  type ExerciseChangeScope,
  type PractitionerScope,
} from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import {
  archiveExercise,
  changeExercise,
  exerciseById,
  exerciseVideoForClient,
  insertExercise,
  listExercises,
  storeUpload,
  unarchiveExercise,
  updateVideoLink,
} from './exercises.data.ts';

const moment = new Date('2026-12-16T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const clock = testClock(moment);

/** A signed-in practitioner of `organisation` — the owner when `owner` — named `name`. */
async function signedIn(organisation: Organisation, name: string, owner = false): Promise<Actor> {
  return actorOf(
    await signInAs(organisation, owner ? 'owner' : 'practitioner', {
      clock,
      account: { name },
    }),
  );
}

/** The creator of an exercise, as the factory takes it. */
function creatorOf(actor: Actor, organisation: Organisation) {
  return { id: actor.account.id, organisationId: organisation.id };
}

/** Gives the exercise the id `id`, through the owner role: what lets a test fix the order of ids. */
async function withId(exercise: Exercise, id: string): Promise<Exercise> {
  await workerOwnerPool().query('update exercises set id = $1 where id = $2', [id, exercise.id]);
  return { ...exercise, id };
}

/**
 * In the first of two organisations: Bo, a practitioner, with a plain exercise, one with
 * instructions and a link, and an archived one; Kim, whose account is deactivated, with an
 * exercise whose video was uploaded. In the second: a practitioner with an exercise of the same
 * name as Bo's, and an archived one.
 */
async function libraryScene() {
  const [first, second] = await twoOrganisations();
  const bo = await signedIn(first, 'Bo Proef');
  const kim = await makeAccount(first, {
    role: 'practitioner',
    name: 'Kim Oud',
    state: 'deactivated',
  });
  const plain = await makeExercise(creatorOf(bo, first), { name: 'Kniebuiging' });
  const linked = await makeExercise(creatorOf(bo, first), {
    name: 'Brug',
    measure: 'seconds',
    instructions: 'Langzaam omhoog, twee tellen vasthouden.',
    videoSite: 'youtube',
    videoRef: 'dQw4w9WgXcQ',
  });
  const archived = await makeExercise(creatorOf(bo, first), { name: 'Plank', archivedAt });
  const uploaded = await makeExercise(kim, {
    name: 'Hielheffen',
    measure: 'weighted_repetitions',
    videoId: randomUUID(),
    videoState: 'ready',
    videoUploadedAt: archivedAt,
  });
  const elsewhereActor = await signedIn(second, 'Elders Proef');
  const elsewhere = await makeExercise(creatorOf(elsewhereActor, second), {
    name: 'Kniebuiging',
  });
  const elsewhereArchived = await makeExercise(creatorOf(elsewhereActor, second), {
    name: 'Plank',
    archivedAt,
  });
  return {
    first,
    second,
    bo,
    kim,
    plain,
    linked,
    archived,
    uploaded,
    elsewhereActor,
    elsewhere,
    elsewhereArchived,
  };
}

type Scene = Awaited<ReturnType<typeof libraryScene>>;

function list(
  s: { first: Organisation },
  scope: PractitionerScope,
  query: Parameters<typeof listExercises>[2],
) {
  return inOrganisation(s.first, (ctx) => listExercises(ctx, scope, query));
}

describe('listExercises', () => {
  it('lists every exercise of the organisation that is not archived, each with its creator, a deactivated one included, and the kind of its video', async () => {
    const s = await libraryScene();

    const listed = await list(s, authorise.practitioner(s.bo), { filter: 'all' });

    expect(listed).toEqual([
      {
        id: s.linked.id,
        name: 'Brug',
        measure: 'seconds',
        creatorName: 'Bo Proef',
        video: 'link',
        favourite: false,
        archived: false,
      },
      {
        id: s.uploaded.id,
        name: 'Hielheffen',
        measure: 'weighted_repetitions',
        creatorName: 'Kim Oud',
        video: 'upload',
        favourite: false,
        archived: false,
      },
      {
        id: s.plain.id,
        name: 'Kniebuiging',
        measure: 'repetitions',
        creatorName: 'Bo Proef',
        video: 'none',
        favourite: false,
        archived: false,
      },
    ]);
  });

  it('marks an uploaded video as an upload in every state, being prepared and failed included', async () => {
    const s = await libraryScene();
    const preparing = await makeExercise(creatorOf(s.bo, s.first), {
      name: 'Opdrukken',
      videoId: randomUUID(),
      videoState: 'being_prepared',
      videoUploadedAt: archivedAt,
    });
    const failed = await makeExercise(creatorOf(s.bo, s.first), {
      name: 'Opstappen',
      videoId: randomUUID(),
      videoState: 'failed',
      videoUploadedAt: archivedAt,
    });

    const listed = await list(s, authorise.practitioner(s.bo), { filter: 'all' });

    expect(
      listed.filter(({ id }) => id === preparing.id || id === failed.id).map(({ video }) => video),
    ).toEqual(['upload', 'upload']);
  });

  it("lists under mine only the scope's practitioner's exercises that are not archived", async () => {
    const s = await libraryScene();

    const mine = await list(s, authorise.practitioner(s.bo), { filter: 'mine' });

    expect(mine.map(({ id }) => id)).toEqual([s.linked.id, s.plain.id]);
  });

  it('lists under mine nothing for a practitioner who made no exercise, though colleagues did', async () => {
    const s = await libraryScene();
    const newcomer = await signedIn(s.first, 'Nieuw Proef');

    expect(await list(s, authorise.practitioner(newcomer), { filter: 'mine' })).toEqual([]);
  });

  it("lists under archived only the organisation's archived exercises, whoever made them", async () => {
    const s = await libraryScene();
    const colleague = await signedIn(s.first, 'Collega Proef');

    const archived = await list(s, authorise.practitioner(colleague), { filter: 'archived' });

    expect(archived).toEqual([
      {
        id: s.archived.id,
        name: 'Plank',
        measure: 'repetitions',
        creatorName: 'Bo Proef',
        video: 'none',
        favourite: false,
        archived: true,
      },
    ]);
  });

  it("reads the scope's practitioner's favourite mark, on an own exercise and a colleague's, and never a colleague's mark", async () => {
    const s = await libraryScene();
    const colleague = await signedIn(s.first, 'Collega Proef');
    // Brug is marked by both, Hielheffen (Kim's) by Bo, Kniebuiging by the colleague alone.
    await makeFavourite(s.linked, s.bo.account);
    await makeFavourite(s.linked, colleague.account);
    await makeFavourite(s.uploaded, s.bo.account);
    await makeFavourite(s.plain, colleague.account);
    await makeFavourite(s.archived, s.bo.account);
    const marks = (listed: Awaited<ReturnType<typeof listExercises>>) =>
      listed.map(({ id, favourite }) => [id, favourite]);

    const bos = await list(s, authorise.practitioner(s.bo), { filter: 'all' });
    const colleagues = await list(s, authorise.practitioner(colleague), { filter: 'all' });
    const bosArchived = await list(s, authorise.practitioner(s.bo), { filter: 'archived' });
    const colleaguesArchived = await list(s, authorise.practitioner(colleague), {
      filter: 'archived',
    });

    expect(marks(bos)).toEqual([
      [s.linked.id, true],
      [s.uploaded.id, true],
      [s.plain.id, false],
    ]);
    expect(marks(colleagues)).toEqual([
      [s.linked.id, true],
      [s.uploaded.id, false],
      [s.plain.id, true],
    ]);
    expect(marks(bosArchived)).toEqual([[s.archived.id, true]]);
    expect(marks(colleaguesArchived)).toEqual([[s.archived.id, false]]);
  });

  it("lists under favourites only the exercises the scope's practitioner marked that are not archived, on an own exercise and a colleague's", async () => {
    const s = await libraryScene();
    const colleague = await signedIn(s.first, 'Collega Proef');
    const newcomer = await signedIn(s.first, 'Nieuw Proef');
    // Bo marked Brug (Bo's own), Hielheffen (Kim's) and the archived Plank; the colleague
    // marked Brug and Kniebuiging.
    await makeFavourite(s.linked, s.bo.account);
    await makeFavourite(s.uploaded, s.bo.account);
    await makeFavourite(s.archived, s.bo.account);
    await makeFavourite(s.linked, colleague.account);
    await makeFavourite(s.plain, colleague.account);

    const bos = await list(s, authorise.practitioner(s.bo), { filter: 'favourites' });
    const colleagues = await list(s, authorise.practitioner(colleague), { filter: 'favourites' });
    const newcomers = await list(s, authorise.practitioner(newcomer), { filter: 'favourites' });

    expect(bos).toEqual([
      {
        id: s.linked.id,
        name: 'Brug',
        measure: 'seconds',
        creatorName: 'Bo Proef',
        video: 'link',
        favourite: true,
        archived: false,
      },
      {
        id: s.uploaded.id,
        name: 'Hielheffen',
        measure: 'weighted_repetitions',
        creatorName: 'Kim Oud',
        video: 'upload',
        favourite: true,
        archived: false,
      },
    ]);
    expect(colleagues.map(({ id }) => id)).toEqual([s.linked.id, s.plain.id]);
    expect(newcomers).toEqual([]);
  });

  it('searches within the favourites', async () => {
    const s = await libraryScene();
    const colleague = await signedIn(s.first, 'Collega Proef');
    await makeFavourite(s.linked, s.bo.account);
    await makeFavourite(s.uploaded, s.bo.account);
    await makeFavourite(s.plain, colleague.account);
    const scope = authorise.practitioner(s.bo);

    expect(
      (await list(s, scope, { filter: 'favourites', search: 'VASTHOUDEN' })).map(({ id }) => id),
    ).toEqual([s.linked.id]);
    expect(
      (await list(s, scope, { filter: 'favourites', search: 'hiel' })).map(({ id }) => id),
    ).toEqual([s.uploaded.id]);
    // Kniebuiging is the colleague's favourite, not Bo's.
    expect(
      (await list(s, scope, { filter: 'favourites', search: 'knie' })).map(({ id }) => id),
    ).toEqual([]);
  });

  it('orders by the name without regard to capitals, then by id, the same on every read', async () => {
    const [first] = await twoOrganisations();
    const bo = await signedIn(first, 'Bo Proef');
    // Twelve exercises, enough that the database's sort does not keep the order it was handed,
    // given ids that fall as they are inserted, and capitals that a plain order by name would
    // sort another way.
    const names = [
      'brug',
      'Alpha',
      'BRUG',
      'alpha',
      'Brug',
      'ALPHA',
      'brug',
      'aLpha',
      'Gamma',
      'alpha',
      'Brug',
      'alpha',
    ];
    const made: Exercise[] = [];
    for (const [index, name] of names.entries()) {
      const exercise = await makeExercise(creatorOf(bo, first), { name });
      const id = `00000000-0000-4000-8000-0000000000${(12 - index).toString(16).padStart(2, '0')}`;
      made.push(await withId(exercise, id));
    }
    // The places in `names`: each name's exercises by rising id, which is falling place.
    const expected = [11, 9, 7, 5, 3, 1, 10, 6, 4, 2, 0, 8].map((place) => made[place]?.id);

    const reads = [];
    for (let read = 0; read < 3; read += 1) {
      const listed = await list({ first }, authorise.practitioner(bo), { filter: 'all' });
      reads.push(listed.map(({ id }) => id));
    }

    expect(reads).toEqual([expected, expected, expected]);
  });

  it('searches the name and the instructions without regard to capitals, within the filter', async () => {
    const s = await libraryScene();
    const scope = authorise.practitioner(s.bo);

    expect((await list(s, scope, { filter: 'all', search: 'KNIE' })).map(({ id }) => id)).toEqual([
      s.plain.id,
    ]);
    expect(
      (await list(s, scope, { filter: 'all', search: 'tellen VAST' })).map(({ id }) => id),
    ).toEqual([s.linked.id]);
    expect((await list(s, scope, { filter: 'all', search: 'plank' })).map(({ id }) => id)).toEqual(
      [],
    );
    expect(
      (await list(s, scope, { filter: 'archived', search: 'pLaNk' })).map(({ id }) => id),
    ).toEqual([s.archived.id]);
    expect((await list(s, scope, { filter: 'mine', search: 'hiel' })).map(({ id }) => id)).toEqual(
      [],
    );
  });

  it('lists every exercise of the filter for an empty search', async () => {
    const s = await libraryScene();

    const listed = await list(s, authorise.practitioner(s.bo), { filter: 'all', search: '' });

    expect(listed.map(({ id }) => id)).toEqual([s.linked.id, s.uploaded.id, s.plain.id]);
  });

  it.each([
    ['50%', 'Squat 50% gewicht', 'Squat 500 gewicht'],
    ['a_b', 'Stap a_b', 'Stap axb'],
    ['a\\b', 'Stap a\\b', 'Stap ab'],
    ['\\', 'Stap \\ terug', 'Stap terug'],
    ['%', 'Honderd %', 'Honderd'],
  ])(
    'treats the search %s as plain text: it finds "%s" and not "%s"',
    async (search, found, notFound) => {
      const [first] = await twoOrganisations();
      const bo = await signedIn(first, 'Bo Proef');
      const inName = await makeExercise(creatorOf(bo, first), { name: found });
      const inInstructions = await makeExercise(creatorOf(bo, first), {
        name: 'Zonder naam',
        instructions: `Eerst ${found}.`,
      });
      await makeExercise(creatorOf(bo, first), {
        name: notFound,
        instructions: `Eerst ${notFound}.`,
      });

      const listed = await list({ first }, authorise.practitioner(bo), { filter: 'all', search });

      expect(listed.map(({ id }) => id)).toEqual([inName.id, inInstructions.id]);
    },
  );

  it("reads none of the second organisation's exercises under any filter or search", async () => {
    const s = await libraryScene();
    await makeFavourite(s.elsewhere, s.elsewhereActor.account);
    const scope = authorise.practitioner(s.bo);
    const theirs = [s.elsewhere.id, s.elsewhereArchived.id];

    const listed = [
      ...(await list(s, scope, { filter: 'all' })),
      ...(await list(s, scope, { filter: 'mine' })),
      ...(await list(s, scope, { filter: 'favourites' })),
      ...(await list(s, scope, { filter: 'archived' })),
      ...(await list(s, scope, { filter: 'all', search: 'Kniebuiging' })),
      ...(await list(s, scope, { filter: 'archived', search: 'Plank' })),
    ];

    expect(listed.filter(({ id }) => theirs.includes(id))).toEqual([]);
  });

  it("lists, from the second organisation's context, only its own exercises and favourites", async () => {
    const s = await libraryScene();
    await makeFavourite(s.elsewhere, s.elsewhereActor.account);
    await makeFavourite(s.plain, s.bo.account);
    const scope = authorise.practitioner(s.elsewhereActor);

    const [all, favourites] = await inOrganisation(s.second, async (ctx) => [
      await listExercises(ctx, scope, { filter: 'all' }),
      await listExercises(ctx, scope, { filter: 'favourites' }),
    ]);

    expect(all.map(({ id }) => id)).toEqual([s.elsewhere.id]);
    expect(favourites.map(({ id, favourite }) => [id, favourite])).toEqual([
      [s.elsewhere.id, true],
    ]);
  });

  it('refuses, before any query, a filter it does not know rather than listing without one', async () => {
    const s = await libraryScene();
    const scope = authorise.practitioner(s.bo);

    const refusals = [];
    for (const filter of ['everything', 'FAVOURITES', '']) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          listExercises(ctx, scope, { filter: filter as 'all' }),
        ),
      );
    }

    expect(refusals).toEqual(Array(3).fill(new Error('Not a filter of the list.')));
  });

  it('refuses, before any query, a value that is not the real PractitionerScope', async () => {
    const s = await libraryScene();
    const scope = authorise.practitioner(s.bo);
    const forged: unknown[] = [
      { ...scope },
      { organisation: scope.organisation, practitionerId: scope.practitionerId },
      authorise.exerciseChange(s.bo, s.plain),
    ];

    const refusals = [];
    for (const wrong of forged) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          listExercises(ctx, wrong as PractitionerScope, { filter: 'mine' }),
        ),
      );
    }

    expect(refusals).toEqual(Array(3).fill(new Error('Not a practitioner scope.')));
  });
});

// Texts that are not an id in the database's form.
const notIds = [
  ['a word', 'oefening'],
  ['an empty text', ''],
  ['an id with a character too many', `${randomUUID()}0`],
  ['an id in capitals', 'C4A7E2D1-8B3F-4E5A-9C6D-2F1E0B9A8C7D'],
  ['an id without its hyphens', 'c4a7e2d18b3f4e5a9c6d2f1e0b9a8c7d'],
  ['an id with a line after it', 'c4a7e2d1-8b3f-4e5a-9c6d-2f1e0b9a8c7d\n'],
  ['SQL', "' or 1 = 1 --"],
] as const;

describe('exerciseById', () => {
  it('reads one exercise of the organisation, every column, with its creator', async () => {
    const s = await libraryScene();

    const found = await inOrganisation(s.first, (ctx) =>
      exerciseById(ctx, authorise.practitioner(s.bo), s.linked.id),
    );

    expect(found).toEqual({ ...s.linked, creatorName: 'Bo Proef', favourite: false });
  });

  it('reads an archived exercise, and one whose creator is deactivated', async () => {
    const s = await libraryScene();
    const scope = authorise.practitioner(s.bo);

    const [archived, uploaded] = await inOrganisation(s.first, async (ctx) => [
      await exerciseById(ctx, scope, s.archived.id),
      await exerciseById(ctx, scope, s.uploaded.id),
    ]);

    expect(archived).toEqual({ ...s.archived, creatorName: 'Bo Proef', favourite: false });
    expect(uploaded).toEqual({ ...s.uploaded, creatorName: 'Kim Oud', favourite: false });
  });

  it("reads the scope's practitioner's favourite mark, and never a colleague's", async () => {
    const s = await libraryScene();
    const colleague = await signedIn(s.first, 'Collega Proef');
    await makeFavourite(s.linked, s.bo.account);
    await makeFavourite(s.linked, colleague.account);
    await makeFavourite(s.plain, colleague.account);
    const bo = authorise.practitioner(s.bo);
    const other = authorise.practitioner(colleague);
    const reads: [PractitionerScope, string][] = [
      [bo, s.linked.id],
      [bo, s.plain.id],
      [other, s.linked.id],
      [other, s.plain.id],
      [other, s.uploaded.id],
    ];

    const marks = await inOrganisation(s.first, async (ctx) => {
      const read = [];
      for (const [scope, id] of reads) {
        read.push((await exerciseById(ctx, scope, id))?.favourite);
      }
      return read;
    });

    expect(marks).toEqual([true, false, true, true, false]);
  });

  it("answers none for the second organisation's exercise and for an unknown id", async () => {
    const s = await libraryScene();

    const scope = authorise.practitioner(s.bo);

    const found = await inOrganisation(s.first, async (ctx) => [
      await exerciseById(ctx, scope, s.elsewhere.id),
      await exerciseById(ctx, scope, randomUUID()),
    ]);

    expect(found).toEqual([null, null]);
  });

  it('refuses, before any query, a value that is not the real PractitionerScope', async () => {
    const s = await libraryScene();
    const scope = authorise.practitioner(s.bo);
    const forged: unknown[] = [
      { ...scope },
      { organisation: scope.organisation, practitionerId: scope.practitionerId },
      authorise.exerciseChange(s.bo, s.plain),
    ];

    const refusals = [];
    for (const wrong of forged) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          exerciseById(ctx, wrong as PractitionerScope, s.plain.id),
        ),
      );
    }

    expect(refusals).toEqual(Array(3).fill(new Error('Not a practitioner scope.')));
  });

  it.each(notIds)('answers none for %s, before any query', async (_what, text) => {
    const s = await libraryScene();
    let found: unknown = 'not read';

    const scope = authorise.practitioner(s.bo);
    const refused = await refusedInAFailedTransaction(s.first, async (ctx) => {
      found = await exerciseById(ctx, scope, text);
    });

    expect(refused).toBeUndefined();
    expect(found).toBeNull();
  });
});

describe('exerciseVideoForClient', () => {
  /** The scope `authorise.clientSelf` gives a new client of `organisation`. */
  async function clientScopeIn(organisation: Organisation): Promise<ClientSelfScope> {
    return authorise.clientSelf(actorOf(await signInAs(organisation, 'client', { clock })));
  }

  it('reads only the three upload columns of any exercise of the organisation, an archived one and one whose creator is deactivated included', async () => {
    const s = await libraryScene();
    const archivedUpload = await makeExercise(creatorOf(s.bo, s.first), {
      name: 'Zijplank',
      videoId: randomUUID(),
      videoState: 'failed',
      videoUploadedAt: moment,
      archivedAt,
    });
    const scope = await clientScopeIn(s.first);

    const found = await inOrganisation(s.first, async (ctx) => [
      await exerciseVideoForClient(ctx, scope, s.uploaded.id),
      await exerciseVideoForClient(ctx, scope, archivedUpload.id),
      await exerciseVideoForClient(ctx, scope, s.linked.id),
    ]);

    expect(found).toEqual([
      { videoId: s.uploaded.videoId, videoState: 'ready', videoUploadedAt: archivedAt },
      { videoId: archivedUpload.videoId, videoState: 'failed', videoUploadedAt: moment },
      { videoId: null, videoState: null, videoUploadedAt: null },
    ]);
  });

  it("never reads the second organisation's exercise, its uploaded video included, and answers none for it and for an unknown id", async () => {
    const s = await libraryScene();
    const elsewhereUpload = await makeExercise(creatorOf(s.elsewhereActor, s.second), {
      videoId: randomUUID(),
      videoState: 'ready',
      videoUploadedAt: moment,
    });
    const scope = await clientScopeIn(s.first);

    const found = await inOrganisation(s.first, async (ctx) => [
      await exerciseVideoForClient(ctx, scope, elsewhereUpload.id),
      await exerciseVideoForClient(ctx, scope, s.elsewhere.id),
      await exerciseVideoForClient(ctx, scope, randomUUID()),
    ]);

    expect(found).toEqual([null, null, null]);
  });

  it('refuses, before any query, a value that is not the real ClientSelfScope', async () => {
    const s = await libraryScene();
    const scope = await clientScopeIn(s.first);
    const forged: unknown[] = [
      { ...scope },
      Object.create(Object.getPrototypeOf(scope), Object.getOwnPropertyDescriptors(scope)),
      { organisation: scope.organisation, clientId: scope.clientId },
      authorise.practitioner(s.bo),
    ];

    const refusals = [];
    for (const wrong of forged) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          exerciseVideoForClient(ctx, wrong as ClientSelfScope, s.uploaded.id),
        ),
      );
    }

    expect(refusals).toEqual(Array(4).fill(new Error('Not a client self scope.')));
  });

  it.each(notIds)('answers none for %s, before any query', async (_what, text) => {
    const s = await libraryScene();
    const scope = await clientScopeIn(s.first);
    let found: unknown = 'not read';

    const refused = await refusedInAFailedTransaction(s.first, async (ctx) => {
      found = await exerciseVideoForClient(ctx, scope, text);
    });

    expect(refused).toBeUndefined();
    expect(found).toBeNull();
  });
});

describe('insertExercise', () => {
  it("stores an exercise in the context's organisation, made by the scope's practitioner at the time given, and answers its id", async () => {
    const s = await libraryScene();
    const beforeSecond = await ownerRows('exercises', s.second);

    const id = await inOrganisation(s.first, (ctx) =>
      insertExercise(
        ctx,
        authorise.practitioner(s.bo),
        {
          name: 'Zijplank',
          measure: 'seconds',
          instructions: 'Heup omhoog.',
          link: null,
          copiedVideo: null,
        },
        moment,
      ),
    );

    expect(await ownerRow('exercises', id)).toEqual({
      id,
      organisation_id: s.first.id,
      name: 'Zijplank',
      measure: 'seconds',
      instructions: 'Heup omhoog.',
      created_by: s.bo.account.id,
      created_at: moment,
      archived_at: null,
      video_site: null,
      video_ref: null,
      video_key: null,
      video_id: null,
      video_state: null,
      video_uploaded_at: null,
    });
    expect(await ownerRows('exercises', s.second)).toEqual(beforeSecond);
  });

  it("stores a copied video as the exercise's uploaded video, ready, with the upload time it is given", async () => {
    const s = await libraryScene();
    const videoId = randomUUID();

    const id = await inOrganisation(s.first, (ctx) =>
      insertExercise(
        ctx,
        authorise.practitioner(s.bo),
        {
          name: 'Zijplank',
          measure: 'seconds',
          instructions: null,
          link: null,
          copiedVideo: { videoId, uploadedAt: archivedAt },
        },
        moment,
      ),
    );

    expect(await ownerRow('exercises', id)).toMatchObject({
      video_site: null,
      video_ref: null,
      video_key: null,
      video_id: videoId,
      video_state: 'ready',
      video_uploaded_at: archivedAt,
    });
  });

  it('stores only the name, measure, instructions and video of what it is handed, whatever else the value holds', async () => {
    const s = await libraryScene();
    const other = await signedIn(s.first, 'Ander Proef');
    const handed = {
      name: 'Zijplank',
      measure: 'seconds',
      instructions: null,
      link: null,
      copiedVideo: null,
      id: '00000000-0000-4000-8000-000000000001',
      createdBy: other.account.id,
      createdAt: archivedAt,
      archivedAt,
      videoSite: 'youtube',
      videoRef: 'dQw4w9WgXcQ',
    };

    const id = await inOrganisation(s.first, (ctx) =>
      insertExercise(
        ctx,
        authorise.practitioner(s.bo),
        handed as unknown as Parameters<typeof insertExercise>[2],
        moment,
      ),
    );

    expect(id).not.toBe(handed.id);
    expect(await ownerRow('exercises', id)).toMatchObject({
      created_by: s.bo.account.id,
      created_at: moment,
      archived_at: null,
      video_site: null,
      video_ref: null,
    });
  });

  it('stores no instructions as none', async () => {
    const s = await libraryScene();

    const id = await inOrganisation(s.first, (ctx) =>
      insertExercise(
        ctx,
        authorise.practitioner(s.bo),
        { name: 'Zijplank', measure: 'seconds', instructions: null, link: null, copiedVideo: null },
        moment,
      ),
    );

    expect(await ownerRow('exercises', id)).toMatchObject({ instructions: null });
  });

  it("is refused by the database, writing nothing, for the second organisation's practitioner in the first's context", async () => {
    const s = await libraryScene();
    const before = {
      first: await ownerRows('exercises', s.first),
      second: await ownerRows('exercises', s.second),
    };

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        insertExercise(
          ctx,
          authorise.practitioner(s.elsewhereActor),
          {
            name: 'Zijplank',
            measure: 'seconds',
            instructions: null,
            link: null,
            copiedVideo: null,
          },
          moment,
        ),
      ),
    );

    // The row has no organisation, which the isolation policy refuses.
    expect(refused.code).toBe('42501');
    expect({
      first: await ownerRows('exercises', s.first),
      second: await ownerRows('exercises', s.second),
    }).toEqual(before);
  });

  it('refuses, before any query, a value that is not the real PractitionerScope', async () => {
    const s = await libraryScene();
    const scope = authorise.practitioner(s.bo);
    const before = await ownerRows('exercises', s.first);
    const forged: unknown[] = [
      { ...scope },
      { organisation: scope.organisation, practitionerId: scope.practitionerId },
      authorise.exerciseChange(s.bo, s.plain),
    ];

    const refusals = [];
    for (const wrong of forged) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          insertExercise(
            ctx,
            wrong as PractitionerScope,
            {
              name: 'Zijplank',
              measure: 'seconds',
              instructions: null,
              link: null,
              copiedVideo: null,
            },
            moment,
          ),
        ),
      );
    }

    expect(refusals).toEqual(Array(3).fill(new Error('Not a practitioner scope.')));
    expect(await ownerRows('exercises', s.first)).toEqual(before);
  });
});

type Write = (ctx: OrganisationContext, scope: ExerciseChangeScope) => Promise<boolean>;

const fields = {
  name: 'Kniebuiging op één been',
  measure: 'weighted_repetitions',
  instructions: 'Knie boven de tenen.',
} as const;

const writes: readonly [string, Write][] = [
  ['changeExercise', (ctx, scope) => changeExercise(ctx, scope, fields)],
  ['archiveExercise', (ctx, scope) => archiveExercise(ctx, scope, moment)],
  ['unarchiveExercise', (ctx, scope) => unarchiveExercise(ctx, scope)],
  [
    'updateVideoLink',
    async (ctx, scope) =>
      (await updateVideoLink(ctx, scope, { site: 'youtube', ref: 'dQw4w9WgXcQ' })) !== undefined,
  ],
  [
    'storeUpload',
    async (ctx, scope) =>
      (await storeUpload(ctx, scope, { videoId: randomUUID(), uploadedAt: moment })) !== undefined,
  ],
];

/** Every row of both organisations, read through the owner role. */
async function bothOrganisations(s: Scene) {
  return {
    first: await ownerRows('exercises', s.first),
    second: await ownerRows('exercises', s.second),
  };
}

/** Every row of both organisations but the exercise `id`, read through the owner role. */
async function allBut(s: Scene, id: string) {
  const rows = await bothOrganisations(s);
  return {
    first: rows.first.filter((row) => row.id !== id),
    second: rows.second.filter((row) => row.id !== id),
  };
}

describe('changeExercise', () => {
  it("changes the name, measure and instructions of the scope's exercise and nothing else, and answers true", async () => {
    const s = await libraryScene();
    const before = await ownerRow('exercises', s.linked.id);
    const others = await allBut(s, s.linked.id);

    const changed = await inOrganisation(s.first, (ctx) =>
      changeExercise(ctx, authorise.exerciseChange(s.bo, s.linked), fields),
    );

    expect(changed).toBe(true);
    expect(await ownerRow('exercises', s.linked.id)).toEqual({
      ...before,
      name: fields.name,
      measure: fields.measure,
      instructions: fields.instructions,
    });
    expect(await allBut(s, s.linked.id)).toEqual(others);
  });

  it('clears the instructions for none', async () => {
    const s = await libraryScene();

    await inOrganisation(s.first, (ctx) =>
      changeExercise(ctx, authorise.exerciseChange(s.bo, s.linked), {
        ...fields,
        instructions: null,
      }),
    );

    expect(await ownerRow('exercises', s.linked.id)).toMatchObject({ instructions: null });
  });

  it("keeps the creator when the owner changes a colleague's exercise", async () => {
    const s = await libraryScene();
    const owner = await signedIn(s.first, 'Eigenaar Proef', true);

    await inOrganisation(s.first, (ctx) =>
      changeExercise(ctx, authorise.exerciseChange(owner, s.plain), fields),
    );

    expect(await ownerRow('exercises', s.plain.id)).toMatchObject({
      name: fields.name,
      created_by: s.bo.account.id,
    });
  });

  it('changes nothing of an archived exercise, and answers false', async () => {
    const s = await libraryScene();
    const before = await bothOrganisations(s);

    const changed = await inOrganisation(s.first, (ctx) =>
      changeExercise(ctx, authorise.exerciseChange(s.bo, s.archived), fields),
    );

    expect(changed).toBe(false);
    expect(await bothOrganisations(s)).toEqual(before);
  });
});

describe('archiveExercise', () => {
  it("sets the archive time of the scope's exercise to the time given and nothing else, and answers true", async () => {
    const s = await libraryScene();
    const before = await ownerRow('exercises', s.plain.id);
    const others = await allBut(s, s.plain.id);

    const archived = await inOrganisation(s.first, (ctx) =>
      archiveExercise(ctx, authorise.exerciseChange(s.bo, s.plain), moment),
    );

    expect(archived).toBe(true);
    expect(await ownerRow('exercises', s.plain.id)).toEqual({ ...before, archived_at: moment });
    expect(await allBut(s, s.plain.id)).toEqual(others);
  });

  it('changes nothing of an exercise already archived, its archive time included, and answers false', async () => {
    const s = await libraryScene();
    const before = await bothOrganisations(s);

    const archived = await inOrganisation(s.first, (ctx) =>
      archiveExercise(ctx, authorise.exerciseChange(s.bo, s.archived), moment),
    );

    expect(archived).toBe(false);
    expect(await bothOrganisations(s)).toEqual(before);
  });
});

describe('unarchiveExercise', () => {
  it("clears the archive time of the scope's exercise and nothing else, and answers true", async () => {
    const s = await libraryScene();
    const before = await ownerRow('exercises', s.archived.id);
    const others = await allBut(s, s.archived.id);

    const unarchived = await inOrganisation(s.first, (ctx) =>
      unarchiveExercise(ctx, authorise.exerciseChange(s.bo, s.archived)),
    );

    expect(unarchived).toBe(true);
    expect(await ownerRow('exercises', s.archived.id)).toEqual({ ...before, archived_at: null });
    expect(await allBut(s, s.archived.id)).toEqual(others);
  });

  it('changes nothing of an exercise that is not archived, and answers false', async () => {
    const s = await libraryScene();
    const before = await bothOrganisations(s);

    const unarchived = await inOrganisation(s.first, (ctx) =>
      unarchiveExercise(ctx, authorise.exerciseChange(s.bo, s.plain)),
    );

    expect(unarchived).toBe(false);
    expect(await bothOrganisations(s)).toEqual(before);
  });
});

describe('updateVideoLink', () => {
  it("sets the three link columns of the scope's exercise and nothing else, a key for a Vimeo video, and answers that it let go of no uploaded video", async () => {
    const s = await libraryScene();
    const before = await ownerRow('exercises', s.plain.id);
    const others = await allBut(s, s.plain.id);

    const set = await inOrganisation(s.first, (ctx) =>
      updateVideoLink(ctx, authorise.exerciseChange(s.bo, s.plain), {
        site: 'vimeo',
        ref: '123456789',
        key: '0a1b2c3d4e',
      }),
    );

    expect(set).toEqual({ letGo: null });
    expect(await ownerRow('exercises', s.plain.id)).toEqual({
      ...before,
      video_site: 'vimeo',
      video_ref: '123456789',
      video_key: '0a1b2c3d4e',
    });
    expect(await allBut(s, s.plain.id)).toEqual(others);
  });

  it("clears the three link columns of the scope's exercise for null and nothing else, and answers that it let go of no uploaded video", async () => {
    const s = await libraryScene();
    const before = await ownerRow('exercises', s.linked.id);
    const others = await allBut(s, s.linked.id);

    const removed = await inOrganisation(s.first, (ctx) =>
      updateVideoLink(ctx, authorise.exerciseChange(s.bo, s.linked), null),
    );

    expect(removed).toEqual({ letGo: null });
    expect(await ownerRow('exercises', s.linked.id)).toEqual({
      ...before,
      video_site: null,
      video_ref: null,
      video_key: null,
    });
    expect(await allBut(s, s.linked.id)).toEqual(others);
  });

  it('changes nothing of an archived exercise, setting or removing, and answers nothing', async () => {
    const s = await libraryScene();
    const before = await bothOrganisations(s);
    const scope = authorise.exerciseChange(s.bo, s.archived);

    const answers = await inOrganisation(s.first, async (ctx) => [
      await updateVideoLink(ctx, scope, { site: 'youtube', ref: 'dQw4w9WgXcQ' }),
      await updateVideoLink(ctx, scope, null),
    ]);

    expect(answers).toEqual([undefined, undefined]);
    expect(await bothOrganisations(s)).toEqual(before);
  });

  it.each([
    [
      'sets a link',
      { site: 'youtube', ref: 'dQw4w9WgXcQ' },
      { video_site: 'youtube', video_ref: 'dQw4w9WgXcQ' },
    ],
    ['removes the video', null, { video_site: null, video_ref: null }],
  ] as const)(
    'on an exercise with an uploaded video, %s, clears the three upload columns and nothing else, and answers the uploaded video it let go of',
    async (_what, link, columns) => {
      const s = await libraryScene();
      const owner = await signedIn(s.first, 'Eigenaar Proef', true);
      const before = await ownerRow('exercises', s.uploaded.id);
      const others = await allBut(s, s.uploaded.id);

      const answer = await inOrganisation(s.first, (ctx) =>
        updateVideoLink(ctx, authorise.exerciseChange(owner, s.uploaded), link),
      );

      expect(answer).toEqual({ letGo: s.uploaded.videoId });
      expect(await ownerRow('exercises', s.uploaded.id)).toEqual({
        ...before,
        ...columns,
        video_key: null,
        video_id: null,
        video_state: null,
        video_uploaded_at: null,
      });
      expect(await allBut(s, s.uploaded.id)).toEqual(others);
    },
  );
});

describe.each(writes)('%s, across organisations and with a forged scope', (_name, write) => {
  it("changes nothing of the second organisation's exercise from the first's context, and answers false", async () => {
    const s = await libraryScene();
    const before = await bothOrganisations(s);
    const scopes = [
      authorise.exerciseChange(s.elsewhereActor, s.elsewhere),
      authorise.exerciseChange(s.elsewhereActor, s.elsewhereArchived),
    ];

    const answers = await inOrganisation(s.first, async (ctx) => [
      await write(ctx, scopes[0] as ExerciseChangeScope),
      await write(ctx, scopes[1] as ExerciseChangeScope),
    ]);

    expect(answers).toEqual([false, false]);
    expect(await bothOrganisations(s)).toEqual(before);
  });

  it('refuses, before any query, a value that is not the real ExerciseChangeScope', async () => {
    const s = await libraryScene();
    const before = await bothOrganisations(s);
    const scope = authorise.exerciseChange(s.bo, s.plain);
    const forged: unknown[] = [
      { ...scope },
      {
        exerciseId: scope.exerciseId,
        practitionerId: scope.practitionerId,
        asOwner: scope.asOwner,
      },
      Object.assign(Object.create(Object.getPrototypeOf(scope)), { ...scope }),
      authorise.practitioner(s.bo),
    ];

    const refusals = [];
    for (const wrong of forged) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          write(ctx, wrong as ExerciseChangeScope),
        ),
      );
    }

    expect(refusals).toEqual(Array(4).fill(new Error('Not an exercise change scope.')));
    expect(await bothOrganisations(s)).toEqual(before);
  });
});
