import { describe, expect, it } from 'vitest';
import { groupsOfFour } from './groups-of-four.ts';

describe('groupsOfFour', () => {
  it('splits a recovery code of 16 characters into four groups of four', () => {
    expect(groupsOfFour('ABCDEFGHIJKLMNOP')).toBe('ABCD EFGH IJKL MNOP');
  });

  it('splits a key of 32 characters into eight groups, and leaves its letters as they are', () => {
    expect(groupsOfFour('GEZDGNBVGY3TQOJQgezdgnbvgy3tqojq')).toBe(
      'GEZD GNBV GY3T QOJQ gezd gnbv gy3t qojq',
    );
  });

  it('leaves a shorter last group as it is', () => {
    expect(groupsOfFour('ABCDEF')).toBe('ABCD EF');
  });

  it('gives nothing for nothing', () => {
    expect(groupsOfFour('')).toBe('');
  });
});
