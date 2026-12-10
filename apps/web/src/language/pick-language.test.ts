import { describe, expect, it } from 'vitest';
import { pickLanguage } from './pick-language.ts';

describe('pickLanguage', () => {
  it.each([
    ['nl', ['en-GB']],
    ['en', ['nl-NL']],
    ['en', ['de-DE']],
  ] as const)(
    'returns the stored choice %s whatever the browser prefers (%j)',
    (stored, preferred) => {
      expect(pickLanguage(preferred, stored)).toBe(stored);
    },
  );

  it.each([
    [['nl'], 'nl'],
    [['nl-BE'], 'nl'],
    [['en'], 'en'],
    [['en-GB'], 'en'],
    [['EN-gb'], 'en'],
    [['de-DE', 'en-GB', 'nl'], 'en'],
    [['fr-FR', 'nl-NL', 'en'], 'nl'],
    [['de-DE'], 'nl'],
    [[], 'nl'],
  ] as const)('with nothing stored, picks from %j: %s', (preferred, expected) => {
    expect(pickLanguage(preferred, null)).toBe(expected);
  });

  it.each([
    [['en-GB'], 'fr', 'en'],
    [[], 'fr', 'nl'],
    [[], 'EN', 'nl'],
    [[], '', 'nl'],
  ] as const)(
    'ignores a stored value that is neither language: %j with %j gives %s',
    (preferred, stored, expected) => {
      expect(pickLanguage(preferred, stored)).toBe(expected);
    },
  );
});
