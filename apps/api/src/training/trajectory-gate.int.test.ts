import { randomUUID } from 'node:crypto';
import {
  type ClientTrajectory,
  clientTrajectorySchema,
  type SchemaDocument,
  type TodayView,
  type TrainingInput,
  type TrainingView,
  todayViewSchema,
  trainingViewSchema,
} from '@herstelcoach/shared';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import { inOrganisation, ownerRows } from '../../test-support/databases.ts';
import {
  makeExercise,
  makeHandledMark,
  makeSchemaVersion,
  makeTraining,
  makeTrajectory,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
  oneThenTheOther,
} from '../../test-support/route-tests.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise } from '../access/authorise.ts';
import { ConflictError } from '../errors.ts';
import { logTraining } from './me.service.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

// A Thursday: 10:00 in Amsterdam.
const moment = new Date('2026-12-17T09:00:00.000Z');
const today = '2026-12-17';

type Workout = SchemaDocument['workouts'][number];

/**
 * In the first of two organisations, whose time zone is Amsterdam: Robin, a client, signed in,
 * whose team has Bo, who saved Robin's schema of two workouts, A and B, a day before the moment,
 * and Cor, who starts and ends Robin's trajectories; all signed in.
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
  const squat = await makeExercise(member.account, { name: 'Kniebuiging' });
  const workoutOf = (name: string): Workout => ({
    key: randomUUID(),
    name,
    weekdays: [4],
    blocks: [
      {
        key: randomUUID(),
        name: 'Kracht',
        lines: [
          {
            key: randomUUID(),
            exerciseId: squat.id,
            measure: squat.measure,
            sets: 2,
            amount: 10,
            weightKg: null,
          },
        ],
      },
    ],
  });
  const workout = workoutOf('Training A');
  const other = workoutOf('Training B');
  const version = await makeSchemaVersion(self.account, member.account, {
    number: 1,
    savedAt: new Date(moment.getTime() - 24 * 60 * 60 * 1000),
    document: { workouts: [workout, other] },
  });
  return { first, second, self, member, colleague, workout, other, version };
}

type World = Awaited<ReturnType<typeof practice>>;

/** "Done" on `workout`, every set as prescribed, with a new request id unless given. */
const inputOf = (workout: Workout, fields: Partial<TrainingInput> = {}): TrainingInput => ({
  requestId: randomUUID(),
  versionNumber: 1,
  workoutKey: workout.key,
  note: null,
  lines: workout.blocks.flatMap((block) =>
    block.lines.map((line) => ({
      lineKey: line.key,
      effort: null,
      pain: null,
      sets: Array.from({ length: line.sets }, () => ({
        amount: line.amount,
        weightKg: line.weightKg,
        done: true,
      })),
    })),
  ),
  ...fields,
});

/** A change of `view`'s note, based on its `editedAt`. */
const noteChangeOf = (view: TrainingView, note: string) => ({
  basedOnEditedAt: view.editedAt,
  note,
  lines: view.lines.map((line) => ({
    lineKey: line.lineKey,
    effort: line.effort,
    pain: line.pain,
    sets: line.sets.map(({ amount, weightKg, done }) => ({ amount, weightKg, done })),
  })),
});

const trainingsPath = '/api/me/trainings';
const trainingPath = (id: string): string => `/api/me/trainings/${id}`;
const endPath = (w: World, id: string): string =>
  `/api/clients/${w.self.account.id}/trajectories/${id}/end`;

/** The response's body, parsed with the shared training schema; the status must be `status`. */
async function viewIn(response: Response, status = 200): Promise<TrainingView> {
  expect(response.status).toBe(status);
  return trainingViewSchema.parse(await response.json());
}

/** The response's body, parsed with the shared today schema; the status must be 200. */
async function todayIn(response: Response): Promise<TodayView> {
  expect(response.status).toBe(200);
  return todayViewSchema.parse(await response.json());
}

/** Robin's trainings as the owner role reads them: id, request id and note. */
async function robinsTrainings(w: World) {
  return (await ownerRows('trainings', w.first))
    .filter((row) => row.client_account_id === w.self.account.id)
    .map((row) => ({ id: row.id, requestId: row.request_id, note: row.note }));
}

type State = {
  readonly name: string;
  /** Gives Robin the state's trajectory; none for `none`. */
  readonly make: (w: World) => Promise<unknown>;
  readonly trajectory: ClientTrajectory;
  readonly logs: boolean;
};

