export type CodeKind = 'authenticator' | 'recovery' | 'malformed';

/** The number of wrong answers on a signed-in session that ends it. */
const failedChecksThatEndASession = 5;

const authenticatorCode = /^[0-9]{6}$/;
const recoveryCode = /^[A-Z2-7]{16}$/;

/** The form of a typed recovery code that is hashed: without spaces or hyphens, upper-cased. */
export function recoveryCodeForm(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/** Whether a code typed on the second screen is an authenticator code, a recovery code or neither. */
export function kindOf(input: string): CodeKind {
  if (authenticatorCode.test(input)) {
    return 'authenticator';
  }
  return recoveryCode.test(recoveryCodeForm(input)) ? 'recovery' : 'malformed';
}

/** Whether a signed-in session with `failedChecks` wrong answers has to end. */
export function endsSession(failedChecks: number): boolean {
  return failedChecks >= failedChecksThatEndASession;
}
