import { idSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { isAccountId, isFresh } from './access.rules.ts';

describe('isFresh', () => {
  const secondStepAt = new Date('2026-12-13T09:00:00.000Z');

  it('is true when the code was accepted at that very moment', () => {
    expect(isFresh(secondStepAt, secondStepAt)).toBe(true);
  });

  it('is true at exactly 15 minutes after the code was accepted', () => {
    expect(isFresh(secondStepAt, new Date('2026-12-13T09:15:00.000Z'))).toBe(true);
  });

  it('is false one millisecond later', () => {
    expect(isFresh(secondStepAt, new Date('2026-12-13T09:15:00.001Z'))).toBe(false);
  });

  it('is false when no code was ever accepted on the session', () => {
    expect(isFresh(null, secondStepAt)).toBe(false);
  });

  it.each([
    ['one millisecond after now', '2026-12-13T08:59:59.999Z'],
    ['well after now', '2026-12-12T09:00:00.000Z'],
  ])('is false when the code was accepted %s', (_when, now) => {
    expect(isFresh(secondStepAt, new Date(now))).toBe(false);
  });
});

describe('isAccountId', () => {
  const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

  it('is true for a UUID in its canonical lower-case form', () => {
    expect(isAccountId(id)).toBe(true);
    expect(isAccountId('00000000-0000-0000-0000-000000000000')).toBe(true);
  });

  it.each([
    ['a text that is no id', 'abc'],
    ['an empty text', ''],
    ['the id in upper case', id.toUpperCase()],
    ['the id with one letter in upper case', id.replace('c', 'C')],
    ['the id in braces', `{${id}}`],
    ['the id with a hyphen missing', id.replace('-', '')],
    ['the id without hyphens', id.replaceAll('-', '')],
    ['the id with a space before it', ` ${id}`],
    ['the id with a line break after it', `${id}\n`],
    ['the id with a letter that is no hexadecimal digit', id.replace('c', 'g')],
    ['the id one digit short', id.slice(0, -1)],
    ['the id one digit long', `${id}0`],
  ])('is false for %s', (_what, text) => {
    expect(isAccountId(text)).toBe(false);
  });

  it.each([
    ['a list that holds one id', [id]],
    ['a number', 7],
    ['null', null],
    ['nothing', undefined],
    ['an object whose text is an id', { toString: () => id }],
  ])('is false for %s, which is no text', (_what, value) => {
    expect(isAccountId(value)).toBe(false);
  });
});

describe('the shared idSchema and isAccountId', () => {
  const v4 = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

  it.each<[string, unknown, boolean]>([
    ['a lower-case id of version 1', 'c232ab00-9414-11ec-b3c8-9f6bdeced846', true],
    ['a lower-case id of version 4', v4, true],
    ['a lower-case id of version 7', '01976a1f-3c2e-7b4d-9a8f-2e6c5d4b3a21', true],
    ['a lower-case id of no version', '7c9e6679-7425-00de-044b-e07fc1f90ae7', true],
    ['the nil id', '00000000-0000-0000-0000-000000000000', true],
    ['an id in upper case', v4.toUpperCase(), false],
    ['an id in mixed case', v4.replace('c', 'C'), false],
    ['an id without hyphens', v4.replaceAll('-', ''), false],
    ['an id in braces', `{${v4}}`, false],
    ['an id with a line break after it', `${v4}\n`, false],
    ['an id one digit short', v4.slice(0, -1), false],
    ['an empty text', '', false],
    ['a number', 7, false],
  ])('agree on %s', (_what, value, accepted) => {
    expect(idSchema.safeParse(value).success).toBe(accepted);
    expect(isAccountId(value)).toBe(accepted);
  });
});
