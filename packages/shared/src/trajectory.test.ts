import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changedAt,
  describeStrictShapes,
  id,
  type StrictShapeCase,
} from './schema-test-support.ts';
import {
  clientTrajectorySchema,
  dateSchema,
  endDateForWeeks,
  FIRST_DATE,
  LAST_DATE,
  MAX_TRAJECTORY_WEEKS,
  trajectoryChangeSchema,
  trajectoryEndSchema,
  trajectoryInputSchema,
  trajectoryViewSchema,
  trajectoryWeeksSchema,
} from './trajectory.ts';

describe('the first and the last date', () => {
  it('are the first day of 2000 and the last of 2099, the bounds dateSchema keeps', () => {
    expect([FIRST_DATE, LAST_DATE]).toEqual(['2000-01-01', '2099-12-31']);
  });
});

describe('trajectoryWeeksSchema', () => {
  it.each([1, 52, MAX_TRAJECTORY_WEEKS])('accepts %i weeks', (weeks) => {
    expect(trajectoryWeeksSchema.parse(weeks)).toBe(weeks);
  });

  it.each<unknown>([0, MAX_TRAJECTORY_WEEKS + 1, 1.5, '4', null])('refuses %j', (weeks) => {
    expect(trajectoryWeeksSchema.safeParse(weeks).success).toBe(false);
  });
});

describe('dateSchema', () => {
  it.each([
    ['the first day of 2000', '2000-01-01'],
    ['the last day of 2099', '2099-12-31'],
    ['a leap day', '2028-02-29'],
    ['an ordinary day', '2027-03-01'],
  ])('accepts %s', (_case, date) => {
    expect(dateSchema.parse(date)).toBe(date);
  });

  it.each<[string, unknown]>([
    ['the last day of 1999', '1999-12-31'],
    ['the first day of 2100', '2100-01-01'],
    ['a leap day in a year without one', '2027-02-29'],
    ['the thirtieth of February', '2028-02-30'],
    ['a thirteenth month', '2027-13-01'],
    ['a day with a time', '2027-03-01T00:00:00.000Z'],
    ['a day without its leading zeros', '2027-3-1'],
    ['a day written day first', '01-03-2027'],
    ['a day without hyphens', '20270301'],
    ['a day with a space before it', ' 2027-03-01'],
    ['an empty text', ''],
    ['a day as a number', 20270301],
  ])('refuses %s', (_case, date) => {
    expect(dateSchema.safeParse(date).success).toBe(false);
  });
});

// Run in zones whose clocks change, since in UTC a count in local time would give the same days.
describe.each(['UTC', 'Europe/Amsterdam', 'America/New_York', 'Pacific/Auckland'])(
  'endDateForWeeks, with the process in %s',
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

    it.each([
      ['4 weeks from 1 March', '2027-03-01', 4, '2027-03-28'],
      ['1 week across the European spring clock change', '2027-03-25', 1, '2027-03-31'],
      ['1 week across the European autumn clock change', '2027-10-28', 1, '2027-11-03'],
      ['1 week across the American spring clock change', '2027-03-12', 1, '2027-03-18'],
      ['1 week across the American autumn clock change', '2027-11-05', 1, '2027-11-11'],
      ['1 week across the New Zealand autumn clock change', '2027-04-02', 1, '2027-04-08'],
      ['1 week, the start day and six more', '2027-03-01', 1, '2027-03-07'],
      ['1 week across a leap day', '2028-02-26', 1, '2028-03-03'],
      [
        '1 week across the end of February in a year without a leap day',
        '2027-02-26',
        1,
        '2027-03-04',
      ],
      ['104 weeks, across a leap year', '2027-01-01', 104, '2028-12-28'],
      ['1 week to the end of 2099', '2099-12-25', 1, '2099-12-31'],
    ])('%s', (_case, startDate, weeks, endDate) => {
      expect(endDateForWeeks(startDate, weeks)).toBe(endDate);
    });
  },
);

