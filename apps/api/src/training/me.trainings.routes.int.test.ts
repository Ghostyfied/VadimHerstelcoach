import { randomUUID } from 'node:crypto';
import {
  type SchemaDocument,
  type TrainingEdit,
  type TrainingInput,
  type TrainingList,
  type TrainingView,
  trainingListSchema,
  trainingSummarySchema,
  trainingViewSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import {
  type Account,
  type Exercise,
  makeAccount,
  makeExercise,
  makeSchemaVersion,
  makeTraining,
  makeTrajectory,
  type SchemaVersion,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  cookieOfNotClient,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  notClients,
} from '../../test-support/route-tests.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientSelfScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { editTraining, listTrainings, logTraining, trainingView } from './me.service.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

// A Thursday: 10:00 in Amsterdam.
const moment = new Date('2026-12-17T09:00:00.000Z');
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const ago = (ms: number): Date => new Date(moment.getTime() - ms);

/**
 * Two organisations. In the first, whose time zone is Amsterdam: Robin, a client, signed in, with
 * Bo on the team; Ab, another client, signed in. Bo made three exercises: a squat (repetitions), a
 * leg press (repetitions with weight) and a plank (seconds). In the second: Eva, a client, signed
 * in, and Els, a practitioner, who made a step-up. Robin, Ab and Eva each have a trajectory running
 * since 5 January 2026, so each may log.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const self = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const member = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Bo Lid' },
  });
  const anotherClient = await signInAs(first, 'client', { clock, account: { name: 'Ab Ander' } });
  const squat = await makeExercise(member.account, { name: 'Kniebuiging' });
  const press = await makeExercise(member.account, {
    name: 'Beenpers',
    measure: 'weighted_repetitions',
  });
  const plank = await makeExercise(member.account, { name: 'Plank', measure: 'seconds' });
  const elsewhere = await signInAs(second, 'client', { clock, account: { name: 'Eva Elders' } });
  const elsewherePractitioner = await makeAccount(second, {
    role: 'practitioner',
    name: 'Els Elders',
  });
  const stepUp = await makeExercise(elsewherePractitioner, { name: 'Opstappen' });
  await makeTrajectory(self.account, member.account);
  await makeTrajectory(anotherClient.account, member.account);
  await makeTrajectory(elsewhere.account, elsewherePractitioner);
  return {
    first,
    second,
    self,
    member,
    anotherClient,
    squat,
    press,
    plank,
    elsewhere,
    elsewherePractitioner,
    stepUp,
  };
}

type World = Awaited<ReturnType<typeof practice>>;
type Workout = SchemaDocument['workouts'][number];
type Line = Workout['blocks'][number]['lines'][number];
type SentLine = TrainingInput['lines'][number];
type SentSet = SentLine['sets'][number];
type ViewLine = TrainingView['lines'][number];

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);
type Routes = Awaited<ReturnType<typeof setUp>>;

/** A line of `exercise`: 3 × 10, with 20 kg when the exercise is weighed; a new key. */
const lineOf = (exercise: Pick<Exercise, 'id' | 'measure'>, fields: Partial<Line> = {}): Line => ({
  key: randomUUID(),
  exerciseId: exercise.id,
  measure: exercise.measure,
  sets: 3,
  amount: 10,
  weightKg: exercise.measure === 'weighted_repetitions' ? 20 : null,
  ...fields,
});

/** A workout `name` on `weekdays`, of one block, Kracht, holding `lines`; new keys. */
const workoutOf = (name: string, weekdays: Workout['weekdays'], lines: Line[]): Workout => ({
  key: randomUUID(),
  name,
  weekdays,
  blocks: [{ key: randomUUID(), name: 'Kracht', lines }],
});

/** Saves `workouts` as `client`'s version `number`, by `saver`, a day before the moment. */
const versionOf = (
  client: Account,
  saver: Account,
  workouts: Workout[],
  number = 1,
): Promise<SchemaVersion> =>
  makeSchemaVersion(client, saver, { number, savedAt: ago(day), document: { workouts } });

const linesOf = (workout: Workout): Line[] => workout.blocks.flatMap((block) => block.lines);

/** Each line of `workout` sent with its sets done as prescribed, no effort and no pain. */
const asPrescribed = (workout: Workout): SentLine[] =>
  linesOf(workout).map((line) => ({
    lineKey: line.key,
    effort: null,
    pain: null,
    sets: Array.from({ length: line.sets }, () => ({
      amount: line.amount,
      weightKg: line.weightKg,
      done: true,
    })),
  }));

/** "Done" on `workout` of version `versionNumber`, as prescribed, with a new request id. */
const inputOf = (
  versionNumber: number,
  workout: Workout,
  fields: Partial<TrainingInput> = {},
): TrainingInput => ({
  requestId: randomUUID(),
  versionNumber,
  workoutKey: workout.key,
  note: null,
  lines: asPrescribed(workout),
  ...fields,
});

/** `lines` with the line at `index` changed by `change`. */
const changedLine = (
  lines: readonly SentLine[],
  index: number,
  change: (line: SentLine) => SentLine,
): SentLine[] => lines.map((line, at) => (at === index ? change(line) : line));

/** `line` with its set at `index` replaced by `set`. */
const withSet = (line: SentLine, index: number, set: SentSet): SentLine => ({
  ...line,
  sets: line.sets.map((each, at) => (at === index ? set : each)),
});

/** The view of `line` of `exercise`, with `sets` and the given effort and pain. */
const viewLineOf = (
  line: Line,
  exercise: Pick<Exercise, 'name'>,
  sets: ViewLine['sets'],
  { effort = null, pain = null }: Pick<Partial<ViewLine>, 'effort' | 'pain'> = {},
): ViewLine => ({
  lineKey: line.key,
  exerciseName: exercise.name,
  measure: line.measure,
  prescribed: { sets: line.sets, amount: line.amount, weightKg: line.weightKg },
  effort,
  pain,
  sets,
});

/** `count` sets done as `line` prescribes, marked so. */
const prescribedSets = (line: Line, count = line.sets): ViewLine['sets'] =>
  Array.from({ length: count }, () => ({
    amount: line.amount,
    weightKg: line.weightKg,
    done: true,
    asPrescribed: true,
  }));

/**
 * Robin's schema, version 1: Training A on Monday and Thursday, of the squat (3 × 10), the leg press
 * (3 × 10 @ 20 kg) and the plank (2 × 30 seconds); and Training B on Saturday, of the squat.
 */
async function robinsSchema(w: World) {
  const squatLine = lineOf(w.squat);
  const pressLine = lineOf(w.press);
  const plankLine = lineOf(w.plank, { sets: 2, amount: 30 });
  const workout = workoutOf('Training A', [1, 4], [squatLine, pressLine, plankLine]);
  const other = workoutOf('Training B', [6], [lineOf(w.squat)]);
  const version = await versionOf(w.self.account, w.member.account, [workout, other]);
  return { workout, other, version, squatLine, pressLine, plankLine };
}

type Schema = Awaited<ReturnType<typeof robinsSchema>>;

// The places of Training A's leg press and plank lines.
const press = 1;
const plank = 2;

/** The response's body, parsed with the shared training schema; the status must be `status`. */
async function viewIn(response: Response, status = 200): Promise<TrainingView> {
  expect(response.status).toBe(status);
  return trainingViewSchema.parse(await response.json());
}

/** The response's body, parsed with the shared list schema; the status must be 200. */
async function listIn(response: Response): Promise<TrainingList> {
  expect(response.status).toBe(200);
  return trainingListSchema.parse(await response.json());
}

/** An edit of `view` that sends what it holds, based on its `editedAt`. */
const unchangedEditOf = (view: TrainingView): TrainingEdit => ({
  basedOnEditedAt: view.editedAt,
  note: view.note,
  lines: view.lines.map((line) => ({
    lineKey: line.lineKey,
    effort: line.effort,
    pain: line.pain,
    sets: line.sets.map(({ amount, weightKg, done }) => ({ amount, weightKg, done })),
  })),
});

const trainingsPath = '/api/me/trainings';
const trainingPath = (id: string): string => `/api/me/trainings/${id}`;

/** Robin's stored training of Training A, every set done as prescribed, read through the route. */
async function robinsTraining(
  w: World,
  routes: Routes,
  fields: Parameters<typeof makeTraining>[1],
) {
  const schema = await robinsSchema(w);
  const stored = await makeTraining(schema.version, { workoutKey: schema.workout.key, ...fields });
  const view = await viewIn(await routes.call('GET', trainingPath(stored.id), w.self.cookie));
  return { ...schema, stored, view };
}

/** The ids of every training line and set of the organisation, in order. */
async function lineAndSetIds(organisation: { readonly id: string }) {
  return {
    lines: (await ownerRows('training_lines', organisation)).map((row) => row.id),
    sets: (await ownerRows('training_sets', organisation)).map((row) => row.id),
  };
}

describe('the trainings routes, for the callers of kind E', () => {
  type Call = {
    readonly method: 'GET' | 'POST' | 'PUT';
    readonly path: (id: string) => string;
    readonly body: (input: TrainingInput, edit: TrainingEdit) => unknown;
  };
  const calls: readonly Call[] = [
    { method: 'POST', path: () => trainingsPath, body: (input) => input },
    { method: 'GET', path: () => trainingsPath, body: () => undefined },
    { method: 'GET', path: trainingPath, body: () => undefined },
    { method: 'PUT', path: trainingPath, body: (_input, edit) => edit },
  ];

  it.each(
    notClients.flatMap(([who, status, code]) =>
      calls.map((call) => ({ ...call, who, status, code })),
    ),
  )(
    'answers $method of a trainings route for $who with $status $code, naming nothing of the training and changing nothing',
    async ({ method, path, body, who, status, code }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const { workout, view } = await robinsTraining(w, routes, { note: 'Ging goed.' });
      const input = inputOf(1, workout);
      const edit = { ...unchangedEditOf(view), note: 'Toch zwaar.' };
      const cookie = await cookieOfNotClient(who, w.self.account, clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(method, path(view.id), cookie, body(input, edit));

      await expectRefused(response.clone(), status, code);
      const text = await response.text();
      for (const name of ['Training A', 'Kniebuiging', 'Ging goed.', view.id]) {
        expect(text).not.toContain(name);
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: the client is served by it.
      expect(
        (await routes.call(method, path(view.id), w.self.cookie, body(input, edit))).status,
      ).toBeLessThan(300);
    },
  );

  it('answers the access check before the body: not_allowed to a member of the team sending a body that is not JSON or not a training, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { view } = await robinsTraining(w, routes, {});
    const before = await bothOf(w.first, w.second);

    for (const [method, path] of [
      ['POST', trainingsPath],
      ['PUT', trainingPath(view.id)],
    ] as const) {
      for (const body of ['not json', { requestId: 'abc', lines: [{ weightKg: 12.3 }] }]) {
        await expectRefused(
          await routes.call(method, path, w.member.cookie, body),
          403,
          'not_allowed',
        );
      }
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("serves another client of the organisation and a client of another organisation only their own: none of Robin's trainings listed, read or changed", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { view } = await robinsTraining(w, routes, {});
    const before = await bothOf(w.first, w.second);

    for (const other of [w.anotherClient, w.elsewhere]) {
      expect(await listIn(await routes.call('GET', trainingsPath, other.cookie))).toEqual({
        trainings: [],
      });
      await expectRefused(
        await routes.call('GET', trainingPath(view.id), other.cookie),
        404,
        'not_found',
      );
      await expectRefused(
        await routes.call('PUT', trainingPath(view.id), other.cookie, {
          ...unchangedEditOf(view),
          note: 'Overgeschreven.',
        }),
        404,
        'not_found',
      );
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('POST /api/me/trainings', () => {
  it('answers 201 with the training as stored: untouched sets as prescribed, changed sets with the values entered, a set not done with no amount or weight unless one was sent, and effort, pain and note empty when not sent', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout, version, squatLine, pressLine, plankLine } = await robinsSchema(w);
    const routes = await setUp(clock);
    const sent = asPrescribed(workout);
    const lines = changedLine(
      changedLine(sent, press, (line) => ({
        ...withSet(withSet(line, 1, { amount: 8, weightKg: 22.5, done: true }), 2, {
          amount: null,
          weightKg: null,
          done: false,
        }),
        effort: 7,
        pain: 'same',
      })),
      plank,
      (line) => ({
        // A set not done with the seconds held, and one typed with the prescribed values.
        ...withSet(withSet(line, 0, { amount: 20, weightKg: null, done: false }), 1, {
          amount: 30,
          weightKg: null,
          done: true,
        }),
        pain: 'less',
      }),
    );
    const input = inputOf(1, workout, { lines });

    const view = await viewIn(await routes.call('POST', trainingsPath, w.self.cookie, input), 201);

    expect(view).toEqual({
      id: expect.any(String),
      loggedAt: moment.toISOString(),
      loggedOn: '2026-12-17',
      editedAt: null,
      workoutName: 'Training A',
      note: null,
      lines: [
        viewLineOf(squatLine, w.squat, prescribedSets(squatLine)),
        viewLineOf(
          pressLine,
          w.press,
          [
            { amount: 10, weightKg: 20, done: true, asPrescribed: true },
            { amount: 8, weightKg: 22.5, done: true, asPrescribed: false },
            { amount: null, weightKg: null, done: false, asPrescribed: false },
          ],
          { effort: 7, pain: 'same' },
        ),
        viewLineOf(
          plankLine,
          w.plank,
          [
            { amount: 20, weightKg: null, done: false, asPrescribed: false },
            { amount: 30, weightKg: null, done: true, asPrescribed: true },
          ],
          { pain: 'less' },
        ),
      ],
    });
    expect(await ownerRows('trainings', w.first)).toEqual([
      expect.objectContaining({
        id: view.id,
        client_account_id: w.self.account.id,
        request_id: input.requestId,
        schema_version_id: version.id,
        workout_key: workout.key,
      }),
    ]);
    expect(await viewIn(await routes.call('GET', trainingPath(view.id), w.self.cookie))).toEqual(
      view,
    );
  });

  it.each([
    ['a note sent empty as no note', '', null],
    [
      'a note with a line break as it was typed',
      'Zwaar vandaag.\nKnie hield.',
      'Zwaar vandaag.\nKnie hield.',
    ],
  ])('reads back %s', async (_what, note, expected) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const routes = await setUp(clock);

    const view = await viewIn(
      await routes.call('POST', trainingsPath, w.self.cookie, inputOf(1, workout, { note })),
      201,
    );

    expect(view.note).toBe(expected);
    expect((await ownerRows('trainings', w.first)).map((row) => row.note)).toEqual([expected]);
  });

  it.each([
    ['in winter', '2026-12-16T23:30:00.000Z', '2026-12-17'],
    ['in summer time', '2026-06-16T22:30:00.000Z', '2026-06-17'],
  ])(
    "logs a training at 00:30 in Amsterdam, before midnight UTC, on the organisation's day, %s",
    async (_when, loggedAt, loggedOn) => {
      const clock = testClock(new Date(loggedAt));
      const w = await practice(clock);
      const { workout } = await robinsSchema(w);
      const routes = await setUp(clock);

      const view = await viewIn(
        await routes.call('POST', trainingsPath, w.self.cookie, inputOf(1, workout)),
        201,
      );

      expect([view.loggedAt, view.loggedOn]).toEqual([loggedAt, loggedOn]);
    },
  );

  it('answers a second send of the same request id 200 with the same training, stored once', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const routes = await setUp(clock);
    const input = inputOf(1, workout, { note: 'Eerste keer.' });

    const first = await viewIn(await routes.call('POST', trainingsPath, w.self.cookie, input), 201);
    const after = await bothOf(w.first, w.second);
    clock.advance(minute);
    const again = await viewIn(await routes.call('POST', trainingsPath, w.self.cookie, input), 200);

    expect(again).toEqual(first);
    expect(await bothOf(w.first, w.second)).toEqual(after);
    expect(after.first.trainings).toHaveLength(1);
    expect(after.first.training_lines).toHaveLength(3);
    expect(after.first.training_sets).toHaveLength(8);
  });

  it("stores another client's own training for an equal request id, in the organisation and in another, leaving Robin's as it was", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    await versionOf(w.anotherClient.account, w.member.account, [workout]);
    const evas = workoutOf('Training E', [4], [lineOf(w.stepUp)]);
    await versionOf(w.elsewhere.account, w.elsewherePractitioner, [evas]);
    const routes = await setUp(clock);
    const input = inputOf(1, workout);
    const robins = await viewIn(
      await routes.call('POST', trainingsPath, w.self.cookie, input),
      201,
    );

    const abs = await viewIn(
      await routes.call('POST', trainingsPath, w.anotherClient.cookie, input),
      201,
    );
    const evasView = await viewIn(
      await routes.call('POST', trainingsPath, w.elsewhere.cookie, {
        ...inputOf(1, evas),
        requestId: input.requestId,
      }),
      201,
    );

    expect(new Set([robins.id, abs.id, evasView.id]).size).toBe(3);
    expect(evasView.workoutName).toBe('Training E');
    expect(
      (await ownerRows('trainings', w.first)).map((row) => [row.client_account_id, row.request_id]),
    ).toEqual(
      expect.arrayContaining([
        [w.self.account.id, input.requestId],
        [w.anotherClient.account.id, input.requestId],
      ]),
    );
    expect(await viewIn(await routes.call('GET', trainingPath(robins.id), w.self.cookie))).toEqual(
      robins,
    );
  });

  it.each([
    ['another workout of the same version', (s: Schema) => inputOf(1, s.other)],
    ['the same workout of another version', (s: Schema) => inputOf(2, s.workout)],
  ])(
    'answers conflict to the same request id sent for %s, storing nothing',
    async (_what, otherInput) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const schema = await robinsSchema(w);
      await versionOf(w.self.account, w.member.account, [schema.workout, schema.other], 2);
      const routes = await setUp(clock);
      const input = inputOf(1, schema.workout);
      await viewIn(await routes.call('POST', trainingsPath, w.self.cookie, input), 201);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('POST', trainingsPath, w.self.cookie, {
          ...otherInput(schema),
          requestId: input.requestId,
        }),
        409,
        'conflict',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it("builds against the version sent, not the newest: a training of an older version keeps that version's prescription", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const squatLine = lineOf(w.squat);
    const workout = workoutOf('Training A', [4], [squatLine]);
    const older = await versionOf(w.self.account, w.member.account, [workout]);
    const newerLine = { ...squatLine, sets: 2, amount: 12 };
    await versionOf(
      w.self.account,
      w.member.account,
      [
        {
          ...workout,
          name: 'Training A2',
          blocks: [{ key: randomUUID(), name: 'K', lines: [newerLine] }],
        },
      ],
      2,
    );
    const routes = await setUp(clock);

    const view = await viewIn(
      await routes.call('POST', trainingsPath, w.self.cookie, inputOf(1, workout)),
      201,
    );

    expect(view.workoutName).toBe('Training A');
    expect(view.lines).toEqual([viewLineOf(squatLine, w.squat, prescribedSets(squatLine))]);
    expect((await ownerRows('trainings', w.first)).map((row) => row.schema_version_id)).toEqual([
      older.id,
    ]);
  });

  it("leaves a logged training unchanged when the exercise's name and measure change in the library and a new version is saved", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout, squatLine } = await robinsSchema(w);
    const routes = await setUp(clock);
    const logged = await viewIn(
      await routes.call('POST', trainingsPath, w.self.cookie, inputOf(1, workout)),
      201,
    );

    const changed = await routes.call('PUT', `/api/exercises/${w.squat.id}`, w.member.cookie, {
      name: 'Diepe kniebuiging',
      measure: 'seconds',
      instructions: '',
    });
    const saved = await routes.call(
      'PUT',
      `/api/clients/${w.self.account.id}/schema`,
      w.member.cookie,
      {
        basedOn: 1,
        workouts: [
          {
            key: workout.key,
            name: 'Training A nieuw',
            weekdays: [4],
            blocks: [
              {
                key: randomUUID(),
                name: 'Kracht',
                lines: [
                  {
                    key: squatLine.key,
                    exerciseId: w.squat.id,
                    sets: 2,
                    amount: 5,
                    weightKg: null,
                  },
                ],
              },
            ],
          },
        ],
      },
    );

    expect([changed.status, saved.status]).toEqual([204, 200]);
    expect(await viewIn(await routes.call('GET', trainingPath(logged.id), w.self.cookie))).toEqual(
      logged,
    );
    expect(logged.lines[0]).toMatchObject({
      exerciseName: 'Kniebuiging',
      measure: 'repetitions',
      prescribed: { sets: 3, amount: 10, weightKg: null },
    });
  });

  it('logs a workout with no weekday and one of another weekday than today', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const noDay = workoutOf('Los', [], [lineOf(w.squat)]);
    const monday = workoutOf('Maandag', [1], [lineOf(w.plank, { amount: 45 })]);
    await versionOf(w.self.account, w.member.account, [noDay, monday]);
    const routes = await setUp(clock);

    for (const workout of [noDay, monday]) {
      const view = await viewIn(
        await routes.call('POST', trainingsPath, w.self.cookie, inputOf(1, workout)),
        201,
      );
      expect([view.workoutName, view.loggedOn]).toEqual([workout.name, '2026-12-17']);
    }
  });

  const pressSet = (set: SentSet) => (s: Schema) =>
    inputOf(1, s.workout, {
      lines: changedLine(asPrescribed(s.workout), press, (line) => withSet(line, 0, set)),
    });

  it.each([
    ['a weight above 500 kg', pressSet({ amount: 10, weightKg: 500.5, done: true })],
    ['a weight off the 0.5 kg step', pressSet({ amount: 10, weightKg: 12.3, done: true })],
    ['a weight below 0', pressSet({ amount: 10, weightKg: -0.5, done: true })],
    [
      'a done set of a weighed line with no weight',
      pressSet({ amount: 10, weightKg: null, done: true }),
    ],
    ['a done set with no amount', pressSet({ amount: null, weightKg: 20, done: true })],
    [
      'a weight on a line not weighed',
      (s: Schema) =>
        inputOf(1, s.workout, {
          lines: changedLine(asPrescribed(s.workout), 0, (line) =>
            withSet(line, 0, { amount: 10, weightKg: 5, done: true }),
          ),
        }),
    ],
    [
      'more than 300 repetitions',
      (s: Schema) =>
        inputOf(1, s.workout, {
          lines: changedLine(asPrescribed(s.workout), 0, (line) =>
            withSet(line, 0, { amount: 301, weightKg: null, done: true }),
          ),
        }),
    ],
    [
      'more than 3,600 seconds',
      (s: Schema) =>
        inputOf(1, s.workout, {
          lines: changedLine(asPrescribed(s.workout), plank, (line) =>
            withSet(line, 0, { amount: 3601, weightKg: null, done: true }),
          ),
        }),
    ],
    [
      'a line left out',
      (s: Schema) => inputOf(1, s.workout, { lines: asPrescribed(s.workout).slice(0, 2) }),
    ],
    [
      'a line sent twice',
      (s: Schema) => {
        const lines = asPrescribed(s.workout);
        return inputOf(1, s.workout, { lines: [...lines, lines[0] as SentLine] });
      },
    ],
    [
      'a line with a set too few',
      (s: Schema) =>
        inputOf(1, s.workout, {
          lines: changedLine(asPrescribed(s.workout), 0, (line) => ({
            ...line,
            sets: line.sets.slice(1),
          })),
        }),
    ],
    [
      'a line with a set too many',
      (s: Schema) =>
        inputOf(1, s.workout, {
          lines: changedLine(asPrescribed(s.workout), plank, (line) => ({
            ...line,
            sets: [...line.sets, { amount: 30, weightKg: null, done: true }],
          })),
        }),
    ],
    [
      'an effort above 10',
      (s: Schema) =>
        inputOf(1, s.workout, {
          lines: changedLine(asPrescribed(s.workout), 0, (line) => ({ ...line, effort: 11 })),
        }),
    ],
    [
      'a pain value that is none of the three',
      (s: Schema) => ({
        ...inputOf(1, s.workout),
        lines: changedLine(asPrescribed(s.workout), 0, (line) => ({
          ...line,
          pain: 'worse' as SentLine['pain'],
        })),
      }),
    ],
    [
      'a note with a control character',
      (s: Schema) => inputOf(1, s.workout, { note: `Knie${String.fromCharCode(7)}` }),
    ],
    [
      'a request id in upper case',
      (s: Schema) => inputOf(1, s.workout, { requestId: randomUUID().toUpperCase() }),
    ],
    [
      'a field a training does not have',
      (s: Schema) => ({ ...inputOf(1, s.workout), mood: 'blij' }),
    ],
    ['a body that is not JSON', () => 'not json'],
  ] as const)(
    'answers invalid_input to the client for %s, storing nothing',
    async (_what, bodyOf: (s: Schema) => unknown) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const schema = await robinsSchema(w);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('POST', trainingsPath, w.self.cookie, bodyOf(schema)),
        400,
        'invalid_input',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['a version number past the newest', (_w: World, s: Schema) => inputOf(2, s.workout)],
    [
      "the number of a version only another client has, with that client's workout",
      async (w: World) => {
        const abs = workoutOf('Van Ab', [4], [lineOf(w.squat)]);
        await versionOf(w.anotherClient.account, w.member.account, [abs]);
        await versionOf(w.anotherClient.account, w.member.account, [abs], 2);
        return inputOf(2, abs);
      },
    ],
    [
      'a workout key of no workout of the version',
      (_w: World, s: Schema) => ({ ...inputOf(1, s.workout), workoutKey: randomUUID() }),
    ],
    [
      'the key of a workout of the newest version that the version sent does not have',
      async (w: World, s: Schema) => {
        const added = workoutOf('Nieuw', [4], [lineOf(w.squat)]);
        await versionOf(w.self.account, w.member.account, [s.workout, added], 2);
        return inputOf(1, added);
      },
    ],
    [
      'a line key of no line of the workout',
      (_w: World, s: Schema) =>
        inputOf(1, s.workout, {
          lines: changedLine(asPrescribed(s.workout), 0, (line) => ({
            ...line,
            lineKey: randomUUID(),
          })),
        }),
    ],
  ] as const)(
    'answers not_found to the client for %s, storing nothing',
    async (_what, inputFor: (w: World, s: Schema) => TrainingInput | Promise<TrainingInput>) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const schema = await robinsSchema(w);
      const routes = await setUp(clock);
      const input = await inputFor(w, schema);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('POST', trainingsPath, w.self.cookie, input),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it('answers not_found to a client with no schema, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', trainingsPath, w.anotherClient.cookie, inputOf(1, workout)),
      404,
      'not_found',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('GET /api/me/trainings', () => {
  it("lists the client's trainings newest first, each with its id, times, day, workout name and edited mark alone", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { version, workout, other } = await robinsSchema(w);
    const oldest = await makeTraining(version, {
      workoutKey: workout.key,
      loggedAt: ago(3 * day),
      loggedOn: '2026-12-14',
    });
    const newest = await makeTraining(version, {
      workoutKey: other.key,
      loggedAt: ago(hour),
      loggedOn: '2026-12-17',
    });
    const middle = await makeTraining(version, {
      workoutKey: workout.key,
      loggedAt: ago(day),
      loggedOn: '2026-12-16',
      editedAt: ago(2 * hour),
    });
    const abs = await versionOf(w.anotherClient.account, w.member.account, [workout]);
    await makeTraining(abs, { loggedAt: ago(minute), loggedOn: '2026-12-17' });
    const routes = await setUp(clock);

    const response = await routes.call('GET', trainingsPath, w.self.cookie);
    const body = (await response.clone().json()) as { trainings: object[] };
    const list = await listIn(response);

    expect(list).toEqual({
      trainings: [
        {
          id: newest.id,
          loggedAt: ago(hour).toISOString(),
          loggedOn: '2026-12-17',
          workoutName: 'Training B',
          editedAt: null,
        },
        {
          id: middle.id,
          loggedAt: ago(day).toISOString(),
          loggedOn: '2026-12-16',
          workoutName: 'Training A',
          editedAt: ago(2 * hour).toISOString(),
        },
        {
          id: oldest.id,
          loggedAt: ago(3 * day).toISOString(),
          loggedOn: '2026-12-14',
          workoutName: 'Training A',
          editedAt: null,
        },
      ],
    });
    expect(Object.keys(body)).toEqual(['trainings']);
    for (const item of body.trainings) {
      expect(Object.keys(item).sort()).toEqual(Object.keys(trainingSummarySchema.shape).sort());
    }
  });

  it('lists nothing for a client with no training', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    expect(await listIn(await routes.call('GET', trainingsPath, w.self.cookie))).toEqual({
      trainings: [],
    });
  });
});

describe('GET /api/me/trainings/:id', () => {
  it('answers the stored training with its lines and sets in order', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { stored, view, squatLine, pressLine, plankLine } = await robinsTraining(w, routes, {
      loggedAt: ago(hour),
      loggedOn: '2026-12-17',
      note: 'Goed.',
      editedAt: ago(minute),
    });

    expect(view).toEqual({
      id: stored.id,
      loggedAt: ago(hour).toISOString(),
      loggedOn: '2026-12-17',
      editedAt: ago(minute).toISOString(),
      workoutName: 'Training A',
      note: 'Goed.',
      lines: [
        viewLineOf(squatLine, w.squat, prescribedSets(squatLine)),
        viewLineOf(pressLine, w.press, prescribedSets(pressLine)),
        viewLineOf(plankLine, w.plank, prescribedSets(plankLine)),
      ],
    });
  });

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's training's id in upper case", (_w: World, id: string) => id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    [
      "another client's training",
      async (w: World) => {
        const abs = await versionOf(w.anotherClient.account, w.member.account, [
          workoutOf('Van Ab', [4], [lineOf(w.squat)]),
        ]);
        return (await makeTraining(abs)).id;
      },
    ],
    [
      "a training of another organisation's client",
      async (w: World) => {
        const evas = await versionOf(w.elsewhere.account, w.elsewherePractitioner, [
          workoutOf('Van Eva', [4], [lineOf(w.stepUp)]),
        ]);
        return (await makeTraining(evas)).id;
      },
    ],
  ] as const)(
    'answers not_found to the client for %s',
    async (_what, idOf: (w: World, id: string) => string | Promise<string>) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const { view } = await robinsTraining(w, routes, {});
      const id = await idOf(w, view.id);

      await expectRefused(
        await routes.call('GET', trainingPath(id), w.self.cookie),
        404,
        'not_found',
      );
    },
  );
});

