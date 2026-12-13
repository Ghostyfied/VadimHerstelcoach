import { describe, expect, it } from 'vitest';
import { isStorableName } from './invitations.service.ts';

describe('isStorableName', () => {
  it.each([
    ['a plain name', 'Olga Eigenaar'],
    ['a name of one letter', 'O'],
    ['a name of digits', '2026'],
    ['a name with letters outside ASCII', 'Praktijk Ruggengraat – Zuid'],
    ['a name of 100 characters', 'a'.repeat(100)],
    ['a name of 100 characters of two units each', '😀'.repeat(99).concat('a')],
  ])('takes %s', (_what, name) => {
    expect(isStorableName(name)).toBe(true);
  });

  it.each([
    ['an empty text', ''],
    ['a blank text', '   '],
    ['a text without a letter or digit', '.. ..'],
    ['a text of 101 characters', 'a'.repeat(101)],
    ['a text with a line break', 'Olga\nEigenaar'],
    ['a text with a tab', 'Olga\tEigenaar'],
    ['a text with a NUL', 'Olga\u0000Eigenaar'],
    ['a text with a character that turns the direction of writing', 'Olga\u202eEigenaar'],
    ['a text that is not well-formed: a lone surrogate', 'Olga\ud800'],
  ])('refuses %s', (_what, name) => {
    expect(isStorableName(name)).toBe(false);
  });
});