const states: readonly State[] = [
  {
    name: 'running from a past start date, in its second week',
    make: (w) =>
      makeTrajectory(w.self.account, w.colleague.account, {
        startDate: '2026-12-07',
        endDate: '2027-02-28',
      }),
    trajectory: {
      state: 'running',
      startDate: '2026-12-07',
      endDate: '2027-02-28',
      week: { number: 2, of: 12 },
    },
    logs: true,
  },
  {
    name: 'running from today',
    make: (w) =>
      makeTrajectory(w.self.account, w.colleague.account, {
        startDate: today,
        endDate: '2027-01-27',
      }),
    trajectory: {
      state: 'running',
      startDate: today,
      endDate: '2027-01-27',
      week: { number: 1, of: 6 },
    },
    logs: true,
  },
  {
    name: 'running past its end date, in its last week',
    make: (w) => makeTrajectory(w.self.account, w.colleague.account),
    trajectory: {
      state: 'running',
      startDate: '2026-01-05',
      endDate: '2026-03-29',
      week: { number: 12, of: 12 },
    },
    logs: true,
  },
  {
    name: 'planned from tomorrow',
    make: (w) =>
      makeTrajectory(w.self.account, w.colleague.account, {
        startDate: '2026-12-18',
        endDate: '2027-01-31',
      }),
    trajectory: { state: 'planned', startDate: '2026-12-18', endDate: '2027-01-31' },
    logs: false,
  },
  {
    // 23:30 UTC on the 16th is the 17th in Amsterdam: the day it ended is the organisation's.
    name: 'ended just after midnight in Amsterdam',
    make: (w) =>
      makeTrajectory(w.self.account, w.colleague.account, {
        endedAt: new Date('2026-12-16T23:30:00.000Z'),
      }),
    trajectory: {
      state: 'ended',
      startDate: '2026-01-05',
      endDate: '2026-03-29',
      endedOn: '2026-12-17',
    },
    logs: false,
  },
  {
    name: 'none started',
    make: async () => {},
    trajectory: { state: 'none' },
    logs: false,
  },
];

