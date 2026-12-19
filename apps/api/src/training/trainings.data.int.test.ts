import { randomUUID } from 'node:crypto';
import { type SchemaDocument, schemaDocumentSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
  refusedWithoutAStatement,
  untilALockIsAwaited,
} from '../../test-support/databases.ts';
import {
  type Exercise,
  makeExercise,
  makeMembership,
  makeSchemaVersion,
  makeTraining,
  type SchemaVersion,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import {
  authorise,
  type ClientScope,
  type ClientSelfScope,
  type ClientTeamScope,
} from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import {
  insertTraining,
  type LoggedTraining,
  openTrainingsOf,
  storedOfRequest,
  type TrainingListItem,
  trainingById,
  trainingEventsOf,
  trainingForTeam,
  trainingsLoggedOn,
  trainingsOf,
  trainingTallyOf,
  updateTraining,
} from './trainings.data.ts';
import type { NewTraining, TrainingChanges } from './trainings.rules.ts';

// Far from the real date, so a time the database's own clock set could not pass for one of these.
const loggedAt = new Date('2026-03-02T08:15:30.250Z');
const firstEdit = new Date('2026-03-02T19:04:05.123Z');
const secondEdit = new Date('2026-03-03T07:00:00.987Z');
const clock = testClock(loggedAt);

/** A workout of a weighed line, 3 × 10 at 22.5 kg, and a timed one, 2 × 30 seconds; new keys. */
function documentOf(weighed: Exercise, timed: Exercise): SchemaDocument {
  return {
    workouts: [
      {
        key: randomUUID(),
        name: 'Training A',
        weekdays: [1, 4],
        blocks: [
          {
            key: randomUUID(),
            name: 'Kracht',
            lines: [
              {
                key: randomUUID(),
                exerciseId: weighed.id,
                measure: 'weighted_repetitions',
                sets: 3,
                amount: 10,
                weightKg: 22.5,
              },
              {
                key: randomUUID(),
                exerciseId: timed.id,
                measure: 'seconds',
                sets: 2,
                amount: 30,
                weightKg: null,
              },
            ],
          },
        ],
      },
    ],
  };
}

/** The one workout of `version` and its two lines. */
function workoutOf(version: SchemaVersion) {
  const [workout] = schemaDocumentSchema.parse(version.document).workouts;
  const [weighed, timed] = workout?.blocks[0]?.lines ?? [];
  if (workout === undefined || weighed === undefined || timed === undefined) {
    throw new Error('The version is not of documentOf.');
  }
  return { workout, weighed, timed };
}

/**
 * The rows "done" would store for `version`'s workout, with a new request id unless given: the
 * weighed line's first set as prescribed, its second with fewer repetitions, its third not done;
 * both timed sets as prescribed, with no effort or pain on that line.
 */
function newTrainingOf(version: SchemaVersion, fields: Partial<NewTraining> = {}): NewTraining {
  const { workout, weighed, timed } = workoutOf(version);
  return {
    requestId: randomUUID(),
    workoutKey: workout.key,
    workoutName: workout.name,
    loggedAt,
    loggedOn: '2026-03-02',
    note: 'Ging goed, de laatste set niet.',
    lines: [
      {
        position: 1,
        lineKey: weighed.key,
        exerciseId: weighed.exerciseId,
        exerciseName: 'Kniebuiging met gewicht',
        measure: 'weighted_repetitions',
        prescribedSets: 3,
        prescribedAmount: 10,
        prescribedWeightKg: 22.5,
        effort: 6,
        pain: 'same',
        sets: [
          { position: 1, amount: 10, weightKg: 22.5, done: true, asPrescribed: true },
          { position: 2, amount: 8, weightKg: 22.5, done: true, asPrescribed: false },
          { position: 3, amount: null, weightKg: null, done: false, asPrescribed: false },
        ],
      },
      {
        position: 2,
        lineKey: timed.key,
        exerciseId: timed.exerciseId,
        exerciseName: 'Plank',
        measure: 'seconds',
        prescribedSets: 2,
        prescribedAmount: 30,
        prescribedWeightKg: null,
        effort: null,
        pain: null,
        sets: [
          { position: 1, amount: 30, weightKg: null, done: true, asPrescribed: true },
          { position: 2, amount: 30, weightKg: null, done: true, asPrescribed: true },
        ],
      },
    ],
    ...fields,
  };
}

/** `training` as `trainingById` reads it once stored as `id`, edited at `editedAt`. */
function asLogged(id: string, training: NewTraining, editedAt: Date | null = null): LoggedTraining {
  return {
    id,
    loggedAt: training.loggedAt,
    loggedOn: training.loggedOn,
    editedAt,
    workoutName: training.workoutName,
    note: training.note,
    lines: training.lines.map((line) => ({
      lineKey: line.lineKey,
      exerciseName: line.exerciseName,
      measure: line.measure,
      prescribed: {
        sets: line.prescribedSets,
        amount: line.prescribedAmount,
        weightKg: line.prescribedWeightKg,
      },
      effort: line.effort,
      pain: line.pain,
      sets: line.sets.map(({ amount, weightKg, done, asPrescribed }) => ({
        amount,
        weightKg,
        done,
        asPrescribed,
      })),
    })),
  };
}

/** The scope `authorise.clientSelf` gives the signed-in client. */
const selfScopeOf = (client: SignedIn): ClientSelfScope => authorise.clientSelf(actorOf(client));

/** A version of `documentOf` for `client`, saved by `practitioner`, of `number`. */
async function versionFor(
  client: SignedIn,
  practitioner: SignedIn,
  number: number,
): Promise<SchemaVersion> {
  const weighed = await makeExercise(practitioner.account, {
    name: 'Kniebuiging met gewicht',
    measure: 'weighted_repetitions',
  });
  const timed = await makeExercise(practitioner.account, { name: 'Plank', measure: 'seconds' });
  return makeSchemaVersion(client.account, practitioner.account, {
    number,
    document: documentOf(weighed, timed),
  });
}

/**
 * In the first of two organisations: Ana, a client with versions 1 and 2 of her schema, and Ben, a
 * second client with version 1 of his, both on the team of Bo, a practitioner. In the second: a
 * client with version 1 of theirs, saved by a member of their team.
 */
async function trainingsScene() {
  const [first, second] = await twoOrganisations();
  const ana = await signInAs(first, 'client', { clock, account: { name: 'Ana Proef' } });
  const ben = await signInAs(first, 'client', { clock, account: { name: 'Ben Proef' } });
  const bo = await signInAs(first, 'practitioner', { clock, memberOf: ana.account });
  await makeMembership(ben.account, bo.account);
  const elsewhereClient = await signInAs(second, 'client', { clock });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: elsewhereClient.account,
  });
  return {
    first,
    second,
    ana,
    ben,
    bo,
    elsewhereClient,
    elsewhere,
    anaFirst: await versionFor(ana, bo, 1),
    anaSecond: await versionFor(ana, bo, 2),
    benVersion: await versionFor(ben, bo, 1),
    elsewhereVersion: await versionFor(elsewhereClient, elsewhere, 1),
  };
}

