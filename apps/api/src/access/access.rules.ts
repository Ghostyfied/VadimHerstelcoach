const freshFor = 15 * 60_000;

/**
 * Whether an authenticator code accepted on the session at `secondStepAt` is still fresh at `now`:
 * no more than 15 minutes ago. Never when no code was accepted on it.
 */
export function isFresh(secondStepAt: Date | null, now: Date): boolean {
  return secondStepAt !== null && now.getTime() - secondStepAt.getTime() <= freshFor;
}

const canonicalId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Whether `text` is an id in the one form the database gives it: a UUID in lower case, with its
 * hyphens. Any other text, another spelling of an id included, is no id; and neither is a value
 * that is no text, such as a list that holds one id.
 */
export function isAccountId(text: unknown): boolean {
  return typeof text === 'string' && canonicalId.test(text);
}