describe('PUT /api/me/trainings/:id', () => {
  it('stores the changes and the time of the edit, clears "as prescribed" on a changed set alone, and deletes no row', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { view, pressLine, plankLine, squatLine } = await robinsTraining(w, routes, {
      loggedAt: ago(hour),
      loggedOn: '2026-12-17',
    });
    const ids = await lineAndSetIds(w.first);
    clock.advance(10 * minute);
    const edit = unchangedEditOf(view);
    const lines = changedLine(
      changedLine(
        changedLine(edit.lines, 0, (line) => ({ ...line, effort: 6, pain: 'more' })),
        press,
        (line) => withSet(line, 1, { amount: 8, weightKg: 20, done: true }),
      ),
      plank,
      (line) => withSet(line, 0, { amount: null, weightKg: null, done: false }),
    );

    const edited = await viewIn(
      await routes.call('PUT', trainingPath(view.id), w.self.cookie, {
        ...edit,
        note: 'Derde set zwaar.',
        lines,
      }),
    );

    expect(edited).toEqual({
      ...view,
      editedAt: new Date(moment.getTime() + 10 * minute).toISOString(),
      note: 'Derde set zwaar.',
      lines: [
        viewLineOf(squatLine, w.squat, prescribedSets(squatLine), { effort: 6, pain: 'more' }),
        viewLineOf(pressLine, w.press, [
          { amount: 10, weightKg: 20, done: true, asPrescribed: true },
          { amount: 8, weightKg: 20, done: true, asPrescribed: false },
          { amount: 10, weightKg: 20, done: true, asPrescribed: true },
        ]),
        viewLineOf(plankLine, w.plank, [
          { amount: null, weightKg: null, done: false, asPrescribed: false },
          { amount: 30, weightKg: null, done: true, asPrescribed: true },
        ]),
      ],
    });
    expect(await lineAndSetIds(w.first)).toEqual(ids);
    expect(await viewIn(await routes.call('GET', trainingPath(view.id), w.self.cookie))).toEqual(
      edited,
    );
  });

  it("takes two edits in a row, each sent with the previous answer's editedAt", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const { view } = await robinsTraining(w, routes, {});

    clock.advance(minute);
    const first = await viewIn(
      await routes.call('PUT', trainingPath(view.id), w.self.cookie, {
        ...unchangedEditOf(view),
        note: 'Een.',
      }),
    );
    clock.advance(minute);
    const second = await viewIn(
      await routes.call('PUT', trainingPath(view.id), w.self.cookie, {
        ...unchangedEditOf(first),
        note: 'Twee.',
      }),
    );

    expect([first.editedAt, second.editedAt, second.note]).toEqual([
      new Date(moment.getTime() + minute).toISOString(),
      new Date(moment.getTime() + 2 * minute).toISOString(),
      'Twee.',
    ]);
  });

  it.each([
    ['the editedAt it was read with', (view: TrainingView) => view.editedAt],
    ['no editedAt, as if never edited', () => null],
    ['an earlier editedAt', () => ago(2 * hour).toISOString()],
  ])(
    'answers an edit that changes nothing 200 with the stored training, writing nothing, when sent with %s',
    async (_what, basedOn: (view: TrainingView) => string | null) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const { view } = await robinsTraining(w, routes, { editedAt: ago(hour) });
      const before = await bothOf(w.first, w.second);
      clock.advance(minute);

      const answered = await viewIn(
        await routes.call('PUT', trainingPath(view.id), w.self.cookie, {
          ...unchangedEditOf(view),
          // An untouched note field, sent empty, is no change to no note.
          note: '',
          basedOnEditedAt: basedOn(view),
        }),
      );

      expect(answered).toEqual(view);
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['no editedAt, as if never edited', null],
    ['an earlier editedAt', ago(2 * hour).toISOString()],
    ['a later editedAt', ago(minute).toISOString()],
  ])(
    'answers conflict to an edit that would change something, sent with %s, changing nothing',
    async (_what, basedOnEditedAt) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const { view } = await robinsTraining(w, routes, { editedAt: ago(hour) });
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('PUT', trainingPath(view.id), w.self.cookie, {
          ...unchangedEditOf(view),
          note: 'Op een oud scherm.',
          basedOnEditedAt,
        }),
        409,
        'conflict',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    [
      'a weight off the 0.5 kg step',
      (edit: TrainingEdit) => ({
        ...edit,
        lines: changedLine(edit.lines, press, (line) =>
          withSet(line, 0, { amount: 10, weightKg: 12.3, done: true }),
        ),
      }),
    ],
    [
      'a weight on a line not weighed',
      (edit: TrainingEdit) => ({
        ...edit,
        lines: changedLine(edit.lines, 0, (line) =>
          withSet(line, 0, { amount: 10, weightKg: 5, done: true }),
        ),
      }),
    ],
    [
      'a line with a set too few',
      (edit: TrainingEdit) => ({
        ...edit,
        lines: changedLine(edit.lines, 0, (line) => ({ ...line, sets: line.sets.slice(1) })),
      }),
    ],
    ['a line left out', (edit: TrainingEdit) => ({ ...edit, lines: edit.lines.slice(1) })],
    [
      'a basedOnEditedAt that is not a time',
      (edit: TrainingEdit) => ({ ...edit, basedOnEditedAt: 'gisteren' }),
    ],
    [
      'a field an edit does not have',
      (edit: TrainingEdit) => ({ ...edit, requestId: randomUUID() }),
    ],
    ['a body that is not JSON', () => 'not json'],
  ] as const)(
    'answers invalid_input to the client for %s, changing nothing',
    async (_what, bodyOf: (edit: TrainingEdit) => unknown) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const { view } = await robinsTraining(w, routes, {});
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call(
          'PUT',
          trainingPath(view.id),
          w.self.cookie,
          bodyOf({ ...unchangedEditOf(view), note: 'Veranderd.' }),
        ),
        400,
        'invalid_input',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ['an unknown id', () => randomUUID()],
    [
      "another client's training",
      async (w: World) => {
        const abs = await versionOf(w.anotherClient.account, w.member.account, [
          workoutOf('Van Ab', [4], [lineOf(w.squat)]),
        ]);
        return (await makeTraining(abs)).id;
      },
    ],
    [
      "a training of another organisation's client",
      async (w: World) => {
        const evas = await versionOf(w.elsewhere.account, w.elsewherePractitioner, [
          workoutOf('Van Eva', [4], [lineOf(w.stepUp)]),
        ]);
        return (await makeTraining(evas)).id;
      },
    ],
  ] as const)(
    'answers not_found to the client for %s, changing nothing',
    async (_what, idOf: (w: World) => string | Promise<string>) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const { view } = await robinsTraining(w, routes, {});
      const id = await idOf(w);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('PUT', trainingPath(id), w.self.cookie, {
          ...unchangedEditOf(view),
          note: 'Niet van mij.',
        }),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('the trainings answers', () => {
  it("hold exactly the shared schema's keys, at every level, when logged, read and edited", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const routes = await setUp(clock);
    const logged = await routes.call('POST', trainingsPath, w.self.cookie, inputOf(1, workout));
    const { id } = (await logged.clone().json()) as { id: string };
    const read = await routes.call('GET', trainingPath(id), w.self.cookie);
    const view = await viewIn(read.clone());
    const edited = await routes.call('PUT', trainingPath(id), w.self.cookie, {
      ...unchangedEditOf(view),
      note: 'Veranderd.',
    });

    for (const [response, status] of [
      [logged, 201],
      [read, 200],
      [edited, 200],
    ] as const) {
      const body = (await response.clone().json()) as {
        lines: { prescribed: object; sets: object[] }[];
      };
      await viewIn(response, status);
      expect(Object.keys(body).sort()).toEqual(Object.keys(trainingViewSchema.shape).sort());
      const [line] = body.lines;
      expect(Object.keys(line ?? {}).sort()).toEqual(
        ['effort', 'exerciseName', 'lineKey', 'measure', 'pain', 'prescribed', 'sets'].sort(),
      );
      expect(Object.keys(line?.prescribed ?? {}).sort()).toEqual(['amount', 'sets', 'weightKg']);
      expect(Object.keys(line?.sets[0] ?? {}).sort()).toEqual(
        ['amount', 'asPrescribed', 'done', 'weightKg'].sort(),
      );
    }
  });
});

