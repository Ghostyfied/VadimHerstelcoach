import { randomUUID } from 'node:crypto';
import {
  type SchemaDocument,
  type TodayView,
  todayViewSchema,
  type WorkoutForTraining,
  workoutForTrainingSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusedInAFailedTransaction,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  type Exercise,
  makeAccount,
  makeExercise,
  makeSchemaVersion,
  makeTraining,
  makeUpdatesSeen,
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
import { markSeen, today, workoutForTraining } from './me.service.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

// A Thursday: 10:00 in Amsterdam.
const moment = new Date('2026-12-17T09:00:00.000Z');
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const ago = (ms: number): Date => new Date(moment.getTime() - ms);

/**
 * Two organisations. In the first, whose time zone is Amsterdam: Robin, a client, signed in, whose
 * team has two members, Bo and Cor; Ab, another client, signed in. Bo made five exercises: a squat
 * with instructions and a YouTube video, a leg press with an uploaded video that is ready, a plank
 * with one still being prepared, a bridge with an unlisted Vimeo video, and a lunge with no video.
 * In the second: Eva, a client, signed in, and Els, a practitioner.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const self = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const member = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Bo Lid' },
  });
  const colleague = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Cor Collega' },
  });
  const anotherClient = await signInAs(first, 'client', { clock, account: { name: 'Ab Ander' } });
  const squat = await makeExercise(member.account, {
    name: 'Kniebuiging',
    instructions: 'Rug recht.\nLangzaam zakken.',
    videoSite: 'youtube',
    videoRef: 'dQw4w9WgXcQ',
  });
  const press = await makeExercise(member.account, {
    name: 'Beenpers',
    measure: 'weighted_repetitions',
    videoId: randomUUID(),
    videoState: 'ready',
    videoUploadedAt: ago(day),
  });
  const plank = await makeExercise(member.account, {
    name: 'Plank',
    measure: 'seconds',
    videoId: randomUUID(),
    videoState: 'being_prepared',
    videoUploadedAt: ago(5 * minute),
  });
  const bridge = await makeExercise(member.account, {
    name: 'Brug',
    videoSite: 'vimeo',
    videoRef: '76979871',
    videoKey: 'a1b2c3',
  });
  const lunge = await makeExercise(member.account, { name: 'Uitvalspas' });
  const elsewhere = await signInAs(second, 'client', { clock, account: { name: 'Eva Elders' } });
  const elsewherePractitioner = await makeAccount(second, {
    role: 'practitioner',
    name: 'Els Elders',
  });
  return {
    first,
    second,
    self,
    member,
    colleague,
    anotherClient,
    squat,
    press,
    plank,
    bridge,
    lunge,
    elsewhere,
    elsewherePractitioner,
  };
}

type World = Awaited<ReturnType<typeof practice>>;
type Workout = SchemaDocument['workouts'][number];
type Line = Workout['blocks'][number]['lines'][number];

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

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

/** Saves `workouts` as `client`'s version `number`, by `saver` at `savedAt`. */
const versionOf = (
  client: Account,
  saver: Account,
  workouts: Workout[],
  { number = 1, savedAt = ago(day) }: { number?: number; savedAt?: Date } = {},
): Promise<SchemaVersion> =>
  makeSchemaVersion(client, saver, { number, savedAt, document: { workouts } });

/** A training of `version`'s workout `workout`, logged at `loggedAt` on the day `loggedOn`. */
const loggedTraining = (
  version: SchemaVersion,
  workout: Workout,
  loggedAt: Date,
  loggedOn: string,
) => makeTraining(version, { workoutKey: workout.key, loggedAt, loggedOn });

/** The response's body, parsed with the shared today schema; the status must be 200. */
async function todayIn(response: Response): Promise<TodayView> {
  expect(response.status).toBe(200);
  return todayViewSchema.parse(await response.json());
}

/** The response's body, parsed with the shared workout schema; the status must be 200. */
async function workoutIn(response: Response): Promise<WorkoutForTraining> {
  expect(response.status).toBe(200);
  return workoutForTrainingSchema.parse(await response.json());
}

const todayPath = '/api/me/today';
const seenPath = '/api/me/updates/seen';
const workoutPath = (key: string): string => `/api/me/workouts/${key}`;

/** Sets the stored time zone of `organisation` as the owner role. */
async function setTimeZone(organisation: { readonly id: string }, timeZone: string) {
  await workerOwnerPool().query('update organisations set time_zone = $1 where id = $2', [
    timeZone,
    organisation.id,
  ]);
}

/** Robin's schema: workout A on Monday and Thursday, of the squat and the leg press. */
async function robinsSchema(w: World) {
  const workout = workoutOf('Training A', [1, 4], [lineOf(w.squat), lineOf(w.press)]);
  const version = await versionOf(w.self.account, w.member.account, [workout]);
  return { workout, version };
}

type Route = readonly ['GET' | 'POST', (w: World, workoutKey: string) => string, unknown];

// The three routes of this file, each with the body a call sends.
const clientRoutes: readonly Route[] = [
  ['GET', () => todayPath, undefined],
  ['POST', () => seenPath, { upTo: ago(hour).toISOString() }],
  ['GET', (_w, key) => workoutPath(key), undefined],
];

describe('the client routes, for the callers of kind E', () => {
  it.each(
    notClients.flatMap(([who, status, code]) =>
      clientRoutes.map(([method, pathOf, body]) => ({ method, pathOf, body, who, status, code })),
    ),
  )(
    'answers $method of a client route for $who with $status $code, naming nothing of the schema and changing nothing',
    async ({ method, pathOf, body, who, status, code }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const { workout } = await robinsSchema(w);
      const routes = await setUp(clock);
      const cookie = await cookieOfNotClient(who, w.self.account, clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(method, pathOf(w, workout.key), cookie, body);

      await expectRefused(response.clone(), status, code);
      const text = await response.text();
      for (const name of ['Training A', 'Kracht', 'Kniebuiging', 'Bo Lid']) {
        expect(text).not.toContain(name);
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: the client is served by it.
      expect(
        (await routes.call(method, pathOf(w, workout.key), w.self.cookie, body)).status,
      ).toBeLessThan(300);
    },
  );

  it('answers the access check before the body: not_allowed to a member of the team sending a body that is not JSON or not a mark, changing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    for (const body of ['not json', { upTo: 'yesterday' }]) {
      await expectRefused(
        await routes.call('POST', seenPath, w.member.cookie, body),
        403,
        'not_allowed',
      );
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("serves another client of the organisation and a client of another organisation only their own: no schema, no update and none of Robin's workouts, changing only their own mark", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const routes = await setUp(clock);

    for (const other of [w.anotherClient, w.elsewhere]) {
      const before = await bothOf(w.first, w.second);
      const view = await todayIn(await routes.call('GET', todayPath, other.cookie));
      expect(view).toEqual({
        date: '2026-12-17',
        weekday: 4,
        schema: null,
        nextTrainingDate: null,
        updates: [],
        trajectory: { state: 'none' },
      });
      await expectRefused(
        await routes.call('GET', workoutPath(workout.key), other.cookie),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);

      const marked = await routes.call('POST', seenPath, other.cookie, {
        upTo: ago(hour).toISOString(),
      });

      expect(marked.status).toBe(204);
      const marks = await ownerRows('client_updates_seen', {
        id: other.account.organisationId,
      });
      expect(marks).toEqual([
        expect.objectContaining({ client_account_id: other.account.id, seen_at: ago(hour) }),
      ]);
    }
    const robinsMarks = (await ownerRows('client_updates_seen', w.first)).filter(
      (row) => row.client_account_id === w.self.account.id,
    );
    expect(robinsMarks).toEqual([]);
  });
});

describe('GET /api/me/today', () => {
  it("answers today's workouts in the document's order, each with its exercise count and whether it falls today, one logged today marked with the latest time of that day, and the next training day", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const a = workoutOf('Training A', [1, 4], [lineOf(w.squat), lineOf(w.press)]);
    const b = workoutOf('Training B', [4], [lineOf(w.plank)]);
    const c = workoutOf('Training C', [6], [lineOf(w.squat), lineOf(w.bridge), lineOf(w.lunge)]);
    const version = await versionOf(w.self.account, w.member.account, [a, b, c]);
    await loggedTraining(version, a, ago(2 * hour), '2026-12-17');
    await loggedTraining(version, a, ago(30 * minute), '2026-12-17');
    // Yesterday's training of C, and Ab's of B today: neither is Robin's today.
    await loggedTraining(version, c, ago(15 * hour), '2026-12-16');
    const abs = await versionOf(w.anotherClient.account, w.member.account, [a, b, c]);
    await loggedTraining(abs, b, ago(hour), '2026-12-17');
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const view = await todayIn(await routes.call('GET', todayPath, w.self.cookie));

    expect(view).toEqual({
      date: '2026-12-17',
      weekday: 4,
      schema: {
        versionNumber: 1,
        workouts: [
          {
            key: a.key,
            name: 'Training A',
            weekdays: [1, 4],
            exerciseCount: 2,
            today: true,
            loggedTodayAt: ago(30 * minute).toISOString(),
          },
          {
            key: b.key,
            name: 'Training B',
            weekdays: [4],
            exerciseCount: 1,
            today: true,
            loggedTodayAt: null,
          },
          {
            key: c.key,
            name: 'Training C',
            weekdays: [6],
            exerciseCount: 3,
            today: false,
            loggedTodayAt: null,
          },
        ],
      },
      nextTrainingDate: '2026-12-19',
      updates: [{ kind: 'schema', savedAt: ago(day).toISOString(), savedBy: { name: 'Bo Lid' } }],
      trajectory: { state: 'none' },
    });
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers the newest version only, whose number it gives', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await versionOf(w.self.account, w.member.account, [workoutOf('Oud', [4], [lineOf(w.squat)])]);
    const newer = workoutOf('Nieuw', [4], [lineOf(w.lunge)]);
    await versionOf(w.self.account, w.colleague.account, [newer], {
      number: 2,
      savedAt: ago(hour),
    });
    const routes = await setUp(clock);

    const view = await todayIn(await routes.call('GET', todayPath, w.self.cookie));

    expect(view.schema?.versionNumber).toBe(2);
    expect(view.schema?.workouts.map((workout) => workout.key)).toEqual([newer.key]);
  });

  it.each([
    ['on Monday and Saturday', [1, 6], '2026-12-19'],
    ['on Monday only', [1], '2026-12-21'],
    ['on no weekday', [], null],
  ] as const)(
    'answers a Thursday as a rest day, no workout falling today, with the next training day, for a schema %s',
    async (_what, weekdays, next) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await versionOf(w.self.account, w.member.account, [
        workoutOf('Training A', [...weekdays], [lineOf(w.squat)]),
      ]);
      const routes = await setUp(clock);

      const view = await todayIn(await routes.call('GET', todayPath, w.self.cookie));

      expect(view.schema?.workouts.map((workout) => workout.today)).toEqual([false]);
      expect(view.nextTrainingDate).toBe(next);
    },
  );

  it('answers a client with no schema as having none, though another client of the organisation has one', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await versionOf(w.anotherClient.account, w.member.account, [
      workoutOf('Training A', [4], [lineOf(w.squat)]),
    ]);
    const routes = await setUp(clock);

    const view = await todayIn(await routes.call('GET', todayPath, w.self.cookie));

    expect(view).toEqual({
      date: '2026-12-17',
      weekday: 4,
      schema: null,
      nextTrainingDate: null,
      updates: [],
      trajectory: { state: 'none' },
    });
  });

  it("lists every version saved since the client's mark, newest first, with the saver's name and when, and never the saver's account id", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const workouts = () => [workoutOf('Training A', [4], [lineOf(w.squat)])];
    await versionOf(w.self.account, w.member.account, workouts(), { savedAt: ago(3 * day) });
    await versionOf(w.self.account, w.colleague.account, workouts(), {
      number: 2,
      savedAt: ago(2 * day),
    });
    await versionOf(w.self.account, w.member.account, workouts(), {
      number: 3,
      savedAt: ago(day),
    });
    const routes = await setUp(clock);
    const all = [
      { kind: 'schema', savedAt: ago(day).toISOString(), savedBy: { name: 'Bo Lid' } },
      { kind: 'schema', savedAt: ago(2 * day).toISOString(), savedBy: { name: 'Cor Collega' } },
      { kind: 'schema', savedAt: ago(3 * day).toISOString(), savedBy: { name: 'Bo Lid' } },
    ];

    const unmarked = await routes.call('GET', todayPath, w.self.cookie);
    const text = await unmarked.clone().text();
    expect((await todayIn(unmarked)).updates).toEqual(all);
    for (const id of [w.member.account.id, w.colleague.account.id]) {
      expect(text).not.toContain(id);
    }

    // A mark at the first version's time: it is not saved after it.
    await makeUpdatesSeen(w.self.account, { seenAt: ago(3 * day) });
    const marked = await todayIn(await routes.call('GET', todayPath, w.self.cookie));
    expect(marked.updates).toEqual(all.slice(0, 2));
  });

  it.each([
    [
      'in winter',
      '2026-12-16T23:30:00.000Z',
      '2026-12-16T12:00:00.000Z',
      '2026-12-16T23:45:00.000Z',
    ],
    [
      'in summer time',
      '2026-06-16T22:30:00.000Z',
      '2026-06-16T12:00:00.000Z',
      '2026-06-16T22:45:00.000Z',
    ],
  ])(
    "marks a workout logged at 00:30 in Amsterdam, before midnight UTC, done on the 17th's today screen and not on the 16th's, %s",
    async (_when, loggedAt, onThe16th, onThe17th) => {
      const clock = testClock(new Date(onThe16th));
      const w = await practice(clock);
      const workout = workoutOf('Training A', [1, 2, 3, 4, 5, 6, 7], [lineOf(w.squat)]);
      const version = await versionOf(w.self.account, w.member.account, [workout], {
        savedAt: new Date('2026-01-01T09:00:00.000Z'),
      });
      // As a training logged then is stored: on the organisation's day.
      await loggedTraining(version, workout, new Date(loggedAt), `${loggedAt.slice(0, 8)}17`);
      const routes = await setUp(clock);
      const loggedTodayOf = (view: TodayView) => view.schema?.workouts[0]?.loggedTodayAt;

      const earlier = await todayIn(await routes.call('GET', todayPath, w.self.cookie));
      clock.advance(new Date(onThe17th).getTime() - new Date(onThe16th).getTime());
      const later = await todayIn(await routes.call('GET', todayPath, w.self.cookie));

      expect([earlier.date, loggedTodayOf(earlier)]).toEqual([onThe16th.slice(0, 10), null]);
      expect([later.date, loggedTodayOf(later)]).toEqual([`${onThe16th.slice(0, 8)}17`, loggedAt]);
    },
  );

  it.each([
    ['a time zone Intl does not know', 'Mars/Olympus_Mons'],
    ['an empty time zone', ''],
  ])(
    'answers a server fault, never a default zone, for %s stored on the organisation',
    async (_what, timeZone) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await robinsSchema(w);
      await setTimeZone(w.first, timeZone);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(await routes.call('GET', todayPath, w.self.cookie), 500, 'unexpected');
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it("answers exactly the shared schema's keys, at every level", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { version, workout } = await robinsSchema(w);
    await loggedTraining(version, workout, ago(hour), '2026-12-17');
    const routes = await setUp(clock);

    const response = await routes.call('GET', todayPath, w.self.cookie);
    const body = (await response.clone().json()) as Record<string, never>;
    await todayIn(response);

    const shape = todayViewSchema.shape;
    expect(Object.keys(body).sort()).toEqual(Object.keys(shape).sort());
    const schema = body.schema as { workouts: object[] };
    expect(Object.keys(schema).sort()).toEqual(['versionNumber', 'workouts']);
    expect(Object.keys(schema.workouts[0] ?? {}).sort()).toEqual(
      ['exerciseCount', 'key', 'loggedTodayAt', 'name', 'today', 'weekdays'].sort(),
    );
    const [update] = body.updates as object[];
    expect(Object.keys(update ?? {}).sort()).toEqual(['kind', 'savedAt', 'savedBy']);
    expect(Object.keys((update as { savedBy: object }).savedBy)).toEqual(['name']);
    expect(Object.keys(body.trajectory)).toEqual(['state']);
  });
});