type Scene = Awaited<ReturnType<typeof trainingsScene>>;

const trainingTables = ['trainings', 'training_lines', 'training_sets'] as const;

/** Every row of the three training tables of both organisations, read through the owner role. */
async function rowsOf(s: Scene) {
  const rows: Record<string, Record<string, unknown>[]> = {};
  for (const organisation of [s.first, s.second]) {
    for (const table of trainingTables) {
      rows[`${organisation.id}:${table}`] = await ownerRows(table, organisation);
    }
  }
  return rows;
}

/** `rows` but those of the client `clientId`. */
function othersOf(rows: Awaited<ReturnType<typeof rowsOf>>, clientId: string) {
  return Object.fromEntries(
    Object.entries(rows).map(([table, each]) => [
      table,
      each.filter((row) => row.client_account_id !== clientId),
    ]),
  );
}

/** Ana's training of `newTrainingOf(s.anaFirst)`, stored through `insertTraining`. */
async function anaTrained(s: Scene, fields: Partial<NewTraining> = {}) {
  const training = newTrainingOf(s.anaFirst, fields);
  const { id } = await inOrganisation(s.first, (ctx) =>
    insertTraining(ctx, selfScopeOf(s.ana), training, s.anaFirst.id),
  );
  return { id, training };
}

/** A training of Ben's, stored through `insertTraining` with his own scope. */
async function benTrained(s: Scene) {
  const training = newTrainingOf(s.benVersion);
  const { id } = await inOrganisation(s.first, (ctx) =>
    insertTraining(ctx, selfScopeOf(s.ben), training, s.benVersion.id),
  );
  return { id, training };
}

