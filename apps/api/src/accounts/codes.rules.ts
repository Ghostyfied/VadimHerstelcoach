export type CodeKind = 'authenticator' | 'recovery' | 'malformed';

/** The number of wrong answers on a signed-in session that ends it. */
const failedChecksThatEndASession = 5;

// Longer input is malformed without being read: a code with its separators is far shorter.
const longestTypedCode = 64;

const authenticatorCode = /^[0-9]{6}$/;
const recoveryCode = /^[A-Za-z2-7]{16}$/;

// A code without the spaces and hyphens that apps and people put between its groups.
function withoutSeparators(input: string): string {
  return input.replace(/[\s-]/g, '');
}

/** The form of a typed authenticator code that is checked: without spaces or hyphens. */
export function authenticatorCodeForm(input: string): string {
  return withoutSeparators(input);
}

/**
 * The form of a typed recovery code that is hashed: without spaces or hyphens, the letters a to z
 * upper-cased. No other letter is changed, so none becomes a letter of the alphabet.
 */
export function recoveryCodeForm(input: string): string {
  return withoutSeparators(input).replace(/[a-z]/g, (letter) => letter.toUpperCase());
}

/** Whether a code typed on the second screen is an authenticator code, a recovery code or neither. */
export function kindOf(input: string): CodeKind {
  if (input.length > longestTypedCode) {
    return 'malformed';
  }
  const typed = withoutSeparators(input);
  if (authenticatorCode.test(typed)) {
    return 'authenticator';
  }
  return recoveryCode.test(typed) ? 'recovery' : 'malformed';
}

/** Whether a signed-in session with `failedChecks` wrong answers has to end. */
export function endsSession(failedChecks: number): boolean {
  return failedChecks >= failedChecksThatEndASession;
}