describe('logging and changing a training, by the state of the trajectory', () => {
  it.each(states)(
    'with a trajectory $name: stores and changes a training only while it runs, and reads trainings, a training, the workouts and today in every state',
    async ({ make, trajectory, logs }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const stored = await makeTraining(w.version, {
        workoutKey: w.workout.key,
        note: 'Ging goed.',
      });
      await make(w);
      const routes = await appWithRecordingMailer(clock);
      const view = await viewIn(await routes.call('GET', trainingPath(stored.id), w.self.cookie));
      const before = await bothOf(w.first, w.second);

      const logged = await routes.call('POST', trainingsPath, w.self.cookie, inputOf(w.workout));
      const changed = await routes.call(
        'PUT',
        trainingPath(stored.id),
        w.self.cookie,
        noteChangeOf(view, 'Toch zwaar.'),
      );

      if (logs) {
        await viewIn(logged, 201);
        expect((await viewIn(changed)).note).toBe('Toch zwaar.');
        const notes = (await robinsTrainings(w)).map((row) => row.note);
        expect(notes).toHaveLength(2);
        expect(notes).toEqual(expect.arrayContaining([null, 'Toch zwaar.']));
      } else {
        await expectRefused(logged, 409, 'conflict');
        await expectRefused(changed, 409, 'conflict');
        expect(await bothOf(w.first, w.second)).toEqual(before);
      }
      const list = await routes.call('GET', trainingsPath, w.self.cookie);
      expect(list.status).toBe(200);
      expect(
        await viewIn(await routes.call('GET', trainingPath(stored.id), w.self.cookie)),
      ).toEqual(expect.objectContaining({ id: stored.id }));
      const workout = await routes.call('GET', `/api/me/workouts/${w.workout.key}`, w.self.cookie);
      expect(workout.status).toBe(200);
      const seen = await routes.call('POST', '/api/me/updates/seen', w.self.cookie, {
        upTo: moment.toISOString(),
      });
      expect(seen.status).toBe(204);
      const view17th = await todayIn(await routes.call('GET', '/api/me/today', w.self.cookie));
      expect(view17th.trajectory).toEqual(trajectory);
    },
  );

  // 23:30 UTC on the 16th is 00:30 on the 17th in Amsterdam: the gate's day is the organisation's.
  it.each([
    [
      'starts on the organisation’s day, the 17th, which is still the 16th in UTC',
      '2026-12-17',
      true,
    ],
    ['starts on the 18th, the day after the organisation’s', '2026-12-18', false],
  ])(
    'at 00:30 in Amsterdam, stores and changes a training only when the trajectory %s',
    async (_when, startDate, logs) => {
      const clock = testClock(new Date('2026-12-16T23:30:00.000Z'));
      const w = await practice(clock);
      const stored = await makeTraining(w.version, {
        workoutKey: w.workout.key,
        note: 'Ging goed.',
      });
      await makeTrajectory(w.self.account, w.colleague.account, {
        startDate,
        endDate: '2027-02-28',
      });
      const routes = await appWithRecordingMailer(clock);
      const view = await viewIn(await routes.call('GET', trainingPath(stored.id), w.self.cookie));
      const before = await bothOf(w.first, w.second);

      const logged = await routes.call('POST', trainingsPath, w.self.cookie, inputOf(w.workout));
      const changed = await routes.call(
        'PUT',
        trainingPath(stored.id),
        w.self.cookie,
        noteChangeOf(view, 'Toch zwaar.'),
      );

      if (logs) {
        expect((await viewIn(logged, 201)).loggedOn).toBe('2026-12-17');
        expect((await viewIn(changed)).note).toBe('Toch zwaar.');
      } else {
        await expectRefused(logged, 409, 'conflict');
        await expectRefused(changed, 409, 'conflict');
        expect(await bothOf(w.first, w.second)).toEqual(before);
      }
    },
  );

  it('with no trajectory, refuses an edit that changes nothing with conflict, and answers not_found, before the trajectory, for an unknown id and for another client’s training', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const stored = await makeTraining(w.version, { workoutKey: w.workout.key, note: 'Ging goed.' });
    const ab = await signInAs(w.first, 'client', { clock, account: { name: 'Ab Ander' } });
    const abs = await makeTraining(
      await makeSchemaVersion(ab.account, w.member.account, {
        number: 1,
        document: { workouts: [w.workout] },
      }),
    );
    await makeTrajectory(ab.account, w.colleague.account);
    const routes = await appWithRecordingMailer(clock);
    const view = await viewIn(await routes.call('GET', trainingPath(stored.id), w.self.cookie));
    const before = await bothOf(w.first, w.second);

    const unchanged = await routes.call(
      'PUT',
      trainingPath(stored.id),
      w.self.cookie,
      noteChangeOf(view, 'Ging goed.'),
    );
    const unknown = await routes.call(
      'PUT',
      trainingPath(randomUUID()),
      w.self.cookie,
      noteChangeOf(view, 'Toch zwaar.'),
    );
    const othersTraining = await routes.call(
      'PUT',
      trainingPath(abs.id),
      w.self.cookie,
      noteChangeOf(view, 'Toch zwaar.'),
    );

    await expectRefused(unchanged, 409, 'conflict');
    await expectRefused(unknown, 404, 'not_found');
    await expectRefused(othersTraining, 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers a request id stored while the trajectory ran, sent again after it ended, as stored: 200 with the same training, storing nothing; a new one is conflict', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const current = await makeTrajectory(w.self.account, w.colleague.account);
    const routes = await appWithRecordingMailer(clock);
    const input = inputOf(w.workout, { note: 'Eerste keer.' });
    const first = await viewIn(await routes.call('POST', trainingsPath, w.self.cookie, input), 201);
    const ended = await routes.call('POST', endPath(w, current.id), w.colleague.cookie, {
      expectedSlot: 'current',
    });
    expect(ended.status).toBe(204);
    const before = await bothOf(w.first, w.second);
    clock.advance(60_000);

    const again = await viewIn(await routes.call('POST', trainingsPath, w.self.cookie, input), 200);
    const fresh = await routes.call('POST', trainingsPath, w.self.cookie, inputOf(w.workout));

    expect(again).toEqual(first);
    await expectRefused(fresh, 409, 'conflict');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('looks up a stored request id before the trajectory: one of another workout, sent while none runs, is refused by the lookup', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const input = inputOf(w.workout);
    await makeTraining(w.version, { workoutKey: w.workout.key, requestId: input.requestId });
    const scope = authorise.clientSelf(actorOf(w.self));

    const refused = await inOrganisation(w.first, (ctx) =>
      logTraining(ctx, scope, { ...inputOf(w.other), requestId: input.requestId }, clock),
    ).catch((error: unknown) => error);
    const noTrajectory = await inOrganisation(w.first, (ctx) =>
      logTraining(ctx, scope, inputOf(w.other), clock),
    ).catch((error: unknown) => error);

    expect(refused).toEqual(new ConflictError('A training of this request is another one.'));
    expect(noTrajectory).toEqual(new ConflictError('The trajectory is not running.'));
  });
});

describe('the trajectory on the today view', () => {
  it.each(states)(
    "with a trajectory $name: holds exactly the keys of its state's allow-list",
    async ({ make, trajectory }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      await make(w);
      const routes = await appWithRecordingMailer(clock);

      const response = await routes.call('GET', '/api/me/today', w.self.cookie);
      const body = (await response.clone().json()) as { trajectory: Record<string, unknown> };
      await todayIn(response);

      const allowed = clientTrajectorySchema.options.find(
        (option) => option.shape.state.value === trajectory.state,
      );
      expect(Object.keys(body.trajectory).sort()).toEqual(Object.keys(allowed?.shape ?? {}).sort());
      if (trajectory.state === 'running') {
        expect(Object.keys(body.trajectory.week as object).sort()).toEqual(['number', 'of']);
      }
    },
  );

  it('names no author, no mark and no next trajectory: neither who started or ended one, nor a waiting next, nor an earlier ended one, nor a "handled" mark', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    await makeTrajectory(w.self.account, w.colleague.account, {
      startDate: '2026-06-01',
      endDate: '2026-08-23',
      startedAt: new Date('2026-05-20T09:00:00.000Z'),
      endedAt: new Date('2026-08-24T09:00:00.000Z'),
    });
    await makeTrajectory(w.self.account, w.colleague.account, {
      startDate: '2026-12-07',
      endDate: '2027-02-28',
      startedAt: new Date('2026-12-01T09:00:00.000Z'),
    });
    await makeTrajectory(w.self.account, w.colleague.account, {
      slot: 'next',
      startDate: '2027-03-15',
      endDate: '2027-05-30',
      startedAt: new Date('2026-12-10T09:00:00.000Z'),
    });
    const mark = await makeHandledMark(w.self.account, w.colleague.account);
    const routes = await appWithRecordingMailer(clock);

    const response = await routes.call('GET', '/api/me/today', w.self.cookie);
    const text = await response.clone().text();
    const view = await todayIn(response);

    expect(view.trajectory).toEqual({
      state: 'running',
      startDate: '2026-12-07',
      endDate: '2027-02-28',
      week: { number: 2, of: 12 },
    });
    for (const hidden of [
      'Cor Collega',
      w.colleague.account.id,
      mark.id,
      '2027-03-15',
      '2027-05-30',
      '2026-06-01',
      '2026-08-23',
    ]) {
      expect(text).not.toContain(hidden);
    }
  });
});