describe('insertTraining', () => {
  it("stores the training for the scope's client with the version's id, its lines and sets in the same transaction, and answers created", async () => {
    const s = await trainingsScene();
    const before = await rowsOf(s);
    const training = newTrainingOf(s.anaFirst);

    const answer = await inOrganisation(s.first, (ctx) =>
      insertTraining(ctx, selfScopeOf(s.ana), training, s.anaFirst.id),
    );

    expect(answer).toEqual({ id: expect.any(String), created: true });
    const stored = await ownerRows('trainings', s.first);
    expect(stored).toEqual([
      expect.objectContaining({
        id: answer.id,
        organisation_id: s.first.id,
        client_account_id: s.ana.account.id,
        request_id: training.requestId,
        schema_version_id: s.anaFirst.id,
        workout_key: training.workoutKey,
        workout_name: 'Training A',
        logged_at: loggedAt,
        note: training.note,
        edited_at: null,
      }),
    ]);
    const lines = await ownerRows('training_lines', s.first);
    const sets = await ownerRows('training_sets', s.first);
    expect(lines).toHaveLength(2);
    expect(sets).toHaveLength(5);
    for (const row of [...lines, ...sets]) {
      expect(row).toMatchObject({ client_account_id: s.ana.account.id });
    }
    const after = await rowsOf(s);
    for (const table of trainingTables) {
      expect(after[`${s.second.id}:${table}`]).toEqual(before[`${s.second.id}:${table}`]);
    }
    expect(
      await inOrganisation(s.first, (ctx) => trainingById(ctx, selfScopeOf(s.ana), answer.id)),
    ).toEqual(asLogged(answer.id, training));
  });

  it('answers the stored id, not created, for the same request id of the same workout and version, writing nothing', async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);
    const before = await rowsOf(s);

    const again = await inOrganisation(s.first, (ctx) =>
      insertTraining(
        ctx,
        selfScopeOf(s.ana),
        { ...training, note: 'Een tweede poging', loggedAt: firstEdit },
        s.anaFirst.id,
      ),
    );

    expect(again).toEqual({ id, created: false });
    expect(await rowsOf(s)).toEqual(before);
  });

  it.each([
    ['another workout key', (s: Scene) => ({ workoutKey: randomUUID(), version: s.anaFirst })],
    ['another version', (s: Scene) => ({ workoutKey: undefined, version: s.anaSecond })],
  ])(
    'answers conflict for the same request id with %s, writing nothing and leaving the transaction working',
    async (_what, other) => {
      const s = await trainingsScene();
      const { training } = await anaTrained(s);
      const before = await rowsOf(s);
      const { workoutKey, version } = other(s);

      const refused = await refusedWithoutAStatement(s.first, (ctx) =>
        insertTraining(
          ctx,
          selfScopeOf(s.ana),
          { ...training, workoutKey: workoutKey ?? training.workoutKey },
          version.id,
        ),
      );

      expect(refused).toEqual(new ConflictError('A training of this request is another one.'));
      expect(await rowsOf(s)).toEqual(before);
    },
  );

  it("stores the same request id from a second client of the organisation, and from a second organisation, as that client's own training", async () => {
    const s = await trainingsScene();
    const { id: anaId, training } = await anaTrained(s);

    const ben = await inOrganisation(s.first, (ctx) =>
      insertTraining(
        ctx,
        selfScopeOf(s.ben),
        newTrainingOf(s.benVersion, { requestId: training.requestId }),
        s.benVersion.id,
      ),
    );
    const elsewhere = await inOrganisation(s.second, (ctx) =>
      insertTraining(
        ctx,
        selfScopeOf(s.elsewhereClient),
        newTrainingOf(s.elsewhereVersion, { requestId: training.requestId }),
        s.elsewhereVersion.id,
      ),
    );

    expect(ben).toEqual({ id: expect.any(String), created: true });
    expect(elsewhere).toEqual({ id: expect.any(String), created: true });
    expect(new Set([anaId, ben.id, elsewhere.id]).size).toBe(3);
    expect(
      (await ownerRows('trainings', s.first)).map((row) => [row.id, row.client_account_id]),
    ).toEqual(
      expect.arrayContaining([
        [anaId, s.ana.account.id],
        [ben.id, s.ben.account.id],
      ]),
    );
    expect(await ownerRows('trainings', s.second)).toEqual([
      expect.objectContaining({
        id: elsewhere.id,
        client_account_id: s.elsewhereClient.account.id,
      }),
    ]);
  });

  it('stores one training for a concurrent pair with one request id: the second waits for the first, then answers its id, not created', async () => {
    const s = await trainingsScene();
    const training = newTrainingOf(s.anaFirst);
    const insert = (ctx: OrganisationContext) =>
      insertTraining(ctx, selfScopeOf(s.ana), training, s.anaFirst.id);
    let settled = false;

    const { first, second, waited } = await inOrganisation(s.first, async (ctx) => {
      const answer = await insert(ctx);
      const sending = inOrganisation(s.first, insert).finally(() => {
        settled = true;
      });
      // A send that fails is reported where it is awaited below, not as an unhandled rejection.
      sending.catch(() => {});
      await untilALockIsAwaited(() => settled);
      return { first: answer, second: sending, waited: !settled };
    });

    expect(waited).toBe(true);
    expect(first).toEqual({ id: expect.any(String), created: true });
    expect(await second).toEqual({ id: first.id, created: false });
    expect(await ownerRows('trainings', s.first)).toHaveLength(1);
    expect(await ownerRows('training_lines', s.first)).toHaveLength(2);
    expect(await ownerRows('training_sets', s.first)).toHaveLength(5);
  });

  it('leaves no training behind when a line is refused, as its lines and sets go in its transaction', async () => {
    const s = await trainingsScene();
    const before = await rowsOf(s);
    const training = newTrainingOf(s.anaFirst);
    const [weighed, timed] = training.lines;
    if (weighed === undefined || timed === undefined) {
      throw new Error('The training has not two lines.');
    }

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        insertTraining(
          ctx,
          selfScopeOf(s.ana),
          { ...training, lines: [weighed, { ...timed, exerciseId: randomUUID() }] },
          s.anaFirst.id,
        ),
      ),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'training_lines_exercise_fk' });
    expect(await rowsOf(s)).toEqual(before);
  });

  it('is refused by the database for a version of another client of the organisation, writing nothing', async () => {
    const s = await trainingsScene();
    const before = await rowsOf(s);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        insertTraining(ctx, selfScopeOf(s.ana), newTrainingOf(s.benVersion), s.benVersion.id),
      ),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'trainings_schema_version_fk' });
    expect(await rowsOf(s)).toEqual(before);
  });

  it("is refused for a client of the second organisation from the first organisation's context, writing nothing", async () => {
    const s = await trainingsScene();
    const before = await rowsOf(s);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        insertTraining(
          ctx,
          selfScopeOf(s.elsewhereClient),
          newTrainingOf(s.elsewhereVersion),
          s.elsewhereVersion.id,
        ),
      ),
    );

    // The client's organisation is read from an account the context cannot see, so the row has
    // none, which the isolation policy refuses.
    expect(refused.code).toBe('42501');
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('storedOfRequest', () => {
  it("answers the client's training of the request id, not created, when it is of the same workout and version, writing nothing", async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);
    const before = await rowsOf(s);

    const found = await inOrganisation(s.first, (ctx) =>
      storedOfRequest(
        ctx,
        selfScopeOf(s.ana),
        { ...training, note: 'Een tweede poging', loggedAt: firstEdit },
        s.anaFirst.id,
      ),
    );

    expect(found).toEqual({ id, created: false });
    expect(await rowsOf(s)).toEqual(before);
  });

  it('answers null for a request id the client stored no training of', async () => {
    const s = await trainingsScene();
    await anaTrained(s);

    const found = await inOrganisation(s.first, (ctx) =>
      storedOfRequest(ctx, selfScopeOf(s.ana), newTrainingOf(s.anaFirst), s.anaFirst.id),
    );

    expect(found).toBeNull();
  });

  it.each([
    ['another workout key', (s: Scene) => ({ workoutKey: randomUUID(), version: s.anaFirst })],
    ['another version', (s: Scene) => ({ workoutKey: undefined, version: s.anaSecond })],
  ])(
    'answers conflict for the request id of a training with %s, leaving the transaction working',
    async (_what, other) => {
      const s = await trainingsScene();
      const { training } = await anaTrained(s);
      const { workoutKey, version } = other(s);

      const refused = await refusedWithoutAStatement(s.first, (ctx) =>
        storedOfRequest(
          ctx,
          selfScopeOf(s.ana),
          { ...training, workoutKey: workoutKey ?? training.workoutKey },
          version.id,
        ),
      );

      expect(refused).toEqual(new ConflictError('A training of this request is another one.'));
    },
  );

  it("answers null for the request id of another client's training of the organisation", async () => {
    const s = await trainingsScene();
    const ben = await benTrained(s);

    const found = await inOrganisation(s.first, (ctx) =>
      storedOfRequest(
        ctx,
        selfScopeOf(s.ana),
        newTrainingOf(s.anaFirst, { requestId: ben.training.requestId }),
        s.anaFirst.id,
      ),
    );

    expect(found).toBeNull();
  });

  it("answers null for the request id of the second organisation's training, with its client's scope too", async () => {
    const s = await trainingsScene();
    const elsewhere = newTrainingOf(s.elsewhereVersion);
    await inOrganisation(s.second, (ctx) =>
      insertTraining(ctx, selfScopeOf(s.elsewhereClient), elsewhere, s.elsewhereVersion.id),
    );

    const found = await inOrganisation(s.first, async (ctx) => [
      await storedOfRequest(
        ctx,
        selfScopeOf(s.ana),
        newTrainingOf(s.anaFirst, { requestId: elsewhere.requestId }),
        s.anaFirst.id,
      ),
      await storedOfRequest(ctx, selfScopeOf(s.elsewhereClient), elsewhere, s.elsewhereVersion.id),
    ]);

    expect(found).toEqual([null, null]);
  });
});

