import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  languageChangeRequestSchema,
  meResponseSchema,
  passwordChangeRequestSchema,
} from './account.ts';

const newPassword = 'a long enough passphrase';
const id = '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10';

// Each schema with a body of its documented shape and the bodies it must refuse.
const cases: [string, z.ZodType, Record<string, unknown>, [string, unknown][]][] = [
  [
    'meResponseSchema',
    meResponseSchema,
    { id, name: 'Sanne de Vries', role: 'practitioner', isOwner: true, language: 'en' },
    [
      [
        'an extra field',
        {
          id,
          name: 'Sanne',
          role: 'client',
          isOwner: false,
          language: 'nl',
          email: 'x@example.org',
        },
      ],
      ['an unknown role', { id, name: 'Sanne', role: 'physio', isOwner: false, language: 'nl' }],
      [
        'an owner mark that is not a boolean',
        { id, name: 'Sanne', role: 'client', isOwner: 'no', language: 'nl' },
      ],
      ['no language', { id, name: 'Sanne', role: 'client', isOwner: false }],
      ['no id', { name: 'Sanne', role: 'client', isOwner: false, language: 'nl' }],
      [
        'an id that is not a text',
        { id: 7, name: 'Sanne', role: 'client', isOwner: false, language: 'nl' },
      ],
    ],
  ],
  [
    'languageChangeRequestSchema',
    languageChangeRequestSchema,
    { language: 'nl' },
    [
      ['an extra field', { language: 'nl', name: 'Sanne' }],
      ['an unknown language', { language: 'fr' }],
      ['a language that is not a text', { language: 0 }],
    ],
  ],
  [
    'passwordChangeRequestSchema',
    passwordChangeRequestSchema,
    { current: 'the old one', next: newPassword },
    [
      ['an extra field', { current: 'the old one', next: newPassword, confirm: newPassword }],
      ['a current password that is not a text', { current: 1, next: newPassword }],
      ['a current password over 128 characters', { current: 'a'.repeat(129), next: newPassword }],
      ['a new password of 11 characters', { current: 'the old one', next: 'a'.repeat(11) }],
      ['a new password of 129 characters', { current: 'the old one', next: 'a'.repeat(129) }],
      ['no new password', { current: 'the old one' }],
    ],
  ],
];

describe.each(cases)('%s', (_name, schema, valid, invalid) => {
  it('accepts its documented shape', () => {
    expect(schema.parse(valid)).toEqual(valid);
  });

  it.each(invalid)('rejects a body with %s', (_case, body) => {
    expect(schema.safeParse(body).success).toBe(false);
  });

  it.each(Object.keys(valid))('rejects a body without %s', (key) => {
    const { [key]: _left, ...rest } = valid;

    expect(schema.safeParse(rest).success).toBe(false);
  });

  it.each(Object.keys(valid))('rejects a body whose %s is an object', (key) => {
    expect(schema.safeParse({ ...valid, [key]: {} }).success).toBe(false);
  });
});

describe('meResponseSchema', () => {
  it.each(['practitioner', 'client'])('accepts the role %s', (role) => {
    const me = { id, name: 'Sanne', role, isOwner: false, language: 'nl' };

    expect(meResponseSchema.safeParse(me).success).toBe(true);
  });
});

describe('languageChangeRequestSchema', () => {
  it.each(['nl', 'en'])('accepts the language %s', (language) => {
    expect(languageChangeRequestSchema.safeParse({ language }).success).toBe(true);
  });
});
