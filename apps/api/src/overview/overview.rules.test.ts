import {
  type AccountState,
  type FeedItem,
  feedItemSchema,
  signalSchema,
} from '@herstelcoach/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '../training/today.rules.ts';
import type { TrainingEvent } from '../training/trainings.data.ts';
import type { TrajectoryRow } from '../training/trajectories.data.ts';
import type { TrajectoryFacts } from '../training/trajectories.rules.ts';
import {
  feedItems,
  feedSlice,
  handledTime,
  type MarkFacts,
  newestMark,
  type SignalFacts,
  signals,
} from './overview.rules.ts';

const at = (iso: string) => new Date(iso);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const bo = id(101);
const eva = id(102);

function mark(
  n: number,
  markedAt: string,
  upTo: string,
  undone: { by: string; at: string } | null = null,
  markedBy = bo,
): MarkFacts {
  return {
    id: id(n),
    upTo: at(upTo),
    markedBy,
    markedAt: at(markedAt),
    undoneBy: undone?.by ?? null,
    undoneAt: undone === null ? null : at(undone.at),
  };
}

describe('handledTime', () => {
  // A training's item time is its latest edit, else its logging; the readers count it open when it
  // is later than the time answered here.
  it.each<[string, MarkFacts[], string | null]>([
    ['no time for a client with no mark', [], null],
    [
      "the mark's item time, not when it was sent, so a training logged at 10:02 — before the mark was sent at 10:05 but after the newest item the screen showed — stays open",
      [mark(1, '2026-12-17T10:05:00.000Z', '2026-12-17T10:00:00.000Z')],
      '2026-12-17T10:00:00.000Z',
    ],
    [
      'the newest item time among the marks',
      [
        mark(1, '2026-12-10T09:00:00.000Z', '2026-12-10T08:00:00.000Z'),
        mark(2, '2026-12-17T10:05:00.000Z', '2026-12-17T10:00:00.000Z'),
      ],
      '2026-12-17T10:00:00.000Z',
    ],
    [
      'the newer item time of two marks sent at once, though the other was stored later',
      [
        mark(2, '2026-12-17T10:00:00.001Z', '2026-12-17T09:00:00.000Z'),
        mark(1, '2026-12-17T10:00:00.000Z', '2026-12-17T09:30:00.000Z'),
      ],
      '2026-12-17T09:30:00.000Z',
    ],
    [
      'the earlier mark, still in force, once the newest is undone',
      [
        mark(1, '2026-12-10T09:00:00.000Z', '2026-12-10T08:00:00.000Z'),
        mark(2, '2026-12-17T10:05:00.000Z', '2026-12-17T10:00:00.000Z', {
          by: eva,
          at: '2026-12-17T10:06:00.000Z',
        }),
      ],
      '2026-12-10T08:00:00.000Z',
    ],
    [
      'no time when every mark is undone',
      [
        mark(1, '2026-12-17T10:05:00.000Z', '2026-12-17T10:00:00.000Z', {
          by: eva,
          at: '2026-12-17T10:06:00.000Z',
        }),
      ],
      null,
    ],
  ])('answers %s', (_case, marks, expected) => {
    expect(handledTime(marks)).toEqual(expected === null ? null : at(expected));
  });
});

describe('newestMark', () => {
  const older = mark(1, '2026-12-10T09:00:00.000Z', '2026-12-10T08:00:00.000Z');
  const newer = mark(2, '2026-12-17T10:05:00.000Z', '2026-12-17T10:00:00.000Z');
  const newerUndone = mark(2, '2026-12-17T10:05:00.000Z', '2026-12-17T10:00:00.000Z', {
    by: eva,
    at: '2026-12-17T10:06:00.000Z',
  });
  const sameTimeLowerId = mark(1, '2026-12-17T10:05:00.000Z', '2026-12-17T10:01:00.000Z');

  it('answers no mark for a client with none', () => {
    expect(newestMark([])).toBeNull();
  });

  it.each<[string, MarkFacts[], MarkFacts, boolean]>([
    ['the newest by when it was made, which can be undone', [newer, older], newer, true],
    ['the same whatever the order it is given in', [older, newer], newer, true],
    [
      'the newest though it is undone, which cannot be undone again, not the earlier one',
      [older, newerUndone],
      newerUndone,
      false,
    ],
    ['the higher id of two made at the same time', [newer, sameTimeLowerId], newer, true],
    ['the higher id, whatever the order', [sameTimeLowerId, newer], newer, true],
  ])('answers %s', (_case, marks, expected, canUndo) => {
    expect(newestMark(marks)).toEqual({ mark: expected, canUndo });
  });
});