describe('trainingById', () => {
  it("reads the client's training with its lines in order and each line's sets in order", async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);

    const read = await inOrganisation(s.first, (ctx) => trainingById(ctx, selfScopeOf(s.ana), id));

    expect(read).toEqual(asLogged(id, training));
    expect(read?.lines.map((line) => line.sets.map((set) => set.amount))).toEqual([
      [10, 8, null],
      [30, 30],
    ]);
  });

  it('reads null, before any query, for an id not in the database form — the stored id in capitals among them', async () => {
    const s = await trainingsScene();
    const { id } = await anaTrained(s);
    const read: unknown[] = [];

    const refused = await refusedInAFailedTransaction(s.first, async (ctx) => {
      for (const wrong of [id.toUpperCase(), `{${id}}`, id.replaceAll('-', ''), 'training']) {
        read.push(await trainingById(ctx, selfScopeOf(s.ana), wrong));
      }
    });

    expect(refused).toBeUndefined();
    expect(read).toEqual([null, null, null, null]);
  });

  it("reads null for another client's training of the same organisation, and for the second organisation's", async () => {
    const s = await trainingsScene();
    const ben = await makeTraining(s.benVersion);
    const elsewhere = await makeTraining(s.elsewhereVersion);

    const read = await inOrganisation(s.first, async (ctx) => [
      await trainingById(ctx, selfScopeOf(s.ana), ben.id),
      await trainingById(ctx, selfScopeOf(s.ana), elsewhere.id),
      await trainingById(ctx, selfScopeOf(s.elsewhereClient), elsewhere.id),
    ]);

    expect(read).toEqual([null, null, null]);
  });
});

/** A training of `version` as the lists read it. */
function listed(training: Awaited<ReturnType<typeof makeTraining>>): TrainingListItem {
  return {
    id: training.id,
    workoutKey: training.workoutKey,
    workoutName: training.workoutName,
    loggedAt: training.loggedAt,
    loggedOn: training.loggedOn,
    editedAt: training.editedAt,
  };
}

/** Ana's trainings on two days, one edited; Ben's on the later day; one in the second organisation. */
async function loggedScene() {
  const s = await trainingsScene();
  const at = (iso: string) => new Date(iso);
  const anaMonday = await makeTraining(s.anaFirst, {
    loggedAt: at('2026-03-02T08:00:00.000Z'),
    loggedOn: '2026-03-02',
  });
  const anaTuesdayLate = await makeTraining(s.anaSecond, {
    loggedAt: at('2026-03-03T18:00:00.000Z'),
    loggedOn: '2026-03-03',
    editedAt: at('2026-03-03T19:00:00.000Z'),
  });
  const anaTuesdayEarly = await makeTraining(s.anaFirst, {
    loggedAt: at('2026-03-03T07:00:00.000Z'),
    loggedOn: '2026-03-03',
  });
  const benTuesday = await makeTraining(s.benVersion, {
    loggedAt: at('2026-03-03T12:00:00.000Z'),
    loggedOn: '2026-03-03',
  });
  await makeTraining(s.elsewhereVersion, {
    loggedAt: at('2026-03-03T12:00:00.000Z'),
    loggedOn: '2026-03-03',
  });
  return { ...s, anaMonday, anaTuesdayLate, anaTuesdayEarly, benTuesday };
}

describe('trainingsOf', () => {
  it("lists the client's trainings newest first, and a second client's their own", async () => {
    const s = await loggedScene();

    const read = await inOrganisation(s.first, async (ctx) => [
      await trainingsOf(ctx, selfScopeOf(s.ana)),
      await trainingsOf(ctx, selfScopeOf(s.ben)),
    ]);

    expect(read).toEqual([
      [listed(s.anaTuesdayLate), listed(s.anaTuesdayEarly), listed(s.anaMonday)],
      [listed(s.benTuesday)],
    ]);
  });

  it("lists none of the second organisation's from the first organisation's context, even with a scope of their client", async () => {
    const s = await loggedScene();

    const read = await inOrganisation(s.first, (ctx) =>
      trainingsOf(ctx, selfScopeOf(s.elsewhereClient)),
    );

    expect(read).toEqual([]);
  });
});

describe('trainingsLoggedOn', () => {
  it("lists the client's trainings of that day, newest first, and none of another day or client", async () => {
    const s = await loggedScene();

    const read = await inOrganisation(s.first, async (ctx) => [
      await trainingsLoggedOn(ctx, selfScopeOf(s.ana), '2026-03-03'),
      await trainingsLoggedOn(ctx, selfScopeOf(s.ana), '2026-03-02'),
      await trainingsLoggedOn(ctx, selfScopeOf(s.ana), '2026-03-04'),
      await trainingsLoggedOn(ctx, selfScopeOf(s.ben), '2026-03-02'),
    ]);

    expect(read).toEqual([
      [listed(s.anaTuesdayLate), listed(s.anaTuesdayEarly)],
      [listed(s.anaMonday)],
      [],
      [],
    ]);
  });

  it("lists none of the second organisation's from the first organisation's context", async () => {
    const s = await loggedScene();

    const read = await inOrganisation(s.first, (ctx) =>
      trainingsLoggedOn(ctx, selfScopeOf(s.elsewhereClient), '2026-03-03'),
    );

    expect(read).toEqual([]);
  });

  it("lists a training by the day it was logged on in the organisation's time zone, not by the UTC date of its time", async () => {
    const s = await trainingsScene();
    // 23:30 UTC on the 3rd is half past midnight on the 4th in Amsterdam.
    const { id } = await anaTrained(s, {
      loggedAt: new Date('2026-03-03T23:30:00.000Z'),
      loggedOn: '2026-03-04',
    });

    const [onTheFourth, onTheThird] = await inOrganisation(s.first, async (ctx) => [
      await trainingsLoggedOn(ctx, selfScopeOf(s.ana), '2026-03-04'),
      await trainingsLoggedOn(ctx, selfScopeOf(s.ana), '2026-03-03'),
    ]);

    expect(onTheFourth?.map((training) => training.id)).toEqual([id]);
    expect(onTheThird).toEqual([]);
  });
});

/**
 * Changes to `training`: the note, the weighed line's effort and pain, its first set done with fewer
 * repetitions and its third done after all; the timed line as it was.
 */
