import { createHash, createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  addressForm,
  addressHash,
  newRecoveryCode,
  newToken,
  recoveryCodeHash,
  tokenHash,
} from './hashing.ts';

const base64url = /^[A-Za-z0-9_-]+$/;
const base32 = /^[A-Z2-7]{16}$/;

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

describe('newRecoveryCode', () => {
  it('is 16 characters of the base32 alphabet', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(newRecoveryCode()).toMatch(base32);
    }
  });

  it('is new each time', () => {
    const codes = new Set(Array.from({ length: 50 }, () => newRecoveryCode()));

    expect(codes.size).toBe(50);
  });

  it('uses every character of the alphabet', () => {
    const seen = new Set(Array.from({ length: 200 }, () => newRecoveryCode()).join(''));

    expect([...seen].sort().join('')).toBe('234567ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  });
});

describe('recoveryCodeHash', () => {
  const code = 'ABCD2345EFGH6767';

  it('is the SHA-256 of the code, 32 bytes', () => {
    expect(recoveryCodeHash(code)).toEqual(createHash('sha256').update(code, 'utf8').digest());
  });

  it.each([
    'abcd2345efgh6767',
    'ABCD 2345 EFGH 6767',
    'abcd-2345-efgh-6767',
    ' Abcd-2345 eFgh-6767 ',
    'ABCD\t2345-EFGH 6767',
  ])('compares %j as the same code, without spaces, hyphens or case', (typed) => {
    expect(recoveryCodeHash(typed)).toEqual(recoveryCodeHash(code));
  });

  it('gives another hash for another code', () => {
    expect(recoveryCodeHash('ABCD2345EFGH6766').equals(recoveryCodeHash(code))).toBe(false);
  });

  it('compares a code typed with no-break spaces and a line end as the same code', () => {
    expect(recoveryCodeHash('ABCD\u00a02345\u00a0EFGH\u00a06767\n')).toEqual(
      recoveryCodeHash(code),
    );
  });

  it.each([
    ['a long s for the S', 'ABCD2345EFGH\u017f767', 'ABCD2345EFGHS767'],
    ['a dotless i for the I', 'ABCD2345EFGH\u0131767', 'ABCD2345EFGHI767'],
    ['a non-breaking hyphen', 'ABCD\u20112345EFGH6767', 'ABCD2345EFGH6767'],
  ])('does not compare a code with %s as the code it resembles', (_, typed, resembled) => {
    expect(recoveryCodeHash(typed).equals(recoveryCodeHash(resembled))).toBe(false);
  });
});

describe('addressForm', () => {
  it('trims the address and lower-cases it', () => {
    expect(addressForm(' Lotte.VOORBEELD@Example.org \n')).toBe('lotte.voorbeeld@example.org');
  });

  it('leaves an address in its form as it is', () => {
    expect(addressForm('lotte.voorbeeld@example.org')).toBe('lotte.voorbeeld@example.org');
  });
});

describe('addressHash', () => {
  const key = randomBytes(32);
  const address = 'lotte.voorbeeld@example.org';

  it('is the HMAC-SHA256 of the address under the key, 32 bytes', () => {
    expect(addressHash(address, key)).toEqual(createHmac('sha256', key).update(address).digest());
    expect(addressHash(address, key)).toHaveLength(32);
  });

  it.each([
    'Lotte.Voorbeeld@Example.org',
    'LOTTE.VOORBEELD@EXAMPLE.ORG',
    '  lotte.voorbeeld@example.org',
    'lotte.voorbeeld@example.org \n',
    ' Lotte.VOORBEELD@example.ORG\t',
  ])('gives the same hash for %j', (typed) => {
    expect(addressHash(typed, key)).toEqual(addressHash(address, key));
  });

  it('is the hash of the address in its form', () => {
    const typed = ' Lotte.VOORBEELD@example.ORG\t';

    expect(addressHash(typed, key)).toEqual(
      createHmac('sha256', key).update(addressForm(typed)).digest(),
    );
  });

  it('gives another hash for another address', () => {
    expect(addressHash('lotte.voorbeelt@example.org', key).equals(addressHash(address, key))).toBe(
      false,
    );
  });

  it('gives another hash under another key', () => {
    expect(addressHash(address, randomBytes(32)).equals(addressHash(address, key))).toBe(false);
  });
});
