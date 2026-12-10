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
