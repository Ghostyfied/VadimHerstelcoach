import { randomUUID } from 'node:crypto';
import type { SchemaDocument } from '@herstelcoach/shared';
import { describe, expect, it, vi } from 'vitest';
import { localDay, nextTrainingDay, workoutsOn } from './today.rules.ts';

type Workout = SchemaDocument['workouts'][number];

/** A workout named `name` on `weekdays`, with one block of one line. */
function workout(name: string, weekdays: number[]): Workout {
  return {
    key: randomUUID(),
    name,
    weekdays,
    blocks: [
      {
        key: randomUUID(),
        name: 'Kracht',
        lines: [
          {
            key: randomUUID(),
            exerciseId: randomUUID(),
            measure: 'repetitions',
            sets: 3,
            amount: 10,
            weightKg: null,
          },
        ],
      },
    ],
  };
}

function documentOf(...workouts: Workout[]): SchemaDocument {
  return { workouts };
}

const amsterdam = 'Europe/Amsterdam';

describe('localDay', () => {
  it.each([
    ['the last minute before the clocks go forward', '2026-03-28T22:59:00Z', '2026-03-28', 6],
    [
      'the first minute of the night the clocks go forward',
      '2026-03-28T23:00:00Z',
      '2026-03-29',
      7,
    ],
    ['the last minute before the clocks go back', '2026-10-24T21:59:00Z', '2026-10-24', 6],
    ['the first minute of the night the clocks go back', '2026-10-24T22:00:00Z', '2026-10-25', 7],
  ])('gives the day in Amsterdam at %s (%s)', (_when, instant, date, weekday) => {
    expect(localDay(new Date(instant), amsterdam)).toEqual({ date, weekday });
  });

  it.each([
    ['before the clocks go forward', '2026-03-29T00:59:59Z'],
    ['after the clocks go forward', '2026-03-29T01:00:00Z'],
    ['before the clocks go back', '2026-10-25T00:59:59Z'],
    ['after the clocks go back', '2026-10-25T01:00:00Z'],
  ])('keeps Sunday in the small hours %s (%s)', (_when, instant) => {
    expect(localDay(new Date(instant), amsterdam).weekday).toBe(7);
  });

  it.each([
    ['before midnight UTC in winter', '2026-01-05T23:59:59.999Z', '2026-01-06', 2],
    ['after midnight UTC in winter', '2026-01-06T00:00:00.000Z', '2026-01-06', 2],
    ['before midnight in Amsterdam in summer', '2026-07-14T21:59:59.999Z', '2026-07-14', 2],
    ['after midnight in Amsterdam in summer', '2026-07-14T22:00:00.000Z', '2026-07-15', 3],
    ['before midnight UTC in summer', '2026-07-14T23:59:59.999Z', '2026-07-15', 3],
    ['after midnight UTC in summer', '2026-07-15T00:00:00.000Z', '2026-07-15', 3],
    ['before the new year in Amsterdam', '2026-12-31T22:59:59.999Z', '2026-12-31', 4],
    ['after the new year in Amsterdam', '2026-12-31T23:00:00.000Z', '2027-01-01', 5],
  ])('gives the day in Amsterdam %s (%s), not the day in UTC', (_when, instant, date, weekday) => {
    expect(localDay(new Date(instant), amsterdam)).toEqual({ date, weekday });
  });

  it('numbers the days of a week from Monday 1 to Sunday 7', () => {
    const monday = Date.parse('2026-12-14T12:00:00Z');
    const week = Array.from({ length: 7 }, (_, day) =>
      localDay(new Date(monday + day * 86_400_000), amsterdam),
    );

    expect(week.map(({ weekday }) => weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(week.map(({ date }) => date)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
  });

  it('reads the day in the time zone it is given', () => {
    expect(localDay(new Date('2026-03-28T23:00:00Z'), 'America/New_York')).toEqual({
      date: '2026-03-28',
      weekday: 6,
    });
  });

  it('throws for a time zone Intl does not know', () => {
    expect(() => localDay(new Date('2026-03-28T23:00:00Z'), 'Europe/Nowhere')).toThrow(RangeError);
  });

  it.each([
    ['no time zone', undefined],
    ['an empty time zone', ''],
  ])('throws for %s, rather than taking the time zone of the server', (_case, zone) => {
    expect(() => localDay(new Date('2026-03-28T23:00:00Z'), zone as unknown as string)).toThrow(
      RangeError,
    );
  });
});

describe('workoutsOn', () => {
  const tuesdayAndThursday = workout('Thuis', [2, 4]);
  const noWeekday = workout('Extra', []);
  const thursday = workout('Sportschool', [4]);
  const saturday = workout('Buiten', [6]);
  const document = documentOf(tuesdayAndThursday, noWeekday, thursday, saturday);

  it('gives the workouts of the weekday in document order', () => {
    expect(workoutsOn(document, 4)).toEqual([tuesdayAndThursday, thursday]);
    expect(workoutsOn(documentOf(thursday, tuesdayAndThursday), 4)).toEqual([
      thursday,
      tuesdayAndThursday,
    ]);
  });

  it('gives the one workout of a weekday that only it has', () => {
    expect(workoutsOn(document, 6)).toEqual([saturday]);
  });

  it('gives no workout on a weekday no workout has', () => {
    expect(workoutsOn(document, 1)).toEqual([]);
  });

  it('never gives a workout with no weekday', () => {
    for (const weekday of [1, 2, 3, 4, 5, 6, 7] as const) {
      expect(workoutsOn(document, weekday), `weekday ${weekday}`).not.toContain(noWeekday);
    }
  });
});

describe('nextTrainingDay', () => {
  const mondayAndThursday = documentOf(workout('A', [1]), workout('B', [4]));

  it.each([
    ['a Monday with a workout, to the Thursday after it', '2026-12-14', 1, '2026-12-17'],
    ['a Tuesday, to the Thursday', '2026-12-15', 2, '2026-12-17'],
    ['a Thursday with a workout, to the Monday after it', '2026-12-17', 4, '2026-12-21'],
    ['a Sunday, to the Monday', '2026-12-20', 7, '2026-12-21'],
  ] as const)('counts from %s', (_from, date, weekday, next) => {
    expect(nextTrainingDay(mondayAndThursday, { date, weekday })).toBe(next);
  });

  it("gives the same weekday a week later when only today's weekday has a workout", () => {
    const wednesday = documentOf(workout('A', [3]));

    expect(nextTrainingDay(wednesday, { date: '2026-12-16', weekday: 3 })).toBe('2026-12-23');
  });

  it('counts over the end of a month and of a year', () => {
    const monday = documentOf(workout('A', [1]));

    expect(nextTrainingDay(monday, { date: '2026-12-31', weekday: 4 })).toBe('2027-01-04');
  });

  it('counts over a leap day', () => {
    const tuesday = documentOf(workout('A', [2]));

    expect(nextTrainingDay(tuesday, { date: '2028-02-28', weekday: 1 })).toBe('2028-02-29');
  });

  it.each(['Europe/Amsterdam', 'America/New_York'])(
    'counts whole days over the night the clocks go forward, with the process in %s',
    (zone) => {
      // Counting in the process's own time would lose or gain a day only where its clocks change.
      vi.stubEnv('TZ', zone);
      try {
        const sundayAndMonday = documentOf(workout('A', [7]), workout('B', [1]));
        const monday = documentOf(workout('B', [1]));

        expect(nextTrainingDay(sundayAndMonday, { date: '2026-03-28', weekday: 6 })).toBe(
          '2026-03-29',
        );
        expect(nextTrainingDay(monday, { date: '2026-03-28', weekday: 6 })).toBe('2026-03-30');
        expect(nextTrainingDay(monday, { date: '2026-03-07', weekday: 6 })).toBe('2026-03-09');
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it('passes over a workout with no weekday', () => {
    const document = documentOf(workout('Extra', []), workout('A', [5]));

    expect(nextTrainingDay(document, { date: '2026-12-14', weekday: 1 })).toBe('2026-12-18');
  });

  it('gives null when no workout has a weekday', () => {
    const document = documentOf(workout('Extra', []), workout('Thuis', []));

    expect(nextTrainingDay(document, { date: '2026-12-14', weekday: 1 })).toBeNull();
  });
});
