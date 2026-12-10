import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordLength = 'ok' | 'too_short' | 'too_long';

/**
 * Whether a new password has an allowed length. Counted in UTF-16 code units, as Zod's `min` and
 * `max` and the `minlength` and `maxlength` attributes of a form field count them.
 */
export function passwordLengthOf(text: string): PasswordLength {
  if (text.length < PASSWORD_MIN_LENGTH) {
    return 'too_short';
  }
  if (text.length > PASSWORD_MAX_LENGTH) {
    return 'too_long';
  }
  return 'ok';
}

/** A password a person chooses: one of an allowed length. */
export const newPasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** A password a person gives to prove who they are: any text up to the longest allowed. */
export const givenPasswordSchema = z.string().max(PASSWORD_MAX_LENGTH);
