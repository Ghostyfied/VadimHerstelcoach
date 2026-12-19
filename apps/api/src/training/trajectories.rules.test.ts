import { endDateForWeeks, type TrajectorySlot } from '@herstelcoach/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, InvalidInputError } from '../errors.ts';
import {
  checkChange,
  checkStart,
  type OpenTrajectories,
  type TrajectoryFacts,
  trajectoryState,
  weekOf,
} from './trajectories.rules.ts';

const today = '2026-12-17';
const endedAt = new Date('2026-12-10T09:00:00.000Z');

function trajectory(
  slot: TrajectorySlot,
  startDate: string,
  endDate: string,
  ended: Date | null = null,
): TrajectoryFacts {
  return { slot, startDate, endDate, endedAt: ended };
}

describe('trajectoryState', () => {
  it.each<[string, TrajectoryFacts, string]>([
    [
      'a current one before its start date',
      trajectory('current', '2026-12-18', '2027-02-01'),
      'planned',
    ],
    ['a current one on its start date', trajectory('current', today, '2027-02-01'), 'running'],
    [
      'a current one after its start date',
      trajectory('current', '2026-11-02', '2027-02-01'),
      'running',
    ],
    [
      'a current one started long before the app',
      trajectory('current', '2020-03-02', '2027-02-01'),
      'running',
    ],
    [
      'a current one past its end date',
      trajectory('current', '2026-09-07', '2026-12-06'),
      'running',
    ],
    [
      'a next one whose start date is ahead',
      trajectory('next', '2027-03-01', '2027-05-01'),
      'next',
    ],
    [
      'a next one whose start date has passed',
      trajectory('next', '2026-12-01', '2027-02-01'),
      'next',
    ],
    ['an ended current one', trajectory('current', '2026-09-07', '2026-12-06', endedAt), 'ended'],
    ['an ended planned one', trajectory('current', '2027-01-04', '2027-02-01', endedAt), 'ended'],
    ['an ended next one', trajectory('next', '2027-03-01', '2027-05-01', endedAt), 'ended'],
  ])('answers for %s', (_case, facts, state) => {
    expect(trajectoryState(facts, today)).toBe(state);
  });
});

// Run in zones whose clocks change, since in UTC a count in local time would give the same days.
describe.each(['UTC', 'Europe/Amsterdam', 'America/New_York', 'Pacific/Auckland'])(
  'weekOf, with the process in %s',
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

    it.each<[string, string, string, { number: number; of: number }]>([
      ['the European spring clock change', '2026-03-23', '2026-03-30', { number: 2, of: 4 }],
      ['the European autumn clock change', '2026-10-20', '2026-10-27', { number: 2, of: 4 }],
      ['the American spring clock change', '2026-03-02', '2026-03-09', { number: 2, of: 4 }],
      ['the American autumn clock change', '2026-10-27', '2026-11-03', { number: 2, of: 4 }],
      ['the New Zealand spring clock change', '2026-09-21', '2026-09-28', { number: 2, of: 4 }],
      ['the New Zealand autumn clock change', '2026-03-30', '2026-04-06', { number: 2, of: 4 }],
    ])('counts a week and a whole trajectory across %s', (_case, startDate, day, week) => {
      expect(weekOf(startDate, endDateForWeeks(startDate, 4), day)).toEqual(week);
    });
  },
);

