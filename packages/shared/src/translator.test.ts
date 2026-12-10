import { describe, expect, it } from 'vitest';
import { languages } from './languages.ts';
import en from './translations/en.json' with { type: 'json' };
import nl from './translations/nl.json' with { type: 'json' };
import { createTranslator } from './translator.ts';

describe('languages', () => {
  it('are Dutch and English', () => {
    expect(languages).toEqual(['nl', 'en']);
  });
});

describe('createTranslator', () => {
  it.each([
    ['nl', nl],
    ['en', en],
  ] as const)('gives the %s text for a key as soon as it is made', (language, file) => {
    expect(createTranslator(language).t('errors.not_found')).toBe(file.errors.not_found);
  });

  it('gives a different text for the same key in each language', () => {
    expect(createTranslator('nl').t('errors.not_found')).not.toBe(
      createTranslator('en').t('errors.not_found'),
    );
  });

  it.each(languages)('throws in %s for a key that is in neither file', (language) => {
    const translator = createTranslator(language);

    expect(() => translator.t('errors.no_such_code')).toThrow('errors.no_such_code');
  });

  it('puts a value into a text unescaped', () => {
    const translator = createTranslator('nl');
    translator.addResource('nl', 'translation', 'sample.greeting', 'Hallo {{name}}');

    expect(translator.t('sample.greeting', { name: 'Jan & Piet <de Vries>' })).toBe(
      'Hallo Jan & Piet <de Vries>',
    );
  });
});
