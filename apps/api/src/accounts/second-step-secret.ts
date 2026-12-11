import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const algorithm = 'aes-256-gcm';
const nonceLength = 12;
const tagLength = 16;

/**
 * The stored form of a second-step secret (its base32 text): AES-256-GCM under `key`, with the
 * account id as associated data, laid out as nonce (12 bytes), ciphertext, tag (16 bytes).
 */
export function encryptSecret(secret: string, key: Buffer, accountId: string): Buffer {
  const nonce = randomBytes(nonceLength);
  const cipher = createCipheriv(algorithm, key, nonce, { authTagLength: tagLength });
  cipher.setAAD(Buffer.from(accountId, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]);
}

/**
 * The base32 text of a stored second-step secret. Throws when `stored` was not made by
 * `encryptSecret` under this key for this account, or was changed since.
 */
export function decryptSecret(stored: Buffer, key: Buffer, accountId: string): string {
  if (stored.length < nonceLength + tagLength) {
    throw new Error('The stored second-step secret is too short.');
  }
  const decipher = createDecipheriv(algorithm, key, stored.subarray(0, nonceLength), {
    authTagLength: tagLength,
  });
  decipher.setAAD(Buffer.from(accountId, 'utf8'));
  decipher.setAuthTag(stored.subarray(stored.length - tagLength));
  const ciphertext = stored.subarray(nonceLength, stored.length - tagLength);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
