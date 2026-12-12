import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  codeRequestSchema,
  emailRequestSchema,
  invitationAcceptResponseSchema,
  invitationInspectResponseSchema,
  secondStepResponseSchema,
  sessionResponseSchema,
  setupConfirmResponseSchema,
  setupLinkOpenResponseSchema,
  setupStartResponseSchema,
  signInRequestSchema,
  signInResponseSchema,
  tokenPasswordRequestSchema,
  tokenRequestSchema,
} from './auth.ts';

const newPassword = 'a long enough passphrase';

// Each schema with a body of its documented shape and the bodies it must refuse.
const cases: [string, z.ZodType, Record<string, unknown>, [string, unknown][]][] = [
  [
    'signInRequestSchema',
    signInRequestSchema,
    { email: 'sanne@example.org', password: 'whatever was typed' },
    [
      ['an extra field', { email: 'sanne@example.org', password: 'secret', remember: true }],
      ['an email that is not a text', { email: 42, password: 'secret' }],
      ['a password that is not a text', { email: 'sanne@example.org', password: 42 }],
      ['no password', { email: 'sanne@example.org' }],
      ['a password over 128 characters', { email: 'sanne@example.org', password: 'a'.repeat(129) }],
    ],
  ],
  [
    'signInResponseSchema',
    signInResponseSchema,
    { next: 'second-step' },
    [
      ['an extra field', { next: 'home', token: 'abc' }],
      ['an unknown next step', { next: 'setup' }],
      ['a next step that is not a text', { next: 1 }],
    ],
  ],
  [
    'codeRequestSchema',
    codeRequestSchema,
    { code: '123456' },
    [
      ['an extra field', { code: '123456', kind: 'recovery' }],
      ['a code that is not a text', { code: 123456 }],
      ['no code', {}],
    ],
  ],
  [
    'secondStepResponseSchema',
    secondStepResponseSchema,
    { next: 'home' },
    [
      ['an extra field', { next: 'home', kind: 'full' }],
      ['another next step', { next: 'setup' }],
    ],
  ],
  [
    'setupStartResponseSchema',
    setupStartResponseSchema,
    { uri: 'otpauth://totp/Herstelcoach:sanne?secret=ABC', key: 'ABCDEFGHIJKLMNOP' },
    [
      ['an extra field', { uri: 'otpauth://totp/x', key: 'ABC', secret: 'ABC' }],
      ['a key that is not a text', { uri: 'otpauth://totp/x', key: 7 }],
      ['no address', { key: 'ABC' }],
    ],
  ],
  [
    'setupConfirmResponseSchema',
    setupConfirmResponseSchema,
    { recoveryCodes: ['ABCD-EFGH-IJKL-MNOP', 'QRST-UVWX-YZ23-4567'] },
    [
      ['an extra field', { recoveryCodes: ['ABCD'], next: 'home' }],
      ['codes that are not a list', { recoveryCodes: 'ABCD' }],
      ['a code that is not a text', { recoveryCodes: [1234] }],
    ],
  ],
  [
    'sessionResponseSchema',
    sessionResponseSchema,
    { kind: 'setup' },
    [
      ['an extra field', { kind: 'full', accountId: 'x' }],
      ['an unknown kind', { kind: 'second_step' }],
    ],
  ],
  [
    'tokenRequestSchema',
    tokenRequestSchema,
    { token: 'dG9rZW4' },
    [
      ['an extra field', { token: 'dG9rZW4', email: 'sanne@example.org' }],
      ['a token that is not a text', { token: ['dG9rZW4'] }],
      ['no token', {}],
    ],
  ],
  [
    'invitationInspectResponseSchema',
    invitationInspectResponseSchema,
    { name: 'Sanne de Vries', language: 'nl' },
    [
      ['an extra field', { name: 'Sanne', language: 'nl', email: 'sanne@example.org' }],
      ['an unknown language', { name: 'Sanne', language: 'de' }],
      ['a name that is not a text', { name: null, language: 'en' }],
    ],
  ],
  [
    'tokenPasswordRequestSchema',
    tokenPasswordRequestSchema,
    { token: 'dG9rZW4', password: newPassword },
    [
      ['an extra field', { token: 'dG9rZW4', password: newPassword, name: 'Sanne' }],
      ['a token that is not a text', { token: 1, password: newPassword }],
      ['a password of 11 characters', { token: 'dG9rZW4', password: 'a'.repeat(11) }],
      ['a password of 129 characters', { token: 'dG9rZW4', password: 'a'.repeat(129) }],
    ],
  ],
  [
    'invitationAcceptResponseSchema',
    invitationAcceptResponseSchema,
    { next: 'setup' },
    [
      ['an extra field', { next: 'home', kind: 'full' }],
      ['an unknown next step', { next: 'second-step' }],
    ],
  ],
  [
    'setupLinkOpenResponseSchema',
    setupLinkOpenResponseSchema,
    { next: 'setup' },
    [
      ['an extra field', { next: 'setup', kind: 'setup' }],
      ['another next step', { next: 'home' }],
    ],
  ],
  [
    'emailRequestSchema',
    emailRequestSchema,
    { email: 'sanne@example.org' },
    [
      ['an extra field', { email: 'sanne@example.org', language: 'nl' }],
      ['an email that is not a text', { email: true }],
      ['an email of 255 characters', { email: `${'a'.repeat(243)}@example.org` }],
      ['no email', {}],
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

describe('what a request schema leaves to the server to judge', () => {
  it.each(['ABCD-EFGH-IJKL-MNOP', 'abcd efgh ijkl mnop', 'abc'])(
    'codeRequestSchema accepts the code %s',
    (code) => {
      expect(codeRequestSchema.safeParse({ code }).success).toBe(true);
    },
  );

  it('signInRequestSchema accepts an email that is not an address', () => {
    const body = { email: 'not an address', password: 'whatever was typed' };

    expect(signInRequestSchema.safeParse(body).success).toBe(true);
  });

  it('emailRequestSchema accepts an email that is not an address', () => {
    expect(emailRequestSchema.safeParse({ email: 'not an address' }).success).toBe(true);
  });

  it('emailRequestSchema accepts an email of 254 characters, the longest a stored address is', () => {
    const email = `${'a'.repeat(242)}@example.org`;

    expect(email).toHaveLength(254);
    expect(emailRequestSchema.safeParse({ email }).success).toBe(true);
  });

  it('signInRequestSchema accepts a password shorter than a new one may be', () => {
    const body = { email: 'sanne@example.org', password: 'short' };

    expect(signInRequestSchema.safeParse(body).success).toBe(true);
  });
});

describe.each([
  ['signInResponseSchema', signInResponseSchema, ['home', 'second-step', 'setup-link-sent']],
  ['invitationAcceptResponseSchema', invitationAcceptResponseSchema, ['home', 'setup']],
] as const)('%s', (_name, schema, steps) => {
  it.each(steps)('accepts the next step %s', (next) => {
    expect(schema.safeParse({ next }).success).toBe(true);
  });
});

describe('sessionResponseSchema', () => {
  it.each(['full', 'second-step', 'setup'])('accepts the kind %s', (kind) => {
    expect(sessionResponseSchema.safeParse({ kind }).success).toBe(true);
  });
});