const today = '2026-12-17';

function current(startDate: string, endDate = '2027-02-01'): TrajectoryFacts {
  return { slot: 'current', startDate, endDate, endedAt: null };
}

function facts(over: Partial<SignalFacts> = {}): SignalFacts {
  return {
    clientState: 'active',
    trajectory: current('2026-11-02'),
    tally: { morePain: false, lastLoggedOn: '2026-12-15' },
    days: 7,
    today,
    ...over,
  };
}

describe('signals', () => {
  it.each<[string, Partial<SignalFacts>, number | null]>([
    [
      'from the last training, not the start date, at exactly the number of days',
      { tally: { morePain: false, lastLoggedOn: '2026-12-10' } },
      7,
    ],
    [
      'from the last training, not the start date, one day short',
      { tally: { morePain: false, lastLoggedOn: '2026-12-11' } },
      null,
    ],
    [
      'from the start date with nothing logged, at exactly the number of days',
      { trajectory: current('2026-12-10'), tally: { morePain: false, lastLoggedOn: null } },
      7,
    ],
    [
      'from the start date with nothing logged, one day short',
      { trajectory: current('2026-12-11'), tally: { morePain: false, lastLoggedOn: null } },
      null,
    ],
    [
      'from the start date of a new trajectory, not from a training of an earlier one',
      { trajectory: current('2026-12-11'), tally: { morePain: false, lastLoggedOn: '2026-10-01' } },
      null,
    ],
    [
      'from a start date already past the number of days, on at once',
      { trajectory: current('2026-10-01'), tally: { morePain: false, lastLoggedOn: null } },
      77,
    ],
    [
      "with the client's own number of days",
      { days: 3, tally: { morePain: false, lastLoggedOn: '2026-12-14' } },
      3,
    ],
    [
      'for no trajectory',
      { trajectory: null, tally: { morePain: false, lastLoggedOn: '2026-10-01' } },
      null,
    ],
    [
      'for a planned trajectory',
      { trajectory: current('2026-12-18'), tally: { morePain: false, lastLoggedOn: '2026-10-01' } },
      null,
    ],
    [
      'for an ended trajectory',
      {
        trajectory: { ...current('2026-09-07'), endedAt: at('2026-12-01T09:00:00.000Z') },
        tally: { morePain: false, lastLoggedOn: '2026-10-01' },
      },
      null,
    ],
    [
      'for a next trajectory, whatever its dates',
      {
        trajectory: { ...current('2026-09-07'), slot: 'next' },
        tally: { morePain: false, lastLoggedOn: '2026-10-01' },
      },
      null,
    ],
  ])('counts nothing logged %s', (_case, over, days) => {
    expect(signals(facts(over)).filter((signal) => signal.kind === 'nothingLogged')).toEqual(
      days === null ? [] : [{ kind: 'nothingLogged', days }],
    );
  });

  // The readers work out whether an open training has a line with pain `more`; a line with no
  // pain reported, or none with `more`, answers false.
  it.each<[string, Partial<SignalFacts>, boolean]>([
    [
      'an open training with more pain on a line',
      { tally: { morePain: true, lastLoggedOn: today } },
      true,
    ],
    [
      'open trainings with no line of more pain, or no pain reported',
      { tally: { morePain: false, lastLoggedOn: today } },
      false,
    ],
    [
      'an open training with more pain, with no trajectory',
      { trajectory: null, tally: { morePain: true, lastLoggedOn: today } },
      true,
    ],
  ])('sets more pain for %s', (_case, over, on) => {
    expect(signals(facts(over)).some((signal) => signal.kind === 'morePain')).toBe(on);
  });

  it.each<[string, TrajectoryFacts | null, boolean]>([
    ['the day after the end date', current('2026-11-02', '2026-12-16'), true],
    ['not on the end date', current('2026-11-02', today), false],
    ['not before the end date', current('2026-11-02', '2026-12-18'), false],
    [
      'not for an ended trajectory',
      { ...current('2026-09-07', '2026-12-06'), endedAt: at('2026-12-16T09:00:00.000Z') },
      false,
    ],
    ['not for no trajectory', null, false],
    ['not for a next trajectory', { ...current('2026-09-07', '2026-12-06'), slot: 'next' }, false],
  ])('sets end date passed %s', (_case, trajectory, on) => {
    expect(signals(facts({ trajectory })).filter((s) => s.kind === 'endDatePassed')).toEqual(
      on && trajectory !== null ? [{ kind: 'endDatePassed', endDate: trajectory.endDate }] : [],
    );
  });

  const everyOn = facts({
    trajectory: current('2026-09-07', '2026-12-06'),
    tally: { morePain: true, lastLoggedOn: '2026-12-01' },
  });

  it('answers every signal that is on, in one order, each in the shared shape', () => {
    const found = signals(everyOn);

    expect(found).toEqual([
      { kind: 'nothingLogged', days: 16 },
      { kind: 'morePain' },
      { kind: 'endDatePassed', endDate: '2026-12-06' },
    ]);
    for (const signal of found) {
      expect(signalSchema.parse(signal)).toEqual(signal);
    }
  });

  it.each<AccountState>(['invited', 'withdrawn', 'deactivated'])(
    'answers no signal for a client who is %s',
    (clientState) => {
      expect(signals({ ...everyOn, clientState })).toEqual([]);
    },
  );
});

