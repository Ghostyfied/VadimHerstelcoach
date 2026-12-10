import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordLength = 'ok' | 'too_short' | 'too_long';

/**
 * Whether a new password has an allowed length. Counted in Unicode code points, as Zod's `min`
 * and `max` count a text, so that this rule and the schemas below agree on every password: an
 * emoji is one character here, and two for the `minlength` and `maxlength` of a form field.
 */
export function passwordLengthOf(text: string): PasswordLength {
  const length = [...text].length;
  if (length < PASSWORD_MIN_LENGTH) {
    return 'too_short';
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return 'too_long';
  }
  return 'ok';
}

/** A password a person chooses: one of an allowed length. */
export const newPasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** A password a person gives to prove who they are: any text up to the longest allowed. */
export const givenPasswordSchema = z.string().max(PASSWORD_MAX_LENGTH);
