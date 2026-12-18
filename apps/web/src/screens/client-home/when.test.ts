import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayOf, dayWithYearOf, momentOf, timeOf } from './when.ts';

/** `at`'s hours and minutes on this device's clock, as two digits each. */
function clockOf(at: string): string {
  const moment = new Date(at);
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  return `${twoDigits(moment.getHours())}:${twoDigits(moment.getMinutes())}`;
}

describe('dayOf and dayWithYearOf', () => {
  // A zone behind UTC, where the start of a date in UTC is still the day before. Node takes a
  // change of `TZ` at once, for `Date` and `Intl` alike.
  const westOfUtc = 'America/Los_Angeles';
  const deviceZone = process.env.TZ;

  beforeEach(() => {
    process.env.TZ = westOfUtc;
  });

  afterEach(() => {
    if (deviceZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = deviceZone;
    }
  });

  it('runs its cases on a device whose time zone is behind UTC', () => {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(westOfUtc);
    expect(new Date('2026-12-18T00:00:00Z').getDate()).toBe(17);
  });

  it.each([
    ['nl', '2026-12-18', 'vrijdag 18 december'],
    ['en', '2026-12-18', 'Friday 18 December'],
    ['nl', '2027-03-28', 'zondag 28 maart'],
    ['en', '2027-01-01', 'Friday 1 January'],
  ] as const)(
    'names the date in %s: %s is %s, on a device behind UTC too',
    (language, date, named) => {
      expect(dayOf(date, language)).toBe(named);
    },
  );

  it.each([
    ['nl', '2026-12-18', 'vrijdag 18 december 2026'],
    ['en', '2026-12-18', 'Friday, 18 December 2026'],
    ['nl', '2028-03-19', 'zondag 19 maart 2028'],
    ['en', '2000-01-01', 'Saturday, 1 January 2000'],
    ['en', '2099-12-31', 'Thursday, 31 December 2099'],
  ] as const)(
    'names the date with its year in %s: %s is %s, on a device behind UTC too',
    (language, date, named) => {
      expect(dayWithYearOf(date, language)).toBe(named);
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
