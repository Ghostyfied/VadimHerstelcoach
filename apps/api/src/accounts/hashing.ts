import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { recoveryCodeForm } from './codes.rules.ts';

const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const recoveryCodeLength = 16;

/** A new link or session token: 32 random bytes in base64url. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The stored form of a link or session token: the SHA-256 of its text. */
export function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** A new recovery code: 16 random characters of the base32 alphabet. */
export function newRecoveryCode(): string {
  let code = '';
  for (let i = 0; i < recoveryCodeLength; i += 1) {
    code += base32Alphabet[randomInt(base32Alphabet.length)];
  }
  return code;
}

/** The stored form of a recovery code as typed: the SHA-256 of its form. */
export function recoveryCodeHash(code: string): Buffer {
  return createHash('sha256').update(recoveryCodeForm(code), 'utf8').digest();
}

/**
 * The one form of an email address: trimmed and lower-cased. An address is stored, looked up and
 * hashed in this form, so that two spellings of it are never two addresses in one place and one
 * address in another.
 */
export function addressForm(email: string): string {
  return email.trim().toLowerCase();
}

/** The keyed hash under which failed sign-in attempts for an address are counted. */
export function addressHash(email: string, key: Buffer): Buffer {
  return createHmac('sha256', key).update(addressForm(email), 'utf8').digest();
}