function changesTo(
  training: NewTraining,
  editedAt: Date,
  note = 'Toch alles gedaan.',
): TrainingChanges {
  const [weighed] = training.lines;
  if (weighed === undefined) {
    throw new Error('The training has no lines.');
  }
  return {
    editedAt,
    note,
    lines: [{ lineKey: weighed.lineKey, effort: 8, pain: 'more' }],
    sets: [
      {
        lineKey: weighed.lineKey,
        position: 1,
        amount: 9,
        weightKg: 22.5,
        done: true,
        asPrescribed: false,
      },
      {
        lineKey: weighed.lineKey,
        position: 3,
        amount: 6,
        weightKg: 20,
        done: true,
        asPrescribed: false,
      },
    ],
  };
}

/** `training` as stored after `changesTo` with `note`, edited at `editedAt`. */
function changed(id: string, training: NewTraining, editedAt: Date, note = 'Toch alles gedaan.') {
  const logged = asLogged(id, training, editedAt);
  const [weighed, timed] = logged.lines;
  if (weighed === undefined || timed === undefined) {
    throw new Error('The training has not two lines.');
  }
  return {
    ...logged,
    note,
    lines: [
      {
        ...weighed,
        effort: 8,
        pain: 'more',
        sets: [
          { amount: 9, weightKg: 22.5, done: true, asPrescribed: false },
          weighed.sets[1],
          { amount: 6, weightKg: 20, done: true, asPrescribed: false },
        ],
      },
      timed,
    ],
  };
}

describe('updateTraining', () => {
  it('changes a training never edited, sent with no editedAt: the note, the changed line and sets, and edited_at from now, to the millisecond', async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);
    await benTrained(s);
    await makeTraining(s.elsewhereVersion);
    const othersBefore = othersOf(await rowsOf(s), s.ana.account.id);

    await inOrganisation(s.first, (ctx) =>
      updateTraining(ctx, selfScopeOf(s.ana), id, null, changesTo(training, firstEdit), firstEdit),
    );

    expect(
      await inOrganisation(s.first, (ctx) => trainingById(ctx, selfScopeOf(s.ana), id)),
    ).toEqual(changed(id, training, firstEdit));
    expect(await ownerRows('trainings', s.first)).toContainEqual(
      expect.objectContaining({ id, edited_at: firstEdit }),
    );
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersBefore);
  });

  it("leaves the client's other training of the same version as it was, though its line keys are the same", async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);
    const other = await anaTrained(s);
    const otherBefore = await inOrganisation(s.first, (ctx) =>
      trainingById(ctx, selfScopeOf(s.ana), other.id),
    );

    await inOrganisation(s.first, (ctx) =>
      updateTraining(ctx, selfScopeOf(s.ana), id, null, changesTo(training, firstEdit), firstEdit),
    );

    const [edited, untouched] = await inOrganisation(s.first, async (ctx) => [
      await trainingById(ctx, selfScopeOf(s.ana), id),
      await trainingById(ctx, selfScopeOf(s.ana), other.id),
    ]);
    expect(edited).toEqual(changed(id, training, firstEdit));
    expect(untouched).toEqual(otherBefore);
    expect(untouched).toEqual(asLogged(other.id, other.training));
  });

  it('changes only the note and edited_at when no line or set changed, leaving the lines and sets as they were', async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);
    const lines = await ownerRows('training_lines', s.first);
    const sets = await ownerRows('training_sets', s.first);

    await inOrganisation(s.first, (ctx) =>
      updateTraining(
        ctx,
        selfScopeOf(s.ana),
        id,
        null,
        { editedAt: firstEdit, note: null, lines: [], sets: [] },
        firstEdit,
      ),
    );

    expect(
      await inOrganisation(s.first, (ctx) => trainingById(ctx, selfScopeOf(s.ana), id)),
    ).toEqual({ ...asLogged(id, training, firstEdit), note: null });
    expect(await ownerRows('training_lines', s.first)).toEqual(lines);
    expect(await ownerRows('training_sets', s.first)).toEqual(sets);
  });

  it("accepts two edits in a row, each sent with the previous answer's editedAt as an ISO string", async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);
    const scope = selfScopeOf(s.ana);
    const readEditedAt = async () =>
      (await inOrganisation(s.first, (ctx) => trainingById(ctx, scope, id)))?.editedAt ?? null;

    await inOrganisation(s.first, (ctx) =>
      updateTraining(ctx, scope, id, null, changesTo(training, firstEdit, 'Eerste'), firstEdit),
    );
    const sentBack = (await readEditedAt())?.toISOString();
    await inOrganisation(s.first, (ctx) =>
      updateTraining(
        ctx,
        scope,
        id,
        new Date(sentBack ?? ''),
        changesTo(training, secondEdit, 'Tweede'),
        secondEdit,
      ),
    );

    expect(sentBack).toBe('2026-03-02T19:04:05.123Z');
    expect(await inOrganisation(s.first, (ctx) => trainingById(ctx, scope, id))).toEqual(
      changed(id, training, secondEdit, 'Tweede'),
    );
  });

  it.each([
    ['no editedAt, for a training edited since', null],
    ['the editedAt of an earlier copy', firstEdit],
    ['an editedAt a millisecond off', new Date(secondEdit.getTime() - 1)],
  ])(
    'answers conflict for a stale edit sent with %s, changing nothing and leaving the transaction working',
    async (_what, basedOnEditedAt) => {
      const s = await trainingsScene();
      const { id, training } = await anaTrained(s);
      const scope = selfScopeOf(s.ana);
      await inOrganisation(s.first, (ctx) =>
        updateTraining(ctx, scope, id, null, changesTo(training, firstEdit), firstEdit),
      );
      await inOrganisation(s.first, (ctx) =>
        updateTraining(
          ctx,
          scope,
          id,
          firstEdit,
          changesTo(training, secondEdit, 'Tweede'),
          secondEdit,
        ),
      );
      const before = await rowsOf(s);
      const later = new Date(secondEdit.getTime() + 60_000);

      const refused = await refusedWithoutAStatement(s.first, (ctx) =>
        updateTraining(ctx, scope, id, basedOnEditedAt, changesTo(training, later, 'Oud'), later),
      );

      expect(refused).toEqual(new ConflictError('The training was changed since.'));
      expect(await rowsOf(s)).toEqual(before);
    },
  );

  it("answers conflict for another client's training of the same organisation, and for the second organisation's, changing nothing", async () => {
    const s = await trainingsScene();
    const ben = await benTrained(s);
    const elsewhere = await makeTraining(s.elsewhereVersion);
    const before = await rowsOf(s);
    const scope = selfScopeOf(s.ana);

    const refused = [
      await refusedWithoutAStatement(s.first, (ctx) =>
        updateTraining(ctx, scope, ben.id, null, changesTo(ben.training, firstEdit), firstEdit),
      ),
      await refusedWithoutAStatement(s.first, (ctx) =>
        updateTraining(
          ctx,
          selfScopeOf(s.elsewhereClient),
          elsewhere.id,
          null,
          { editedAt: firstEdit, note: 'Van elders', lines: [], sets: [] },
          firstEdit,
        ),
      ),
    ];

    expect(refused).toEqual([
      new ConflictError('The training was changed since.'),
      new ConflictError('The training was changed since.'),
    ]);
    expect(await rowsOf(s)).toEqual(before);
  });

  it('answers not found, before any query, for an id not in the database form', async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);

    const refused = await refusedInAFailedTransaction(s.first, (ctx) =>
      updateTraining(
        ctx,
        selfScopeOf(s.ana),
        id.toUpperCase(),
        null,
        changesTo(training, firstEdit),
        firstEdit,
      ),
    );

    expect(refused).toEqual(new NotFoundError('The training was not found.'));
  });

  it('changes nothing when a change names a line the training does not have, as the whole edit is undone', async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);
    const before = await rowsOf(s);
    const changes = changesTo(training, firstEdit);

    const outcome = inOrganisation(s.first, (ctx) =>
      updateTraining(
        ctx,
        selfScopeOf(s.ana),
        id,
        null,
        { ...changes, sets: [...changes.sets, { ...changes.sets[0], lineKey: randomUUID() }] },
        firstEdit,
      ),
    );

    await expect(outcome).rejects.toThrow(new Error('A change names no row of the training.'));
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('the scope, checked before any query', () => {
  /** Values that are not a real `ClientSelfScope`, though they hold its fields, and a team scope. */
  const wrongScopes = (scope: ClientSelfScope, team: ClientTeamScope): unknown[] => [
    { ...scope },
    Object.freeze({ ...scope }),
    Object.create(Object.getPrototypeOf(scope), Object.getOwnPropertyDescriptors(scope)),
    { organisation: scope.organisation, clientId: scope.clientId },
    team,
  ];

  type Stored = Awaited<ReturnType<typeof anaTrained>>;
  type Work = (
    ctx: OrganisationContext,
    value: unknown,
    s: Scene,
    stored: Stored,
  ) => Promise<unknown>;

  const works: readonly (readonly [string, Work])[] = [
    [
      'insertTraining',
      (ctx, value, s) =>
        insertTraining(ctx, value as ClientSelfScope, newTrainingOf(s.anaFirst), s.anaFirst.id),
    ],
    [
      'storedOfRequest',
      (ctx, value, s, stored) =>
        storedOfRequest(ctx, value as ClientSelfScope, stored.training, s.anaFirst.id),
    ],
    [
      'trainingById',
      (ctx, value, _s, stored) => trainingById(ctx, value as ClientSelfScope, stored.id),
    ],
    ['trainingsOf', (ctx, value) => trainingsOf(ctx, value as ClientSelfScope)],
    [
      'trainingsLoggedOn',
      (ctx, value) => trainingsLoggedOn(ctx, value as ClientSelfScope, '2026-03-02'),
    ],
    [
      'updateTraining',
      (ctx, value, _s, stored) =>
        updateTraining(
          ctx,
          value as ClientSelfScope,
          stored.id,
          null,
          changesTo(stored.training, firstEdit),
          firstEdit,
        ),
    ],
  ];

  it.each(works)(
    'refuses, in %s, a copy or cast of the client self scope, and the team scope, writing nothing',
    async (_name, work) => {
      const s = await trainingsScene();
      const stored = await anaTrained(s);
      const before = await rowsOf(s);
      const team = await inOrganisation(s.first, (ctx) =>
        authorise.clientAsPractitioner(ctx, actorOf(s.bo), s.ana.account.id),
      );
      const wrong = wrongScopes(selfScopeOf(s.ana), team);
      const refusals = [];

      for (const value of wrong) {
        refusals.push(
          await refusedInAFailedTransaction(s.first, (ctx) => work(ctx, value, s, stored)),
        );
      }

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client self scope.')));
      expect(await rowsOf(s)).toEqual(before);
    },
  );
});

