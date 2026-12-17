import { describe, expect, it } from 'vitest';
import { dayOf, momentOf, timeOf } from './when.ts';

/** `at`'s hours and minutes on this device's clock, as two digits each. */
function clockOf(at: string): string {
  const moment = new Date(at);
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  return `${twoDigits(moment.getHours())}:${twoDigits(moment.getMinutes())}`;
}

describe('dayOf', () => {
  it.each([
    ['nl', '2026-12-18', 'vrijdag 18 december'],
    ['en', '2026-12-18', 'Friday 18 December'],
    ['nl', '2027-03-28', 'zondag 28 maart'],
    ['en', '2027-01-01', 'Friday 1 January'],
  ] as const)(
    'names the date in %s: %s is %s, whatever the device’s time zone',
    (language, date, named) => {
      expect(dayOf(date, language)).toBe(named);
    },
  );
});

describe('timeOf', () => {
  it.each(['nl', 'en'] as const)(
    'gives the time on the device’s clock, on a 24-hour clock, in %s',
    (language) => {
      for (const at of ['2026-12-17T07:05:00.000Z', '2026-12-17T21:45:00.000Z']) {
        expect(timeOf(at, language)).toBe(clockOf(at));
      }
    },
  );
});

describe('momentOf', () => {
  it.each([
    ['nl', 'december'],
    ['en', 'December'],
  ] as const)(
    'gives the day, the month and the time on the device’s clock, in %s',
    (language, month) => {
      const at = '2026-12-16T12:00:00.000Z';
      const moment = new Date(at);

      const said = momentOf(at, language);

      expect(said).toContain(`${moment.getDate()} ${month}`);
      expect(said).toContain(clockOf(at));
    },
  );
});
