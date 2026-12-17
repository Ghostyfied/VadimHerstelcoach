import type { Language } from '@herstelcoach/shared';

/** The locale of each interface language, for dates, times and numbers. */
export const locales: Readonly<Record<Language, string>> = { nl: 'nl-NL', en: 'en-GB' };

const clock = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;

/**
 * A calendar date (`2026-12-18`) as its weekday, day and month in `language`. The date is read as
 * written: it names a day, not a moment, so the device's time zone does not move it.
 */
export function dayOf(date: string, language: Language): string {
  return new Intl.DateTimeFormat(locales[language], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** A moment's time of day on the device's clock, in hours and minutes. */
export function timeOf(at: string, language: Language): string {
  return new Intl.DateTimeFormat(locales[language], clock).format(new Date(at));
}

/** A moment's day, month and time of day on the device's clock. */
export function momentOf(at: string, language: Language): string {
  return new Intl.DateTimeFormat(locales[language], {
    day: 'numeric',
    month: 'long',
    ...clock,
  }).format(new Date(at));
}