/** Runs `read` in the first organisation with the scope `authorise.clientAsPractitioner` gives Bo. */
function asBo<T>(
  s: Scene,
  client: SignedIn,
  read: (ctx: OrganisationContext, scope: ClientTeamScope) => Promise<T>,
): Promise<T> {
  return inOrganisation(s.first, async (ctx) =>
    read(ctx, await authorise.clientAsPractitioner(ctx, actorOf(s.bo), client.account.id)),
  );
}

/** The scope `authorise.clientAsPractitioner` gives the second organisation's practitioner. */
const elsewhereTeamOf = (s: Scene): Promise<ClientTeamScope> =>
  inOrganisation(s.second, (ctx) =>
    authorise.clientAsPractitioner(ctx, actorOf(s.elsewhere), s.elsewhereClient.account.id),
  );

/**
 * Ana's three trainings: `quiet`, on 2 March, no pain reported; `painful`, on 3 March, pain `more`
 * on its second line alone; `edited`, logged on 1 March and edited on 4 March, pain `same` and
 * `less`. Ben's, later than all of hers, edited, with pain `more`; and one in the second
 * organisation, later still, with pain `more` on both lines.
 */
async function teamScene() {
  const s = await trainingsScene();
  const at = (iso: string) => new Date(iso);
  const quiet = await makeTraining(s.anaFirst, {
    loggedAt: at('2026-03-02T08:00:00.000Z'),
    loggedOn: '2026-03-02',
  });
  const painful = await makeTraining(s.anaFirst, {
    loggedAt: at('2026-03-03T08:00:00.000Z'),
    loggedOn: '2026-03-03',
    pains: [null, 'more'],
  });
  const edited = await makeTraining(s.anaSecond, {
    loggedAt: at('2026-03-01T08:00:00.000Z'),
    loggedOn: '2026-03-01',
    editedAt: at('2026-03-04T10:00:00.000Z'),
    pains: ['same', 'less'],
  });
  const ben = await makeTraining(s.benVersion, {
    loggedAt: at('2026-03-05T08:00:00.000Z'),
    loggedOn: '2026-03-05',
    editedAt: at('2026-03-06T08:00:00.000Z'),
    pains: ['more'],
  });
  const elsewhere = await makeTraining(s.elsewhereVersion, {
    loggedAt: at('2026-03-05T09:00:00.000Z'),
    loggedOn: '2026-03-06',
    editedAt: at('2026-03-07T08:00:00.000Z'),
    pains: ['more', 'more'],
  });
  return { ...s, quiet, painful, edited, benTraining: ben, elsewhereTraining: elsewhere };
}