describe('POST /api/me/updates/seen', () => {
  it('marks the updates seen up to upTo and answers 204 with no body: a version saved after upTo stays on the list', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const workouts = () => [workoutOf('Training A', [4], [lineOf(w.squat)])];
    await versionOf(w.self.account, w.member.account, workouts(), { savedAt: ago(2 * day) });
    await versionOf(w.self.account, w.colleague.account, workouts(), {
      number: 2,
      savedAt: ago(day),
    });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call('POST', seenPath, w.self.cookie, {
      upTo: ago(2 * day).toISOString(),
    });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    const marks = await ownerRows('client_updates_seen', w.first);
    expect(marks).toEqual([
      expect.objectContaining({
        organisation_id: w.first.id,
        client_account_id: w.self.account.id,
        seen_at: ago(2 * day),
      }),
    ]);
    // The one row added; nothing else of either organisation changed.
    expect(await bothOf(w.first, w.second)).toEqual({
      ...before,
      first: { ...before.first, client_updates_seen: marks },
    });
    const view = await todayIn(await routes.call('GET', todayPath, w.self.cookie));
    expect(view.updates).toEqual([
      { kind: 'schema', savedAt: ago(day).toISOString(), savedBy: { name: 'Cor Collega' } },
    ]);
  });

  it('keeps a later mark when upTo is earlier: the mark never moves back', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeUpdatesSeen(w.self.account, { seenAt: ago(hour) });
    const routes = await setUp(clock);

    const response = await routes.call('POST', seenPath, w.self.cookie, {
      upTo: ago(day).toISOString(),
    });

    expect(response.status).toBe(204);
    expect((await ownerRows('client_updates_seen', w.first)).map((row) => row.seen_at)).toEqual([
      ago(hour),
    ]);
  });

  it('accepts an upTo of now and answers invalid_input to one a millisecond after now, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', seenPath, w.self.cookie, {
        upTo: new Date(moment.getTime() + 1).toISOString(),
      }),
      400,
      'invalid_input',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);

    const response = await routes.call('POST', seenPath, w.self.cookie, {
      upTo: moment.toISOString(),
    });
    expect(response.status).toBe(204);
    expect((await ownerRows('client_updates_seen', w.first)).map((row) => row.seen_at)).toEqual([
      moment,
    ]);
  });

  it.each([
    ['a body that is not JSON', 'not json'],
    ['no upTo', {}],
    ['an upTo that is not a time', { upTo: 'gisteren' }],
    ['an upTo with an offset', { upTo: '2026-12-17T08:00:00+01:00' }],
    ['a field a mark does not have', { upTo: '2026-12-16T09:00:00.000Z', seen: true }],
  ])('answers invalid_input to the client for %s, storing nothing', async (_what, body) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    await expectRefused(
      await routes.call('POST', seenPath, w.self.cookie, body),
      400,
      'invalid_input',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});