describe('endDateForWeeks', () => {
  it('counts past 2099, which the date schema then refuses', () => {
    const endDate = endDateForWeeks('2099-12-26', 1);

    expect(endDate).toBe('2100-01-01');
    expect(dateSchema.safeParse(endDate).success).toBe(false);
  });
});

describe('trajectoryInputSchema', () => {
  it.each<[string, unknown]>([
    ['a start and an end date', { startDate: '2027-03-01', endDate: '2027-05-23' }],
    ['a start and an end on the same day', { startDate: '2027-03-01', endDate: '2027-03-01' }],
    ['a start date and 1 week', { startDate: '2027-03-01', weeks: 1 }],
    ['a start date and 104 weeks', { startDate: '2027-03-01', weeks: 104 }],
  ])('accepts %s', (_case, body) => {
    expect(trajectoryInputSchema.parse(body)).toEqual(body);
  });

  it.each<[string, unknown]>([
    ['0 weeks', { startDate: '2027-03-01', weeks: 0 }],
    ['105 weeks', { startDate: '2027-03-01', weeks: 105 }],
    ['a fraction of a week', { startDate: '2027-03-01', weeks: 1.5 }],
    ['weeks as a text', { startDate: '2027-03-01', weeks: '4' }],
    ['both an end date and weeks', { startDate: '2027-03-01', endDate: '2027-03-28', weeks: 4 }],
    ['a start date alone', { startDate: '2027-03-01' }],
    ['an end date alone', { endDate: '2027-03-28' }],
    ['a start date in 1999', { startDate: '1999-12-31', weeks: 4 }],
    ['an end date in 2100', { startDate: '2099-12-01', endDate: '2100-01-01' }],
    ['a start date with a time', { startDate: '2027-03-01T00:00:00.000Z', weeks: 4 }],
    ['a slot, which the server decides', { startDate: '2027-03-01', weeks: 4, slot: 'next' }],
  ])('refuses %s', (_case, body) => {
    expect(trajectoryInputSchema.safeParse(body).success).toBe(false);
  });
});

describe('trajectoryChangeSchema', () => {
  it.each(['current', 'next'])('accepts a change of the %s trajectory', (expectedSlot) => {
    const body = { expectedSlot, startDate: '2027-03-01', endDate: '2027-05-23' };

    expect(trajectoryChangeSchema.parse(body)).toEqual(body);
  });

  it.each<[string, unknown]>([
    [
      'an unknown slot',
      { expectedSlot: 'previous', startDate: '2027-03-01', endDate: '2027-05-23' },
    ],
    [
      'weeks in place of an end date',
      { expectedSlot: 'current', startDate: '2027-03-01', weeks: 4 },
    ],
    [
      'an end date in 2100',
      { expectedSlot: 'next', startDate: '2099-03-01', endDate: '2100-01-01' },
    ],
  ])('refuses %s', (_case, body) => {
    expect(trajectoryChangeSchema.safeParse(body).success).toBe(false);
  });
});

describe('trajectoryEndSchema', () => {
  it.each(['current', 'next'])('accepts an end of the %s trajectory', (expectedSlot) => {
    expect(trajectoryEndSchema.parse({ expectedSlot })).toEqual({ expectedSlot });
  });

  it.each<[string, unknown]>([
    ['no slot', {}],
    ['an unknown slot', { expectedSlot: 'ended' }],
  ])('refuses %s', (_case, body) => {
    expect(trajectoryEndSchema.safeParse(body).success).toBe(false);
  });
});

const by = { id: id(2), name: 'Sanne de Vries' };

const trajectoryView = {
  id: id(1),
  slot: 'current',
  state: 'ended',
  startDate: '2027-03-01',
  endDate: '2027-05-23',
  week: { number: 3, of: 12 },
  startedBy: by,
  startedAt: '2027-02-20T09:30:00.000Z',
  ended: { by: { id: id(3), name: 'Joris Bakker' }, at: '2027-05-20T15:00:00.000Z' },
};

const runningForClient = {
  state: 'running',
  startDate: '2027-03-01',
  endDate: '2027-05-23',
  week: { number: 3, of: 12 },
};