type TeamScene = Awaited<ReturnType<typeof teamScene>>;
type Made = Awaited<ReturnType<typeof makeTraining>>;

const noTally = { count: 0, newestItemTime: null, morePain: false, lastLoggedOn: null };

describe('trainingTallyOf', () => {
  it.each([
    [
      'all of them when since is null',
      null,
      { count: 3, newestItemTime: '2026-03-04T10:00:00.000Z', morePain: true },
    ],
    [
      'the painful one and the one edited after since, though logged before it',
      '2026-03-02T12:00:00.000Z',
      { count: 2, newestItemTime: '2026-03-04T10:00:00.000Z', morePain: true },
    ],
    [
      'none at its own logged time: only one later than since counts',
      '2026-03-03T08:00:00.000Z',
      { count: 1, newestItemTime: '2026-03-04T10:00:00.000Z', morePain: false },
    ],
    [
      'the edited one a millisecond before its edit',
      '2026-03-04T09:59:59.999Z',
      { count: 1, newestItemTime: '2026-03-04T10:00:00.000Z', morePain: false },
    ],
    ['none at the time of the edit', '2026-03-04T10:00:00.000Z', { count: 0, morePain: false }],
  ] as const)(
    "counts Ana's trainings whose latest edit, else logging, is later than since — %s — and answers her newest day logged whatever since",
    async (_what, since, expected) => {
      const s = await teamScene();

      const tally = await asBo(s, s.ana, (ctx, scope) =>
        trainingTallyOf(ctx, scope, since === null ? null : new Date(since)),
      );

      expect(tally).toEqual({
        count: expected.count,
        newestItemTime: 'newestItemTime' in expected ? new Date(expected.newestItemTime) : null,
        morePain: expected.morePain,
        lastLoggedOn: '2026-03-03',
      });
    },
  );

  it('answers no training, no time, no more pain and no day for a client who logged none', async () => {
    const s = await trainingsScene();
    await makeTraining(s.benVersion, { pains: ['more'] });

    expect(await asBo(s, s.ana, (ctx, scope) => trainingTallyOf(ctx, scope, null))).toEqual(
      noTally,
    );
  });

  it("reads none of the second organisation's trainings from the first organisation's context, even with a scope of their client, and their own in theirs", async () => {
    const s = await teamScene();
    const elsewhereTeam = await elsewhereTeamOf(s);

    const read = [
      await inOrganisation(s.first, (ctx) => trainingTallyOf(ctx, elsewhereTeam, null)),
      await inOrganisation(s.second, (ctx) => trainingTallyOf(ctx, elsewhereTeam, null)),
    ];

    expect(read).toEqual([
      noTally,
      {
        count: 1,
        newestItemTime: s.elsewhereTraining.editedAt,
        morePain: true,
        lastLoggedOn: '2026-03-06',
      },
    ]);
  });
});

/** `training` as `openTrainingsOf` answers it. */
const openItemOf = (training: Made, morePain: boolean) => ({
  kind: 'training',
  id: training.id,
  workoutName: training.workoutName,
  loggedAt: training.loggedAt,
  editedAt: training.editedAt,
  itemTime: training.editedAt ?? training.loggedAt,
  morePain,
});

describe('openTrainingsOf', () => {
  it.each([
    [
      'every training when since is null',
      null,
      (s: TeamScene) => [
        openItemOf(s.edited, false),
        openItemOf(s.painful, true),
        openItemOf(s.quiet, false),
      ],
    ],
    [
      'the one logged after since and the one edited after it, though logged before it',
      '2026-03-02T12:00:00.000Z',
      (s: TeamScene) => [openItemOf(s.edited, false), openItemOf(s.painful, true)],
    ],
    ['none at the time of the edit', '2026-03-04T10:00:00.000Z', () => []],
  ] as const)(
    "answers Ana's open trainings, %s, newest item time first, each with more pain worked out over its lines",
    async (_what, since, expected) => {
      const s = await teamScene();

      const open = await asBo(s, s.ana, (ctx, scope) =>
        openTrainingsOf(ctx, scope, since === null ? null : new Date(since)),
      );

      expect(open).toEqual(expected(s));
    },
  );

  it("answers Ben's own alone, and none of the second organisation's from the first organisation's context, even with a scope of their client", async () => {
    const s = await teamScene();
    const elsewhereTeam = await elsewhereTeamOf(s);

    const read = [
      await asBo(s, s.ben, (ctx, scope) => openTrainingsOf(ctx, scope, null)),
      await inOrganisation(s.first, (ctx) => openTrainingsOf(ctx, elsewhereTeam, null)),
      await inOrganisation(s.second, (ctx) => openTrainingsOf(ctx, elsewhereTeam, null)),
    ];

    expect(read).toEqual([
      [openItemOf(s.benTraining, true)],
      [],
      [openItemOf(s.elsewhereTraining, true)],
    ]);
  });
});

/** `training` as `trainingEventsOf` answers it. */
const eventOf = (training: Made, morePain: boolean) => ({
  id: training.id,
  workoutName: training.workoutName,
  loggedAt: training.loggedAt,
  editedAt: training.editedAt,
  morePain,
});

