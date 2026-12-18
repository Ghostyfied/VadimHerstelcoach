import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  inOrganisation,
  ownerRows,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import {
  type Exercise,
  makeAccount,
  makeExercise,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { exercisesByIds } from './exercise-reads.data.ts';

const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const uploadedAt = new Date('2026-12-16T09:00:00.000Z');

/** The columns `exercisesByIds` reads of a stored exercise, as the factory returned it. */
function asRead(exercise: Exercise) {
  const {
    id,
    name,
    measure,
    instructions,
    archivedAt: archived,
    videoSite,
    videoRef,
    videoKey,
    videoId,
    videoState,
    videoUploadedAt,
  } = exercise;
  return {
    id,
    name,
    measure,
    instructions,
    archivedAt: archived,
    videoSite,
    videoRef,
    videoKey,
    videoId,
    videoState,
    videoUploadedAt,
  };
}

/**
 * In the first of two organisations, made by one practitioner: a plain exercise, one with
 * instructions and a Vimeo link with its key, an archived one, one whose upload is ready and one
 * whose upload is still marked as being prepared long after it was uploaded. In the second: an
 * exercise of the same name as the plain one.
 */
async function exercisesScene() {
  const [first, second] = await twoOrganisations();
  const practitioner = await makeAccount(first, { role: 'practitioner' });
  const plain = await makeExercise(practitioner, { name: 'Kniebuiging' });
  const linked = await makeExercise(practitioner, {
    name: 'Brug',
    measure: 'seconds',
    instructions: 'Langzaam omhoog.\nTwee tellen vasthouden.',
    videoSite: 'vimeo',
    videoRef: '76979871',
    videoKey: 'abc123',
  });
  const archived = await makeExercise(practitioner, { name: 'Plank', archivedAt });
  const ready = await makeExercise(practitioner, {
    name: 'Hielheffen',
    measure: 'weighted_repetitions',
    videoId: randomUUID(),
    videoState: 'ready',
    videoUploadedAt: uploadedAt,
  });
  const stale = await makeExercise(practitioner, {
    name: 'Opstappen',
    videoId: randomUUID(),
    videoState: 'being_prepared',
    videoUploadedAt: archivedAt,
  });
  const elsewhere = await makeExercise(await makeAccount(second, { role: 'practitioner' }), {
    name: 'Kniebuiging',
  });
  return { first, second, plain, linked, archived, ready, stale, elsewhere };
}

type Scene = Awaited<ReturnType<typeof exercisesScene>>;

/** Both organisations' exercises, read through the owner role. */
async function exercisesOf(s: Scene) {
  return {
    first: await ownerRows('exercises', s.first),
    second: await ownerRows('exercises', s.second),
  };
}

describe('exercisesByIds', () => {
  it('reads each exercise asked for by its id, with the columns as stored and nothing else', async () => {
    const s = await exercisesScene();
    const asked = [s.plain, s.linked, s.archived, s.ready, s.stale];

    const read = await inOrganisation(s.first, (ctx) =>
      exercisesByIds(
        ctx,
        asked.map((exercise) => exercise.id),
      ),
    );

    expect(read).toEqual(new Map(asked.map((exercise) => [exercise.id, asRead(exercise)])));
  });

  it('reads only the exercises asked for, an id asked twice once', async () => {
    const s = await exercisesScene();

    const read = await inOrganisation(s.first, (ctx) =>
      exercisesByIds(ctx, [s.linked.id, s.archived.id, s.linked.id]),
    );

    expect([...read.keys()].sort()).toEqual([s.linked.id, s.archived.id].sort());
  });

  it('leaves out an id of no exercise', async () => {
    const s = await exercisesScene();

    const read = await inOrganisation(s.first, (ctx) =>
      exercisesByIds(ctx, [s.plain.id, randomUUID()]),
    );

    expect([...read.keys()]).toEqual([s.plain.id]);
  });

  it("leaves out, before any query, an id not in the database's form, and reads nothing for none", async () => {
    const s = await exercisesScene();
    const notInTheForm = [s.plain.id.toUpperCase(), s.plain.id.replaceAll('-', ''), 'Kniebuiging'];
    const answers: unknown[] = [];

    const refused = await refusedInAFailedTransaction(s.first, async (ctx) => {
      answers.push(await exercisesByIds(ctx, notInTheForm));
      answers.push(await exercisesByIds(ctx, []));
    });

    expect(refused).toBeUndefined();
    expect(answers).toEqual([new Map(), new Map()]);
  });

  it('reads the exercises in the form of the database beside those not in it', async () => {
    const s = await exercisesScene();

    const read = await inOrganisation(s.first, (ctx) =>
      exercisesByIds(ctx, [s.plain.id.toUpperCase(), s.ready.id]),
    );

    expect(read).toEqual(new Map([[s.ready.id, asRead(s.ready)]]));
  });
});

describe("the second organisation's exercises", () => {
  it("are not read from the first organisation's context, and no exercise is changed", async () => {
    const s = await exercisesScene();
    const before = await exercisesOf(s);

    const read = await inOrganisation(s.first, (ctx) =>
      exercisesByIds(ctx, [s.elsewhere.id, s.plain.id]),
    );

    expect([...read.keys()]).toEqual([s.plain.id]);
    expect(await exercisesOf(s)).toEqual(before);
  });

  it("are read from their own organisation's context, which reads none of the first's", async () => {
    const s = await exercisesScene();

    const read = await inOrganisation(s.second, (ctx) =>
      exercisesByIds(ctx, [s.elsewhere.id, s.plain.id, s.linked.id]),
    );

    expect(read).toEqual(new Map([[s.elsewhere.id, asRead(s.elsewhere)]]));
  });
});