describe('the views of a trajectory', () => {
  describeStrictShapes([
    [
      'trajectoryInputSchema with an end date',
      trajectoryInputSchema,
      { startDate: '2027-03-01', endDate: '2027-05-23' },
      [],
    ],
    [
      'trajectoryInputSchema with weeks',
      trajectoryInputSchema,
      { startDate: '2027-03-01', weeks: 12 },
      [],
    ],
    [
      'trajectoryChangeSchema',
      trajectoryChangeSchema,
      { expectedSlot: 'current', startDate: '2027-03-01', endDate: '2027-05-23' },
      [],
    ],
    ['trajectoryEndSchema', trajectoryEndSchema, { expectedSlot: 'next' }, []],
    [
      'trajectoryViewSchema',
      trajectoryViewSchema,
      trajectoryView,
      [['id'], ['startedBy', 'id'], ['ended', 'by', 'id']],
    ],
    ['clientTrajectorySchema, none', clientTrajectorySchema, { state: 'none' }, []],
    [
      'clientTrajectorySchema, planned',
      clientTrajectorySchema,
      { state: 'planned', startDate: '2027-03-01', endDate: '2027-05-23' },
      [],
    ],
    ['clientTrajectorySchema, running', clientTrajectorySchema, runningForClient, []],
    [
      'clientTrajectorySchema, ended',
      clientTrajectorySchema,
      { state: 'ended', startDate: '2027-03-01', endDate: '2027-05-23', endedOn: '2027-05-20' },
      [],
    ],
  ] satisfies StrictShapeCase[]);

  it.each(['next', 'planned', 'running', 'ended'])(
    'a trajectory view may be %s, not yet ended and with no week',
    (state) => {
      const body = { ...trajectoryView, slot: 'next', state, week: null, ended: null };

      expect(trajectoryViewSchema.parse(body)).toEqual(body);
    },
  );

  it.each<[string, string, unknown]>([
    ['an unknown slot', 'slot', 'previous'],
    ['an unknown state', 'state', 'paused'],
    ['a start date in 1999', 'startDate', '1999-12-31'],
    ['a start time without milliseconds', 'startedAt', '2027-02-20T09:30:00Z'],
    ['a start time with an offset', 'startedAt', '2027-02-20T10:30:00.000+01:00'],
    ['a week of 0', 'week', { number: 0, of: 12 }],
    ['a week with a fraction', 'week', { number: 1.5, of: 12 }],
  ])('a trajectory view refuses %s', (_case, key, value) => {
    expect(trajectoryViewSchema.safeParse({ ...trajectoryView, [key]: value }).success).toBe(false);
  });

  it.each<[string, unknown]>([
    ['an unknown state', { state: 'next', startDate: '2027-03-01', endDate: '2027-05-23' }],
    ['no trajectory with dates', { state: 'none', startDate: '2027-03-01' }],
    ['a running trajectory without its week', { ...runningForClient, week: null }],
    ['a running trajectory with its author', { ...runningForClient, startedBy: by }],
    ['a running trajectory with its slot', { ...runningForClient, slot: 'current' }],
    [
      'a running trajectory with a next one',
      { ...runningForClient, next: { startDate: '2027-06-01' } },
    ],
    ['a running trajectory with signals', { ...runningForClient, signals: [] }],
    ['a running trajectory with a handled mark', { ...runningForClient, handled: null }],
    [
      'an ended trajectory with who ended it',
      { state: 'ended', startDate: '2027-03-01', endDate: '2027-05-23', endedOn: '2027-05-20', by },
    ],
    [
      'an ended trajectory with its end as a time',
      {
        state: 'ended',
        startDate: '2027-03-01',
        endDate: '2027-05-23',
        endedOn: '2027-05-20T15:00:00.000Z',
      },
    ],
  ])("the client's trajectory refuses %s", (_case, body) => {
    expect(clientTrajectorySchema.safeParse(body).success).toBe(false);
  });

  it('a trajectory view ended by an id not in the database form is refused', () => {
    const body = changedAt(trajectoryView, ['ended', 'by'], (target) => {
      target.id = 'abc';
    });

    expect(trajectoryViewSchema.safeParse(body).success).toBe(false);
  });
});
