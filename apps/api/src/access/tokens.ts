import { createHash, randomBytes } from 'node:crypto';

// What `newToken` writes: 32 bytes in base64url without padding are 43 characters.
const tokenTextPattern = /^[A-Za-z0-9_-]{43}$/;

/** A new link or session token: 32 random bytes in base64url. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The stored form of a link or session token: the SHA-256 of its text. */
export function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** Whether `text` has the shape of a token `newToken` makes: 43 characters of base64url. */
export function isTokenText(text: string): boolean {
  return tokenTextPattern.test(text);
}
