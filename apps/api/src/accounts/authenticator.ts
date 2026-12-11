import { verify } from 'otplib';

export type CodeCheck =
  | { readonly accepted: true; readonly step: number }
  | { readonly accepted: false };

export type CodeCheckInput = {
  /** The second-step secret, in base32. */
  readonly secret: string;
  readonly code: string;
  /** The time the code is checked at, from the injected clock. */
  readonly at: Date;
  /** The step of the last code accepted for this secret; a code must be of a later step. */
  readonly lastStep: number | null;
};

// otplib throws these, by name, for a code that is not six digits and for a last accepted step
// beyond the current step plus the window; each is an ordinary refusal of the code.
const rejectionsOfTheCode = new Set([
  'TokenLengthError',
  'TokenFormatError',
  'AfterTimeStepRangeExceededError',
]);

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
      token: code,
      epoch: Math.floor(at.getTime() / 1000),
      epochTolerance: 30,
      algorithm: 'sha1',
      digits: 6,
      period: 30,
      ...(lastStep === null ? {} : { afterTimeStep: lastStep }),
    });
  } catch (error) {
    if (error instanceof Error && rejectionsOfTheCode.has(error.name)) {
      return { accepted: false };
    }
    throw error;
  }
  if (!result.valid) {
    return { accepted: false };
  }
  if (!('timeStep' in result)) {
    throw new Error('The authenticator check accepted a code without its step.');
  }
  return { accepted: true, step: result.timeStep };
}
