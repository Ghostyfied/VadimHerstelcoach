import { createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from './second-step-secret.ts';

const key = randomBytes(32);
const accountId = randomUUID();
// The shape of what otplib's generateSecret({ length: 20 }) returns: 20 bytes in base32.
const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

/** The text of everything a log line or an error report could show of `error`. */
function everythingShownOf(error: unknown): string {
  return [String(error), inspect(error, { depth: 5, showHidden: true })].join('\n');
}

function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

describe('encryptSecret and decryptSecret', () => {
  it('round-trip the base32 text with the account id', () => {
    const stored = encryptSecret(secret, key, accountId);

    expect(decryptSecret(stored, key, accountId)).toBe(secret);
  });

  it('store the nonce, the ciphertext and the 16-byte tag, in that order', () => {
    const stored = encryptSecret(secret, key, accountId);

    expect(stored).toHaveLength(12 + secret.length + 16);
    const decipher = createDecipheriv('aes-256-gcm', key, stored.subarray(0, 12), {
      authTagLength: 16,
    });
    decipher.setAAD(Buffer.from(accountId, 'utf8'));
    decipher.setAuthTag(stored.subarray(stored.length - 16));
    const plain = Buffer.concat([
      decipher.update(stored.subarray(12, stored.length - 16)),
      decipher.final(),
    ]);
    expect(plain.toString('utf8')).toBe(secret);
  });

  it('do not store the secret readable', () => {
    const stored = encryptSecret(secret, key, accountId);

    expect(stored.includes(Buffer.from(secret, 'utf8'))).toBe(false);
  });

  it('use a new nonce each time', () => {
    const first = encryptSecret(secret, key, accountId);
    const second = encryptSecret(secret, key, accountId);

    expect(first.subarray(0, 12).equals(second.subarray(0, 12))).toBe(false);
    expect(first.equals(second)).toBe(false);
  });

  it('refuse to decrypt under another account id', () => {
    const stored = encryptSecret(secret, key, accountId);

    expect(() => decryptSecret(stored, key, randomUUID())).toThrow();
  });

  it('refuse to decrypt under another key', () => {
    const stored = encryptSecret(secret, key, accountId);

    expect(() => decryptSecret(stored, randomBytes(32), accountId)).toThrow();
  });

  it.each([
    ['the nonce', 0],
    ['the ciphertext', 12],
    ['the tag', 12 + secret.length + 15],
  ])('refuse to decrypt when a byte of %s was changed', (_, index) => {
    const stored = encryptSecret(secret, key, accountId);
    stored[index] = (stored[index] ?? 0) ^ 0x01;

    expect(() => decryptSecret(stored, key, accountId)).toThrow();
  });

  it.each([
    ['without its tag', 12 + secret.length],
    ['with a shortened tag', 12 + secret.length + 4],
    ['empty', 0],
  ])('refuse to decrypt a stored value %s', (_, length) => {
    const stored = encryptSecret(secret, key, accountId).subarray(0, length);

    expect(() => decryptSecret(stored, key, accountId)).toThrow();
  });

  it('throw an error that holds neither the key nor the secret', () => {
    const stored = encryptSecret(secret, key, accountId);
    stored[12] = (stored[12] ?? 0) ^ 0x01;

    const shown = everythingShownOf(thrownBy(() => decryptSecret(stored, key, accountId)));

    expect(shown).not.toContain(secret);
    expect(shown).not.toContain(key.toString('base64'));
    expect(shown).not.toContain(key.toString('hex'));
  });

  it('throw an error that holds neither the key nor the secret for a value too short', () => {
    const shown = everythingShownOf(thrownBy(() => decryptSecret(Buffer.alloc(8), key, accountId)));

    expect(shown).not.toContain(key.toString('base64'));
    expect(shown).not.toContain(key.toString('hex'));
  });
});
