const uniqueViolation = '23505';

/**
 * Whether `error` is the database refusing a row for the unique constraint or index `constraint`:
 * the driver's error itself, or the query builder's error with it as its cause. Every other
 * refusal — another constraint's, a deadlock, a lock not granted — is false, so a caller turns
 * only the one refusal it names into an answer of its own and lets the rest pass. A caller never
 * passes the error's message on: it holds the statement and its values.
 */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  return [error, error instanceof Error ? error.cause : undefined].some(
    (reason) =>
      typeof reason === 'object' &&
      reason !== null &&
      'code' in reason &&
      reason.code === uniqueViolation &&
      'constraint' in reason &&
      reason.constraint === constraint,
  );
}