describe('GET /api/me/workouts/:workoutKey', () => {
  it("answers the newest version's workout with each line's prescription and its exercise's id, name, instructions and video for a client at the clock's time", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const old = workoutOf('Training A', [4], [lineOf(w.lunge)]);
    await versionOf(w.self.account, w.member.account, [old], { savedAt: ago(2 * day) });
    const squatLine = lineOf(w.squat);
    const pressLine = lineOf(w.press, { weightKg: 22.5, sets: 4 });
    const plankLine = lineOf(w.plank, { amount: 45 });
    const bridgeLine = lineOf(w.bridge);
    const lungeLine = lineOf(w.lunge, { sets: 2, amount: 12 });
    const workout: Workout = {
      key: old.key,
      name: 'Training A',
      weekdays: [1, 4],
      blocks: [
        { key: randomUUID(), name: 'Warming-up', lines: [squatLine, pressLine] },
        { key: randomUUID(), name: 'Kracht', lines: [plankLine, bridgeLine, lungeLine] },
      ],
    };
    await versionOf(w.self.account, w.colleague.account, [workout], {
      number: 2,
      savedAt: ago(day),
    });
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const view = await workoutIn(await routes.call('GET', workoutPath(old.key), w.self.cookie));

    const lineView = (line: Line, exercise: Exercise, video: unknown) => ({
      key: line.key,
      exercise: {
        id: exercise.id,
        name: exercise.name,
        instructions: exercise.instructions,
        video,
      },
      measure: line.measure,
      sets: line.sets,
      amount: line.amount,
      weightKg: line.weightKg,
    });
    expect(view).toEqual({
      versionNumber: 2,
      workout: {
        key: workout.key,
        name: 'Training A',
        blocks: [
          {
            key: workout.blocks[0]?.key,
            name: 'Warming-up',
            lines: [
              lineView(squatLine, w.squat, { kind: 'link', site: 'youtube', ref: 'dQw4w9WgXcQ' }),
              lineView(pressLine, w.press, { kind: 'upload' }),
            ],
          },
          {
            key: workout.blocks[1]?.key,
            name: 'Kracht',
            lines: [
              lineView(plankLine, w.plank, null),
              lineView(bridgeLine, w.bridge, {
                kind: 'link',
                site: 'vimeo',
                ref: '76979871',
                key: 'a1b2c3',
              }),
              lineView(lungeLine, w.lunge, null),
            ],
          },
        ],
      },
    });
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("answers an upload being prepared, and one failed past the preparation's limit, as no video, and a ready one as the upload, at the injected clock's time", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const workout = workoutOf('Training A', [4], [lineOf(w.plank)]);
    await versionOf(w.self.account, w.member.account, [workout]);
    const routes = await setUp(clock);
    const videoOf = async () =>
      (await workoutIn(await routes.call('GET', workoutPath(workout.key), w.self.cookie))).workout
        .blocks[0]?.lines[0]?.exercise.video;

    // Uploaded five minutes ago and still being prepared: not to be played yet.
    expect(await videoOf()).toBeNull();
    // Fifteen minutes after its upload and still not ready, it has failed.
    clock.advance(11 * minute);
    expect(await videoOf()).toBeNull();
    await workerOwnerPool().query("update exercises set video_state = 'ready' where id = $1", [
      w.plank.id,
    ]);
    expect(await videoOf()).toEqual({ kind: 'upload' });
  });

  it("answers exactly the shared schema's keys, at every level", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
    const routes = await setUp(clock);

    const response = await routes.call('GET', workoutPath(workout.key), w.self.cookie);
    const body = (await response.clone().json()) as {
      workout: { blocks: { lines: { exercise: object }[] }[] };
    };
    await workoutIn(response);

    expect(Object.keys(body).sort()).toEqual(Object.keys(workoutForTrainingSchema.shape).sort());
    expect(Object.keys(body.workout).sort()).toEqual(['blocks', 'key', 'name']);
    const [block] = body.workout.blocks;
    expect(Object.keys(block ?? {}).sort()).toEqual(['key', 'lines', 'name']);
    const [line] = block?.lines ?? [];
    expect(Object.keys(line ?? {}).sort()).toEqual(
      ['amount', 'exercise', 'key', 'measure', 'sets', 'weightKg'].sort(),
    );
    expect(Object.keys(line?.exercise ?? {}).sort()).toEqual(
      ['id', 'instructions', 'name', 'video'].sort(),
    );
  });

  it.each([
    ['abc, a text that is not a key', () => 'abc'],
    ["the workout's key in upper case", (_w: World, key: string) => key.toUpperCase()],
    ['an unknown key', () => randomUUID()],
    [
      "the key of a workout of Robin's older version only",
      async (w: World) => {
        const gone = workoutOf('Weg', [4], [lineOf(w.squat)]);
        await versionOf(w.self.account, w.member.account, [gone], { savedAt: ago(3 * day) });
        await versionOf(
          w.self.account,
          w.member.account,
          [workoutOf('A', [4], [lineOf(w.lunge)])],
          {
            number: 2,
          },
        );
        return gone.key;
      },
    ],
    [
      "the key of another client's workout",
      async (w: World) => {
        const theirs = workoutOf('Van Ab', [4], [lineOf(w.squat)]);
        await versionOf(w.anotherClient.account, w.member.account, [theirs]);
        return theirs.key;
      },
    ],
    [
      "the key of a workout of another organisation's client",
      async (w: World) => {
        const exercise = await makeExercise(w.elsewherePractitioner, { name: 'Opstappen' });
        const theirs = workoutOf('Van Eva', [4], [lineOf(exercise)]);
        await versionOf(w.elsewhere.account, w.elsewherePractitioner, [theirs]);
        return theirs.key;
      },
    ],
  ] as const)(
    'answers not_found to the client for %s, changing nothing',
    async (_what, keyOf: (w: World, key: string) => string | Promise<string>) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const key = await keyOf(w, randomUUID());
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('GET', workoutPath(key), w.self.cookie),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it('answers not_found to a client with no schema', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);

    await expectRefused(
      await routes.call('GET', workoutPath(randomUUID()), w.self.cookie),
      404,
      'not_found',
    );
  });
});

