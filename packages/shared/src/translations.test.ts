import { describe, expect, it } from 'vitest';
import { errorCodes } from './errors.ts';
import en from './translations/en.json' with { type: 'json' };
import nl from './translations/nl.json' with { type: 'json' };

function keyPaths(tree: object, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([name, value]) =>
    typeof value === 'object' && value !== null
      ? keyPaths(value, `${prefix}${name}.`)
      : [`${prefix}${name}`],
  );
}

const files = [
  ['nl', nl],
  ['en', en],
] as const;

describe('keyPaths', () => {
  it('names every nested key, so a key added deep in one file is seen', () => {
    expect(keyPaths({ a: { b: 'x', c: { d: 'y' } }, e: 'z' })).toEqual(['a.b', 'a.c.d', 'e']);
  });
});

describe('the translation files', () => {
  it('have identical sets of keys', () => {
    expect(keyPaths(nl).sort()).toEqual(keyPaths(en).sort());
  });

  it.each(
    files.flatMap(([language, file]) =>
      [...errorCodes, 'unreachable'].map((code) => [language, code, file] as const),
    ),
  )('%s holds errors.%s', (_language, code, file) => {
    expect(keyPaths(file)).toContain(`errors.${code}`);
  });
});