describe('the log of logging and editing a training', () => {
  it('holds neither the note nor the pain value', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const routes = await setUp(clock);
    const loggedNote = 'Mijn knie zeurt sinds gisteren';
    const editedNote = 'Na het koelen beter';

    const logged = await viewIn(
      await routes.call(
        'POST',
        trainingsPath,
        w.self.cookie,
        inputOf(1, workout, {
          note: loggedNote,
          lines: changedLine(asPrescribed(workout), 0, (line) => ({ ...line, pain: 'more' })),
        }),
      ),
      201,
    );
    const edited = await viewIn(
      await routes.call('PUT', trainingPath(logged.id), w.self.cookie, {
        ...unchangedEditOf(logged),
        note: editedNote,
        lines: changedLine(unchangedEditOf(logged).lines, 0, (line) => ({ ...line, pain: 'less' })),
      }),
    );

    expect([edited.note, edited.lines[0]?.pain]).toEqual([editedNote, 'less']);
    // Each request was logged, with its route.
    expect(routes.capture.entries.map((entry) => entry.route)).toEqual([
      '/api/me/trainings',
      '/api/me/trainings/:id',
    ]);
    const logText = JSON.stringify(routes.capture.entries);
    for (const kept of [loggedNote, editedNote, 'more', 'less', 'pain', 'note']) {
      expect(logText).not.toContain(kept);
    }
  });
});