describe('trainingEventsOf', () => {
  it("answers each of Ana's trainings, the latest logged first, with its edit and more pain worked out over its lines", async () => {
    const s = await teamScene();

    const events = await asBo(s, s.ana, (ctx, scope) => trainingEventsOf(ctx, scope));

    expect(events).toEqual([
      eventOf(s.painful, true),
      eventOf(s.quiet, false),
      eventOf(s.edited, false),
    ]);
  });

  it("answers Ben's own alone, and none of the second organisation's from the first organisation's context, even with a scope of their client", async () => {
    const s = await teamScene();
    const elsewhereTeam = await elsewhereTeamOf(s);

    const read = [
      await asBo(s, s.ben, (ctx, scope) => trainingEventsOf(ctx, scope)),
      await inOrganisation(s.first, (ctx) => trainingEventsOf(ctx, elsewhereTeam)),
      await inOrganisation(s.second, (ctx) => trainingEventsOf(ctx, elsewhereTeam)),
    ];

    expect(read).toEqual([
      [eventOf(s.benTraining, true)],
      [],
      [eventOf(s.elsewhereTraining, true)],
    ]);
  });
});

describe('trainingForTeam', () => {
  /** The scope `authorise.client` gives `who` for Ana, in the first organisation. */
  const anaScopeFor = (s: Scene, who: SignedIn) => (ctx: OrganisationContext) =>
    authorise.client(ctx, actorOf(who), s.ana.account.id);

  it("reads Ana's training as trainingById does, for a member of her team and for Ana herself", async () => {
    const s = await trainingsScene();
    const { id, training } = await anaTrained(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await trainingForTeam(ctx, await anaScopeFor(s, s.bo)(ctx), id),
      await trainingForTeam(ctx, await anaScopeFor(s, s.ana)(ctx), id),
    ]);

    expect(read).toEqual([asLogged(id, training), asLogged(id, training)]);
  });

  it("reads null for Ben's training under Ana's scope, to the team and to Ana, and for the second organisation's, even with a scope of its client", async () => {
    const s = await trainingsScene();
    await anaTrained(s);
    const ben = await makeTraining(s.benVersion);
    const elsewhere = await makeTraining(s.elsewhereVersion);
    const elsewhereScope = await inOrganisation(s.second, (ctx) =>
      authorise.client(ctx, actorOf(s.elsewhere), s.elsewhereClient.account.id),
    );

    const read = await inOrganisation(s.first, async (ctx) => [
      await trainingForTeam(ctx, await anaScopeFor(s, s.bo)(ctx), ben.id),
      await trainingForTeam(ctx, await anaScopeFor(s, s.ana)(ctx), ben.id),
      await trainingForTeam(ctx, await anaScopeFor(s, s.bo)(ctx), elsewhere.id),
      await trainingForTeam(ctx, elsewhereScope, elsewhere.id),
    ]);

    expect(read).toEqual([null, null, null, null]);
    // The second organisation's own reader is served it.
    expect(
      await inOrganisation(s.second, (ctx) => trainingForTeam(ctx, elsewhereScope, elsewhere.id)),
    ).toEqual(expect.objectContaining({ id: elsewhere.id }));
  });

  it('reads null, before any query, for an id not in the database form — the stored id in capitals among them', async () => {
    const s = await trainingsScene();
    const { id } = await anaTrained(s);
    const read: unknown[] = [];

    const refused = await refusedInAFailedTransaction(
      s.first,
      async (ctx, scope: ClientScope) => {
        for (const wrong of [id.toUpperCase(), `{${id}}`, id.replaceAll('-', ''), 'training']) {
          read.push(await trainingForTeam(ctx, scope, wrong));
        }
      },
      anaScopeFor(s, s.bo),
    );

    expect(refused).toBeUndefined();
    expect(read).toEqual([null, null, null, null]);
  });
});

describe("the team's readers, the scope checked before any query", () => {
  /** Values that hold a real scope's fields but are not one: copies and casts. */
  const copiesOf = (scope: object): unknown[] => [
    { ...scope },
    Object.freeze({ ...scope }),
    Object.create(Object.getPrototypeOf(scope), Object.getOwnPropertyDescriptors(scope)),
  ];

  type Scopes = { team: ClientTeamScope; client: ClientScope; self: ClientSelfScope };

  /** Bo's team scope and client scope for Ana, and Ana's self scope, made in `ctx`. */
  const scopesIn = async (s: Scene, ctx: OrganisationContext): Promise<Scopes> => ({
    team: await authorise.clientAsPractitioner(ctx, actorOf(s.bo), s.ana.account.id),
    client: await authorise.client(ctx, actorOf(s.bo), s.ana.account.id),
    self: selfScopeOf(s.ana),
  });

  const teamReaders: readonly (readonly [
    string,
    (ctx: OrganisationContext, value: unknown) => Promise<unknown>,
  ])[] = [
    ['trainingTallyOf', (ctx, value) => trainingTallyOf(ctx, value as ClientTeamScope, null)],
    ['openTrainingsOf', (ctx, value) => openTrainingsOf(ctx, value as ClientTeamScope, null)],
    ['trainingEventsOf', (ctx, value) => trainingEventsOf(ctx, value as ClientTeamScope)],
  ];

  it.each(teamReaders)(
    'refuses, in %s, a copy or cast of the team scope, a client scope and a client self scope',
    async (_name, read) => {
      const s = await teamScene();
      const refusals: unknown[] = [];
      let wrong: unknown[] = [];

      await inOrganisation(s.first, async (ctx) => {
        const { team, client, self } = await scopesIn(s, ctx);
        wrong = [
          ...copiesOf(team),
          { clientId: team.clientId, practitionerId: team.practitionerId },
          client,
          self,
        ];
      });
      for (const value of wrong) {
        refusals.push(await refusedInAFailedTransaction(s.first, (ctx) => read(ctx, value)));
      }

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client team scope.')));
    },
  );

  it('refuses, in trainingForTeam, a copy or cast of the client scope, a team scope and a client self scope', async () => {
    const s = await trainingsScene();
    const { id } = await anaTrained(s);
    const refusals: unknown[] = [];
    let wrong: unknown[] = [];

    await inOrganisation(s.first, async (ctx) => {
      const { team, client, self } = await scopesIn(s, ctx);
      wrong = [
        ...copiesOf(client),
        { clientId: client.clientId, viewer: client.viewer },
        team,
        self,
      ];
    });
    for (const value of wrong) {
      refusals.push(
        await refusedInAFailedTransaction(s.first, (ctx) =>
          trainingForTeam(ctx, value as ClientScope, id),
        ),
      );
    }

    expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client scope.')));
  });
});