// Run in zones whose clocks change, since in UTC a count in local time would give the same days.
describe.each(['UTC', 'Europe/Amsterdam', 'America/New_York', 'Pacific/Auckland'])(
  'signals on the days of Europe/Amsterdam, with the process in %s',
  (zone) => {
    beforeEach(() => {
      vi.stubEnv('TZ', zone);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('runs in that zone', () => {
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    });

    const amsterdamDay = (instant: string) => localDay(at(instant), 'Europe/Amsterdam').date;

    // Each pair is one millisecond apart, on the same UTC day, across Amsterdam's midnight.
    it.each<[string, string, string, number, number | null]>([
      ['a winter night, one day short', '2026-12-11', '2026-12-17T22:59:59.999Z', 7, null],
      ['a winter night, at exactly the days', '2026-12-11', '2026-12-17T23:00:00.000Z', 7, 7],
      ['a summer night, one day short', '2026-07-03', '2026-07-09T21:59:59.999Z', 7, null],
      ['a summer night, at exactly the days', '2026-07-03', '2026-07-09T22:00:00.000Z', 7, 7],
      [
        'the night the clocks go forward, one day short',
        '2026-03-22',
        '2026-03-28T22:59:59.999Z',
        7,
        null,
      ],
      [
        'the night the clocks go forward, at exactly the days',
        '2026-03-22',
        '2026-03-28T23:00:00.000Z',
        7,
        7,
      ],
      [
        'over the day the clocks go forward, one day short',
        '2026-03-28',
        '2026-03-29T21:59:59.999Z',
        2,
        null,
      ],
      [
        'over the day the clocks go forward, at exactly the days',
        '2026-03-28',
        '2026-03-29T22:00:00.000Z',
        2,
        2,
      ],
      [
        'the night the clocks go back, one day short',
        '2026-10-18',
        '2026-10-24T21:59:59.999Z',
        7,
        null,
      ],
      [
        'the night the clocks go back, at exactly the days',
        '2026-10-18',
        '2026-10-24T22:00:00.000Z',
        7,
        7,
      ],
      [
        'over the day the clocks go back, one day short',
        '2026-10-24',
        '2026-10-25T22:59:59.999Z',
        2,
        null,
      ],
      [
        'over the day the clocks go back, at exactly the days',
        '2026-10-24',
        '2026-10-25T23:00:00.000Z',
        2,
        2,
      ],
    ])(
      'counts nothing logged from the last training on %s',
      (_case, lastLoggedOn, instant, days, expected) => {
        const found = signals(
          facts({
            trajectory: current('2026-01-05', '2027-06-01'),
            tally: { morePain: false, lastLoggedOn },
            days,
            today: amsterdamDay(instant),
          }),
        );

        expect(found).toEqual(expected === null ? [] : [{ kind: 'nothingLogged', days: expected }]);
      },
    );

    it.each<[string, string, string, number, number | null]>([
      ['a winter night, one day short', '2026-12-11', '2026-12-17T22:59:59.999Z', 7, null],
      ['a winter night, at exactly the days', '2026-12-11', '2026-12-17T23:00:00.000Z', 7, 7],
      [
        'over the day the clocks go forward, at exactly the days',
        '2026-03-28',
        '2026-03-29T22:00:00.000Z',
        2,
        2,
      ],
      [
        'over the day the clocks go back, at exactly the days',
        '2026-10-24',
        '2026-10-25T23:00:00.000Z',
        2,
        2,
      ],
    ])(
      'counts nothing logged from the start date on %s',
      (_case, startDate, instant, days, expected) => {
        const found = signals(
          facts({
            trajectory: current(startDate, '2027-06-01'),
            tally: { morePain: false, lastLoggedOn: null },
            days,
            today: amsterdamDay(instant),
          }),
        );

        expect(found).toEqual(expected === null ? [] : [{ kind: 'nothingLogged', days: expected }]);
      },
    );

    it.each<[string, string, string, boolean]>([
      [
        'not in the last millisecond of the end date',
        '2026-12-17',
        '2026-12-17T22:59:59.999Z',
        false,
      ],
      [
        'from the first millisecond of the day after',
        '2026-12-17',
        '2026-12-17T23:00:00.000Z',
        true,
      ],
      [
        'not on the end date the clocks go forward',
        '2026-03-29',
        '2026-03-29T21:59:59.999Z',
        false,
      ],
      ['the day after the clocks go forward', '2026-03-29', '2026-03-29T22:00:00.000Z', true],
      ['not on the end date the clocks go back', '2026-10-25', '2026-10-25T22:59:59.999Z', false],
      ['the day after the clocks go back', '2026-10-25', '2026-10-25T23:00:00.000Z', true],
    ])('sets end date passed %s', (_case, endDate, instant, on) => {
      const found = signals(
        facts({
          trajectory: current('2026-01-05', endDate),
          tally: { morePain: false, lastLoggedOn: amsterdamDay(instant) },
          today: amsterdamDay(instant),
        }),
      );

      expect(found).toEqual(on ? [{ kind: 'endDatePassed', endDate }] : []);
    });
  },
);

const names = new Map([
  [bo, 'Bo Visser'],
  [eva, 'Eva de Wit'],
]);

function personOf(account: string) {
  const name = names.get(account);
  if (name === undefined) {
    throw new Error('An author with no name in the test.');
  }
  return { id: account, name };
}

const boPerson = { id: bo, name: 'Bo Visser' };
const evaPerson = { id: eva, name: 'Eva de Wit' };

function training(
  n: number,
  workoutName: string,
  loggedAt: string,
  editedAt: string | null,
  morePain: boolean,
): TrainingEvent {
  return {
    id: id(n),
    workoutName,
    loggedAt: at(loggedAt),
    editedAt: editedAt === null ? null : at(editedAt),
    morePain,
  };
}

type History = Parameters<typeof feedItems>[2];

const noHistory: History = { trajectories: [], changes: [] };

describe('feedItems', () => {
  const trainings = [
    training(1, 'Knee A', '2026-12-01T08:00:00.000Z', '2026-12-03T09:00:00.000Z', true),
    training(2, 'Knee B', '2026-12-02T08:00:00.000Z', null, false),
  ];
  const marks = [
    mark(11, '2026-12-02T10:00:00.000Z', '2026-12-02T08:00:00.000Z', {
      by: eva,
      at: '2026-12-02T11:00:00.000Z',
    }),
    mark(12, '2026-12-04T10:00:00.000Z', '2026-12-03T09:00:00.000Z', null, eva),
  ];
  const history: History = {
    trajectories: [
      {
        id: id(21),
        slot: 'current',
        startDate: '2026-11-02',
        endDate: '2026-12-27',
        startedBy: bo,
        startedAt: at('2026-11-01T09:00:00.000Z'),
        endedBy: eva,
        endedAt: at('2026-12-05T09:00:00.000Z'),
      },
      {
        id: id(22),
        slot: 'current',
        startDate: '2027-01-04',
        endDate: '2027-03-28',
        startedBy: eva,
        startedAt: at('2026-12-01T12:00:00.000Z'),
        endedBy: null,
        endedAt: null,
      },
    ],
    changes: [
      {
        id: id(32),
        trajectoryId: id(21),
        from: { startDate: '2026-11-02', endDate: '2026-12-20' },
        to: { startDate: '2026-11-02', endDate: '2026-12-27' },
        changedBy: eva,
        changedAt: at('2026-11-20T09:00:00.000Z'),
      },
      {
        id: id(31),
        trajectoryId: id(21),
        from: { startDate: '2026-11-02', endDate: '2026-12-13' },
        to: { startDate: '2026-11-02', endDate: '2026-12-20' },
        changedBy: bo,
        changedAt: at('2026-11-10T09:00:00.000Z'),
      },
    ],
  };

  const expected: FeedItem[] = [
    { kind: 'trajectoryEnded', by: evaPerson, at: '2026-12-05T09:00:00.000Z' },
    { kind: 'handled', by: evaPerson, at: '2026-12-04T10:00:00.000Z' },
    {
      kind: 'trainingEdited',
      trainingId: id(1),
      workoutName: 'Knee A',
      at: '2026-12-03T09:00:00.000Z',
    },
    { kind: 'undone', by: evaPerson, at: '2026-12-02T11:00:00.000Z' },
    { kind: 'handled', by: boPerson, at: '2026-12-02T10:00:00.000Z' },
    {
      kind: 'trainingLogged',
      trainingId: id(2),
      workoutName: 'Knee B',
      at: '2026-12-02T08:00:00.000Z',
      morePain: false,
    },
    {
      kind: 'trajectoryStarted',
      by: evaPerson,
      at: '2026-12-01T12:00:00.000Z',
      slot: 'next',
      startDate: '2027-01-04',
      endDate: '2027-03-28',
    },
    {
      kind: 'trainingLogged',
      trainingId: id(1),
      workoutName: 'Knee A',
      at: '2026-12-01T08:00:00.000Z',
      morePain: true,
    },
    {
      kind: 'trajectoryChanged',
      by: evaPerson,
      at: '2026-11-20T09:00:00.000Z',
      from: { startDate: '2026-11-02', endDate: '2026-12-20' },
      to: { startDate: '2026-11-02', endDate: '2026-12-27' },
    },
    {
      kind: 'trajectoryChanged',
      by: boPerson,
      at: '2026-11-10T09:00:00.000Z',
      from: { startDate: '2026-11-02', endDate: '2026-12-13' },
      to: { startDate: '2026-11-02', endDate: '2026-12-20' },
    },
    {
      kind: 'trajectoryStarted',
      by: boPerson,
      at: '2026-11-01T09:00:00.000Z',
      slot: 'current',
      startDate: '2026-11-02',
      endDate: '2026-12-13',
    },
  ];

  it("answers each training logged and its latest edit, each mark and undo, each trajectory started — with the dates before its first change — changed and ended, newest first, with the authors' names", () => {
    const items = feedItems(trainings, marks, history, personOf);

    expect(items).toEqual(expected);
    for (const item of items) {
      expect(feedItemSchema.parse(item)).toEqual(item);
    }
  });

  it('answers the same whatever order its rows come in', () => {
    const reversed: History = {
      trajectories: history.trajectories.toReversed(),
      changes: history.changes.toReversed(),
    };

    expect(feedItems(trainings.toReversed(), marks.toReversed(), reversed, personOf)).toEqual(
      expected,
    );
  });

  it('orders items of the same time by id, the higher first, whatever their kind', () => {
    const time = '2026-12-02T08:00:00.000Z';

    const items = feedItems(
      [training(1, 'Knee A', time, null, false), training(3, 'Knee C', time, null, false)],
      [mark(2, time, time)],
      noHistory,
      personOf,
    );

    expect(items).toEqual([
      {
        kind: 'trainingLogged',
        trainingId: id(3),
        workoutName: 'Knee C',
        at: time,
        morePain: false,
      },
      { kind: 'handled', by: boPerson, at: time },
      {
        kind: 'trainingLogged',
        trainingId: id(1),
        workoutName: 'Knee A',
        at: time,
        morePain: false,
      },
    ]);
  });

  function trajectory(n: number, startedAt: string, endedAt: string | null): TrajectoryRow {
    return {
      id: id(n),
      slot: 'current',
      startDate: '2026-11-02',
      endDate: '2026-12-27',
      startedBy: bo,
      startedAt: at(startedAt),
      endedBy: endedAt === null ? null : bo,
      endedAt: endedAt === null ? null : at(endedAt),
    };
  }

  it.each<[string, string | null, 'current' | 'next']>([
    ['while the previous one was open, as the next — though it is the current now', null, 'next'],
    ['after the previous one was ended, as the current', '2026-11-30T09:00:00.000Z', 'current'],
    [
      'the moment the previous one was ended, as the current',
      '2026-12-01T09:00:00.000Z',
      'current',
    ],
  ])('tells a trajectory started %s, and the first as the current', (_case, endedAt, slot) => {
    const started = feedItems(
      [],
      [],
      {
        trajectories: [
          trajectory(1, '2026-11-01T09:00:00.000Z', endedAt),
          trajectory(2, '2026-12-01T09:00:00.000Z', null),
        ],
        changes: [],
      },
      personOf,
    ).filter((item) => item.kind === 'trajectoryStarted');

    expect(started.map((item) => [item.at, item.slot])).toEqual([
      ['2026-12-01T09:00:00.000Z', slot],
      ['2026-11-01T09:00:00.000Z', 'current'],
    ]);
  });

  it('starts a trajectory with the dates before the change of the lower id, of two made at once', () => {
    const changedAt = at('2026-11-10T09:00:00.000Z');
    const change = (n: number, endDate: string) => ({
      id: id(n),
      trajectoryId: id(1),
      from: { startDate: '2026-11-02', endDate },
      to: { startDate: '2026-11-02', endDate: '2026-12-27' },
      changedBy: bo,
      changedAt,
    });

    const items = feedItems(
      [],
      [],
      {
        trajectories: [trajectory(1, '2026-11-01T09:00:00.000Z', null)],
        changes: [change(32, '2026-12-20'), change(31, '2026-12-13')],
      },
      personOf,
    );

    expect(items.find((item) => item.kind === 'trajectoryStarted')).toMatchObject({
      endDate: '2026-12-13',
    });
  });

  it('answers no item for a client with no record', () => {
    expect(feedItems([], [], noHistory, personOf)).toEqual([]);
  });
});

describe('feedSlice', () => {
  const items = ['e', 'd', 'c', 'b', 'a'];

  it.each<[string, string[], number, { items: string[]; hasMore: boolean }]>([
    [
      'the newest items and more when there are more',
      items,
      3,
      { items: ['e', 'd', 'c'], hasMore: true },
    ],
    ['every item and no more when there are exactly as many', items, 5, { items, hasMore: false }],
    ['every item and no more when there are fewer', items, 30, { items, hasMore: false }],
    ['no item and no more for an empty feed', [], 30, { items: [], hasMore: false }],
  ])('answers %s', (_case, all, limit, expected) => {
    expect(feedSlice(all, limit)).toEqual(expected);
  });
});
