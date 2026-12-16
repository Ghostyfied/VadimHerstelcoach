import { passwordLengthOf } from '@herstelcoach/shared';

export type NewPasswordCheck = 'ok' | 'too_short' | 'too_long' | 'too_common' | 'not_well_formed';

/**
 * The form of a password that is hashed, verified and compared with the common-password list:
 * NFKC, so that the same password typed as a letter and an accent, or in full-width letters, is
 * one password. Undefined for a text holding a lone surrogate, which the hash would otherwise take
 * as the replacement character, so that two different texts would hash alike.
 */
export function passwordForm(text: string): string | undefined {
  return text.isWellFormed() ? text.normalize('NFKC') : undefined;
}

/**
 * Whether `text` may become a password. Its length is judged by the shared rule, on the text as
 * given; `commonSet` holds lower-cased entries, compared with the password's form, lower-cased.
 */
export function checkNewPassword(text: string, commonSet: ReadonlySet<string>): NewPasswordCheck {
  const form = passwordForm(text);
  if (form === undefined) {
    return 'not_well_formed';
  }
  const length = passwordLengthOf(text);
  if (length !== 'ok') {
    return length;
  }
  return commonSet.has(form.toLowerCase()) ? 'too_common' : 'ok';
}