describe('logTraining, listTrainings, trainingView and editTraining, handed a value that is not a real ClientSelfScope', () => {
  it('refuse a copy or a cast of a real scope, and any other scope, before any query, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout, version } = await robinsSchema(w);
    const stored = await makeTraining(version, { workoutKey: workout.key });
    const real = authorise.clientSelf(actorOf(w.self));
    const wrong: unknown[] = [
      { ...real },
      Object.freeze({ ...real }),
      Object.create(Object.getPrototypeOf(real), Object.getOwnPropertyDescriptors(real)),
      { organisation: real.organisation, clientId: w.self.account.id },
      await inOrganisation(w.first, (ctx) =>
        authorise.client(ctx, actorOf(w.self), w.self.account.id),
      ),
      await inOrganisation(w.first, (ctx) =>
        authorise.clientAsPractitioner(ctx, actorOf(w.member), w.self.account.id),
      ),
    ];
    const input = inputOf(1, workout);
    const edit: TrainingEdit = {
      basedOnEditedAt: null,
      note: 'Veranderd.',
      lines: asPrescribed(workout),
    };
    const before = await bothOf(w.first, w.second);
    const calls = [
      (ctx: OrganisationContext, value: unknown) =>
        logTraining(ctx, value as ClientSelfScope, input, clock),
      (ctx: OrganisationContext, value: unknown) => listTrainings(ctx, value as ClientSelfScope),
      (ctx: OrganisationContext, value: unknown) =>
        trainingView(ctx, value as ClientSelfScope, stored.id),
      (ctx: OrganisationContext, value: unknown) =>
        editTraining(ctx, value as ClientSelfScope, stored.id, edit, clock),
    ];

    const refusals: unknown[] = [];
    for (const call of calls) {
      for (const value of wrong) {
        refusals.push(await refusedInAFailedTransaction(w.first, (ctx) => call(ctx, value)));
      }
    }

    expect(refusals).toEqual(
      Array(calls.length * wrong.length).fill(new Error('Not a client self scope.')),
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
    // The real scope is served.
    const { training, created } = await inOrganisation(w.first, (ctx) =>
      logTraining(ctx, real, input, clock),
    );
    expect([training.workoutName, created]).toEqual(['Training A', true]);
  });

  it("refuse, before any query, a training id not in the database's form", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const real = authorise.clientSelf(actorOf(w.self));
    const edit: TrainingEdit = { basedOnEditedAt: null, note: null, lines: asPrescribed(workout) };

    const refusals = [
      await refusedInAFailedTransaction(w.first, (ctx) => trainingView(ctx, real, 'abc')),
      await refusedInAFailedTransaction(w.first, (ctx) =>
        editTraining(ctx, real, 'abc', edit, clock),
      ),
    ];

    expect(refusals.map((refused) => (refused as { code?: string }).code)).toEqual([
      'not_found',
      'not_found',
    ]);
  });
});
