import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isTokenText, newToken, tokenHash } from './tokens.ts';

const base64url = /^[A-Za-z0-9_-]+$/;

describe('newToken', () => {
  it('is 32 random bytes written in base64url', () => {
    const token = newToken();

    expect(token).toMatch(base64url);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(Buffer.from(token, 'base64url').toString('base64url')).toBe(token);
  });

  it('is new each time', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => newToken()));

    expect(tokens.size).toBe(50);
  });
});

describe('tokenHash', () => {
  it('is the SHA-256 of the token as written, 32 bytes', () => {
    const token = newToken();

    expect(tokenHash(token)).toHaveLength(32);
    expect(tokenHash(token)).toEqual(createHash('sha256').update(token, 'utf8').digest());
  });

  it('gives another hash for another token', () => {
    expect(tokenHash(newToken()).equals(tokenHash(newToken()))).toBe(false);
  });
});

describe('isTokenText', () => {
  it('accepts every token newToken makes', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(isTokenText(newToken())).toBe(true);
    }
  });

  it('accepts 43 characters of the base64url alphabet, each of its characters included', () => {
    expect(isTokenText(`${'A'.repeat(39)}z9-_`)).toBe(true);
  });

  it.each([
    ['nothing', ''],
    ['42 characters', 'A'.repeat(42)],
    ['44 characters', 'A'.repeat(44)],
    ['a token with the padding of base64', `${'A'.repeat(43)}=`],
    ['a character of base64 that base64url does not use', `${'A'.repeat(42)}+`],
    ['a slash', `${'A'.repeat(42)}/`],
    ['a space', `${'A'.repeat(42)} `],
    ['a line break at the end', `${'A'.repeat(43)}\n`],
    ['a letter outside ASCII', `${'A'.repeat(42)}é`],
    ['a NUL character', `${'A'.repeat(42)}\u0000`],
  ])('refuses %s', (_what, text) => {
    expect(isTokenText(text)).toBe(false);
  });
});
