import { createTranslator } from '@herstelcoach/shared';
import { generateSecret, generateURI, verify } from 'otplib';
import { authenticatorCodeForm } from './codes.rules.ts';

export type CodeCheck =
  | { readonly accepted: true; readonly step: number }
  | {
      readonly accepted: false;
      /**
       * The last accepted step is more than one step ahead of the time given: the clock has gone
       * back. Every code is refused until it has caught up.
       */
      readonly clockBehind: boolean;
    };

export type CodeCheckInput = {
  /** The second-step secret, in base32. */
  readonly secret: string;
  /** The code as typed; spaces and hyphens in it are left out. */
  readonly code: string;
  /** The time the code is checked at, from the injected clock. */
  readonly at: Date;
  /** The step of the last code accepted for this secret; a code must be of a later step. */
  readonly lastStep: number | null;
};

/**
 * Checks an authenticator code: 6 digits, 30-second steps, SHA-1, the current step and one either
 * side. An accepted code returns its step, which the caller stores as the last accepted one.
 */
export async function checkAuthenticatorCode({
  secret,
  code,
  at,
  lastStep,
}: CodeCheckInput): Promise<CodeCheck> {
  let result: Awaited<ReturnType<typeof verify>>;
  try {
    result = await verify({
      secret,
      token: authenticatorCodeForm(code),
      epoch: Math.floor(at.getTime() / 1000),
      epochTolerance: 30,
      algorithm: 'sha1',
      digits: 6,
      period: 30,
      ...(lastStep === null ? {} : { afterTimeStep: lastStep }),
    });
  } catch (error) {
    // otplib throws, by these names, for a code that is not six digits and for a last accepted
    // step beyond the current step plus the window; each is an ordinary refusal of the code.
    const name = error instanceof Error ? error.name : 'unknown';
    if (name === 'TokenLengthError' || name === 'TokenFormatError') {
      return { accepted: false, clockBehind: false };
    }
    if (name === 'AfterTimeStepRangeExceededError') {
      return { accepted: false, clockBehind: true };
    }
    // The library's own message can quote a character of the secret, so only its name is kept.
    throw new Error(`The authenticator check failed: ${name}.`);
  }
  if (!result.valid) {
    return { accepted: false, clockBehind: false };
  }
  if (!('timeStep' in result)) {
    throw new Error('The authenticator check accepted a code without its step.');
  }
  return { accepted: true, step: result.timeStep };
}

/** A new second-step secret: 20 random bytes, as the base32 text an authenticator app is given. */
export function newAuthenticatorSecret(): string {
  return generateSecret({ length: 20 });
}

// The name an authenticator app shows beside the codes: the app's title, the same in both
// translation files.
const issuer = createTranslator('nl').t('app.title');

/**
 * The `otpauth://` address an authenticator app scans for `secret`, labelled with the app's name
 * and the account's address. It names no algorithm, digits or period, which leaves an app at the
 * defaults the check uses.
 */
export function authenticatorAddress(email: string, secret: string): string {
  return generateURI({ issuer, label: email, secret });
}