describe('weekOf', () => {
  const start = '2026-12-07';
  const fourWeeks = endDateForWeeks(start, 4);

  it.each<[string, string, string, string, { number: number; of: number }]>([
    ['the first day of the first week', start, fourWeeks, start, { number: 1, of: 4 }],
    ['the last day of the first week', start, fourWeeks, '2026-12-13', { number: 1, of: 4 }],
    ['the first day of the second week', start, fourWeeks, '2026-12-14', { number: 2, of: 4 }],
    [
      'the last day of a trajectory set in 4 weeks',
      start,
      fourWeeks,
      fourWeeks,
      { number: 4, of: 4 },
    ],
    [
      'an end date 28 days after the start date',
      start,
      '2027-01-04',
      '2027-01-04',
      { number: 5, of: 5 },
    ],
    [
      'the last day of a part week at the end',
      start,
      '2026-12-16',
      '2026-12-16',
      { number: 2, of: 2 },
    ],
    [
      'a running trajectory past its end date',
      start,
      fourWeeks,
      '2027-03-01',
      { number: 4, of: 4 },
    ],
    ['a trajectory of one day', start, start, start, { number: 1, of: 1 }],
    [
      'a week across the night the clocks go back',
      '2026-10-20',
      '2026-11-30',
      '2026-10-27',
      { number: 2, of: 6 },
    ],
    ['days across a leap day', '2028-02-23', '2028-03-01', '2028-03-01', { number: 2, of: 2 }],
    ['days across a new year', '2026-12-28', '2027-01-10', '2027-01-04', { number: 2, of: 2 }],
  ])('counts %s', (_case, startDate, endDate, day, week) => {
    expect(weekOf(startDate, endDate, day)).toEqual(week);
  });
});

describe('checkStart', () => {
  const current = trajectory('current', '2026-11-02', '2027-01-31');
  const next = trajectory('next', '2027-02-01', '2027-04-30');
  const none: OpenTrajectories = { current: null, next: null };
  const onlyCurrent: OpenTrajectories = { current, next: null };

  it.each<[string, { startDate: string; endDate: string }, OpenTrajectories, TrajectorySlot]>([
    ['nothing is open', { startDate: '2027-01-04', endDate: '2027-03-28' }, none, 'current'],
    [
      'nothing is open and it starts in the past',
      { startDate: '2020-03-02', endDate: '2027-03-28' },
      none,
      'current',
    ],
    ['nothing is open and it lasts one day', { startDate: today, endDate: today }, none, 'current'],
    [
      'a current one is open',
      { startDate: '2027-02-01', endDate: '2027-04-30' },
      onlyCurrent,
      'next',
    ],
    [
      'a current one is open and the next starts a day after it',
      { startDate: '2026-11-03', endDate: '2026-11-03' },
      onlyCurrent,
      'next',
    ],
  ])('answers the slot when %s', (_case, dates, open, slot) => {
    expect(checkStart(dates, open)).toBe(slot);
  });

  it.each<
    [
      string,
      { startDate: string; endDate: string },
      OpenTrajectories,
      typeof ConflictError | typeof InvalidInputError,
    ]
  >([
    [
      'a current and a next one are open',
      { startDate: '2027-05-03', endDate: '2027-06-27' },
      { current, next },
      ConflictError,
    ],
    [
      'the end date is before the start date',
      { startDate: '2027-01-04', endDate: '2027-01-03' },
      none,
      InvalidInputError,
    ],
    [
      'a next one ends before it starts',
      { startDate: '2027-02-01', endDate: '2027-01-31' },
      onlyCurrent,
      InvalidInputError,
    ],
    [
      "a next one starts on the current one's start date",
      { startDate: '2026-11-02', endDate: '2027-04-30' },
      onlyCurrent,
      InvalidInputError,
    ],
    [
      'a next one starts before the current one',
      { startDate: '2026-10-05', endDate: '2027-04-30' },
      onlyCurrent,
      InvalidInputError,
    ],
  ])('refuses when %s', (_case, dates, open, error) => {
    expect(() => checkStart(dates, open)).toThrow(error);
  });
});

