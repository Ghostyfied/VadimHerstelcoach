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

describe('the upload refusal texts', () => {
  // A refusal says which limit was passed, so each text names its limits.
  const limits = [
    ['video_too_long', ['60']],
    ['video_too_large', ['500', '4K', '240']],
    ['not_a_video', ['MP4', 'MOV']],
  ] as const;

  it.each(
    files.flatMap(([language, file]) =>
      limits.map(([code, named]) => [language, code, named, file.errors[code]] as const),
    ),
  )('%s errors.%s names %j', (_language, _code, named, text) => {
    expect(typeof text).toBe('string');
    expect(text.trim()).not.toBe('');
    for (const limit of named) expect(text).toContain(limit);
  });

  // Only the codecs a phone's camera records are converted, so a refused file's owner is told to
  // choose such a video, not merely an MP4 or MOV one, which their file may already be.
  it.each([
    ['nl', nl.errors.not_a_video, ['camera', 'telefoon']],
    ['en', en.errors.not_a_video, ['camera', 'phone']],
  ] as const)("%s errors.not_a_video names a phone's camera", (_language, text, words) => {
    for (const word of words) expect(text.toLowerCase()).toContain(word);
  });
});