describe('today, markSeen and workoutForTraining, handed a value that is not a real ClientSelfScope', () => {
  it('refuse a copy or a cast of a real scope, and any other scope, before any query, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const { workout } = await robinsSchema(w);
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
    const before = await bothOf(w.first, w.second);
    const calls = [
      (ctx: OrganisationContext, value: unknown) => today(ctx, value as ClientSelfScope, clock),
      (ctx: OrganisationContext, value: unknown) =>
        markSeen(ctx, value as ClientSelfScope, ago(hour), clock),
      (ctx: OrganisationContext, value: unknown) =>
        workoutForTraining(ctx, value as ClientSelfScope, workout.key, clock),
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
    await inOrganisation(w.first, (ctx) => markSeen(ctx, real, ago(hour), clock));
    expect((await ownerRows('client_updates_seen', w.first)).map((row) => row.seen_at)).toEqual([
      ago(hour),
    ]);
  });

  it("refuse, before any query, an upTo after now and a workout key not in the database's form", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const real = authorise.clientSelf(actorOf(w.self));

    const refusals = [
      await refusedInAFailedTransaction(w.first, (ctx) =>
        markSeen(ctx, real, new Date(moment.getTime() + 1), clock),
      ),
      await refusedInAFailedTransaction(w.first, (ctx) =>
        workoutForTraining(ctx, real, 'abc', clock),
      ),
    ];

    expect(refusals.map((refused) => (refused as { code?: string }).code)).toEqual([
      'invalid_input',
      'not_found',
    ]);
  });
});
