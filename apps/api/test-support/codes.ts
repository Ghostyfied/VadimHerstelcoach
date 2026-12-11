import { generateSync } from 'otplib';

/**
 * The authenticator code an app holding `secret` (base32) shows at `time`: 6 digits, 30-second
 * steps, SHA-1.
 */
export function codeFor(secret: string, time: Date): string {
  return generateSync({
    secret,
    epoch: Math.floor(time.getTime() / 1000),
    algorithm: 'sha1',
    digits: 6,
    period: 30,
  });
}
