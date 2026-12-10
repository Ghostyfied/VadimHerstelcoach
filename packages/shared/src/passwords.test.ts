import { describe, expect, it } from 'vitest';
import { givenPasswordSchema, newPasswordSchema, passwordLengthOf } from './passwords.ts';

describe('passwordLengthOf', () => {
  it.each([
    [11, 'too_short'],
    [12, 'ok'],
    [128, 'ok'],
    [129, 'too_long'],
  ])('judges a password of %i characters %s', (length, expected) => {
    expect(passwordLengthOf('a'.repeat(length))).toBe(expected);
  });

  it('judges an empty password too short', () => {
    expect(passwordLengthOf('')).toBe('too_short');
  });
});

describe('newPasswordSchema', () => {
  it.each([
    [11, false],
    [12, true],
    [128, true],
    [129, false],
  ])('at %i characters accepts it: %s', (length, accepted) => {
    expect(newPasswordSchema.safeParse('a'.repeat(length)).success).toBe(accepted);
  });

  it('rejects a password that is not a text', () => {
    expect(newPasswordSchema.safeParse(123456789012).success).toBe(false);
  });
});

describe('the length of a password', () => {
  // One of these emoji is one code point and two UTF-16 code units.
  it.each([
    [11, 'too_short', false],
    [12, 'ok', true],
    [128, 'ok', true],
    [129, 'too_long', false],
  ] as const)(
    'is counted in code points by the rule and by the schema alike: %i emoji are %s',
    (count, expected, accepted) => {
      const password = '😀'.repeat(count);

      expect(passwordLengthOf(password)).toBe(expected);
      expect(newPasswordSchema.safeParse(password).success).toBe(accepted);
    },
  );
});

describe('givenPasswordSchema', () => {
  it.each([
    [1, true],
    [11, true],
    [128, true],
    [129, false],
  ])('at %i characters accepts it: %s', (length, accepted) => {
    expect(givenPasswordSchema.safeParse('a'.repeat(length)).success).toBe(accepted);
  });

  it('rejects a password that is not a text', () => {
    expect(givenPasswordSchema.safeParse(null).success).toBe(false);
  });
});
