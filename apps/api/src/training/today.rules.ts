import type { SchemaDocument } from '@herstelcoach/shared';

/** An ISO weekday, Monday 1. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** A day in a time zone: its date as `YYYY-MM-DD` and its weekday. */
export type LocalDay = { readonly date: string; readonly weekday: Weekday };

type Workout = SchemaDocument['workouts'][number];

const weekdayOfName: Readonly<Record<string, Weekday>> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/**
 * The day it is at `now` in `timeZone`. Throws a `RangeError` for a time zone `Intl` does not know,
 * and for no time zone at all, which `Intl` would otherwise read as the server's own.
 */
export function localDay(now: Date, timeZone: string): LocalDay {
  if (typeof timeZone !== 'string' || timeZone === '') {
    throw new RangeError('A day needs a time zone.');
  }
  // The en-US parts are a fixed English weekday and plain digits, whatever the server's locale.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes): string => {
    const value = parts.find((found) => found.type === type)?.value;
    if (value === undefined) {
      throw new Error(`Intl gave no ${type} of the day.`);
    }
    return value;
  };
  const weekday = weekdayOfName[part('weekday')];
  if (weekday === undefined) {
    throw new Error('Intl gave a weekday this rule does not know.');
  }
  return { date: `${part('year')}-${part('month')}-${part('day')}`, weekday };
}

/** The workouts of `weekday`, in the document's order; a workout with no weekday is never one. */
export function workoutsOn(document: SchemaDocument, weekday: Weekday): Workout[] {
  return document.workouts.filter((workout) => workout.weekdays.includes(weekday));
}

/**
 * The first date after `today`, within seven days, whose weekday has a workout, or null when no
 * workout has a weekday. Counted on the date itself, so a clock change makes no difference.
 */
export function nextTrainingDay(document: SchemaDocument, today: LocalDay): string | null {
  const trainingDays = new Set(document.workouts.flatMap((workout) => workout.weekdays));
  const ahead = [1, 2, 3, 4, 5, 6, 7].find((days) =>
    trainingDays.has(((today.weekday - 1 + days) % 7) + 1),
  );
  if (ahead === undefined) {
    return null;
  }
  const year = Number(today.date.slice(0, 4));
  const month = Number(today.date.slice(5, 7));
  const day = Number(today.date.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day + ahead)).toISOString().slice(0, 10);
}