describe('a save and an end of the trajectory, on two database connections', () => {
  it('runs the organisation transaction at read committed, whose re-check after a wait the save relies on', async () => {
    const [organisation] = await twoOrganisations();

    const level = await inOrganisation(organisation, async (ctx) => {
      const rows = await ctx.tx.execute<{ level: string }>(
        sql`select current_setting('transaction_isolation') as level`,
      );
      return rows.rows[0]?.level;
    });

    expect(level).toBe('read committed');
  });

  it("makes an end wait while a client's save holds the running trajectory: the training saved first is kept, then the trajectory ends", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const current = await makeTrajectory(w.self.account, w.colleague.account);
    const input = inputOf(w.workout);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) => call('POST', trainingsPath, w.self.cookie, input),
      (call) =>
        call('POST', endPath(w, current.id), w.colleague.cookie, { expectedSlot: 'current' }),
    );

    expect(waited).toBe(true);
    await viewIn(first, 201);
    expect(second.status).toBe(204);
    expect(await robinsTrainings(w)).toEqual([
      expect.objectContaining({ requestId: input.requestId }),
    ]);
    expect(await ownerRows('trajectories', w.first)).toEqual([
      expect.objectContaining({ id: current.id, ended_at: moment }),
    ]);
  });

  it('refuses with conflict, storing nothing, a save that waits for an end of the trajectory', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const current = await makeTrajectory(w.self.account, w.colleague.account);

    const { first, second, waited } = await oneThenTheOther(
      clock,
      (call) =>
        call('POST', endPath(w, current.id), w.colleague.cookie, { expectedSlot: 'current' }),
      (call) => call('POST', trainingsPath, w.self.cookie, inputOf(w.workout)),
    );

    expect(waited).toBe(true);
    expect(first.status).toBe(204);
    await expectRefused(second, 409, 'conflict');
    expect(await robinsTrainings(w)).toEqual([]);
    expect(await ownerRows('training_lines', w.first)).toEqual([]);
  });

  it('refuses with conflict, storing nothing, a save after an end was committed', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const current = await makeTrajectory(w.self.account, w.colleague.account);
    const routes = await appWithRecordingMailer(clock);
    const ended = await routes.call('POST', endPath(w, current.id), w.colleague.cookie, {
      expectedSlot: 'current',
    });
    expect(ended.status).toBe(204);
    const before = await bothOf(w.first, w.second);

    const refused = await routes.call('POST', trainingsPath, w.self.cookie, inputOf(w.workout));

    await expectRefused(refused, 409, 'conflict');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });
});