describe('checkChange', () => {
  const running = trajectory('current', '2026-11-02', '2027-01-31');
  const planned = trajectory('current', '2027-01-04', '2027-03-28');
  const next = trajectory('next', '2027-02-01', '2027-04-30');
  const ended = trajectory('current', '2026-09-07', '2026-12-06', endedAt);

  type Case = [string, TrajectoryFacts, OpenTrajectories, { startDate: string; endDate: string }];

  it.each<Case>([
    [
      'the end date of a running one',
      running,
      { current: running, next: null },
      { startDate: '2026-11-02', endDate: '2027-02-28' },
    ],
    [
      'the end date of a running one to before today',
      running,
      { current: running, next: null },
      { startDate: '2026-11-02', endDate: '2026-12-01' },
    ],
    [
      'the end date of a running one with a next waiting',
      running,
      { current: running, next },
      { startDate: '2026-11-02', endDate: '2027-02-28' },
    ],
    [
      'both dates of a planned one',
      planned,
      { current: planned, next: null },
      { startDate: '2027-01-11', endDate: '2027-04-04' },
    ],
    [
      "a planned one's start date to the past",
      planned,
      { current: planned, next: null },
      { startDate: '2026-12-01', endDate: '2027-03-28' },
    ],
    [
      "a planned one's start date to the day before an open next",
      planned,
      { current: planned, next: { ...next, startDate: '2027-01-12' } },
      { startDate: '2027-01-11', endDate: '2027-03-28' },
    ],
    [
      'both dates of a next one',
      next,
      { current: running, next },
      { startDate: '2027-02-08', endDate: '2027-05-09' },
    ],
    [
      'a next one to start the day after the current one',
      next,
      { current: running, next },
      { startDate: '2026-11-03', endDate: '2027-04-30' },
    ],
    [
      'a next one to start before today',
      next,
      { current: running, next },
      { startDate: '2026-12-01', endDate: '2027-04-30' },
    ],
  ])('allows a change of %s', (_case, stored, others, input) => {
    expect(() => checkChange(stored, others, input, today)).not.toThrow();
  });

  it.each<[...Case, typeof ConflictError | typeof InvalidInputError]>([
    [
      'an ended one',
      ended,
      { current: null, next: null },
      { startDate: '2026-09-07', endDate: '2026-12-20' },
      ConflictError,
    ],
    [
      'an ended one with its own dates',
      ended,
      { current: null, next: null },
      { startDate: '2026-09-07', endDate: '2026-12-06' },
      ConflictError,
    ],
    [
      "a running one's start date",
      running,
      { current: running, next: null },
      { startDate: '2026-11-09', endDate: '2027-01-31' },
      ConflictError,
    ],
    [
      "a running one's start date to today",
      running,
      { current: running, next: null },
      { startDate: today, endDate: '2027-01-31' },
      ConflictError,
    ],
    [
      "a running one's end date to before its start date",
      running,
      { current: running, next: null },
      { startDate: '2026-11-02', endDate: '2026-11-01' },
      InvalidInputError,
    ],
    [
      "a planned one's end date to before its start date",
      planned,
      { current: planned, next: null },
      { startDate: '2027-01-11', endDate: '2027-01-10' },
      InvalidInputError,
    ],
    [
      "a planned one's start date to an open next one's",
      planned,
      { current: planned, next },
      { startDate: '2027-02-01', endDate: '2027-03-28' },
      InvalidInputError,
    ],
    [
      "a planned one's start date to after an open next one's",
      planned,
      { current: planned, next },
      { startDate: '2027-02-08', endDate: '2027-03-28' },
      InvalidInputError,
    ],
    [
      "a next one's end date to before its start date",
      next,
      { current: running, next },
      { startDate: '2027-02-01', endDate: '2027-01-31' },
      InvalidInputError,
    ],
    [
      "a next one's start date to the current one's",
      next,
      { current: running, next },
      { startDate: '2026-11-02', endDate: '2027-04-30' },
      InvalidInputError,
    ],
    [
      "a next one's start date to before the current one's",
      next,
      { current: running, next },
      { startDate: '2026-10-26', endDate: '2027-04-30' },
      InvalidInputError,
    ],
  ])('refuses a change of %s', (_case, stored, others, input, error) => {
    expect(() => checkChange(stored, others, input, today)).toThrow(error);
  });
});
