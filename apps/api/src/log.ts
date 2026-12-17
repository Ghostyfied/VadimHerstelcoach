export type LogEntry = Readonly<Record<string, string | number>>;

export type Log = (entry: LogEntry) => void;

/**
 * What an error may leave in a log line: its class, never its message. A database error's
 * message carries the statement and its values.
 */
export function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

// A code as PostgreSQL and Node.js give one (`23505`, `ECONNREFUSED`): short, and of capitals,
// digits and underscores only, so that nothing written by a person can pass as one.
const shortCode = /^[A-Z0-9_]{1,40}$/;

/** The short code `value` carries as its `code`, if it carries one. */
export function errorCode(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('code' in value)) {
    return undefined;
  }
  return typeof value.code === 'string' && shortCode.test(value.code) ? value.code : undefined;
}

/**
 * What a log line keeps of an error: its class as `error`, and its short code as `code` — its own,
 * or that of the error it wraps — when it carries one.
 */
export function errorFields(error: unknown): { readonly error: string; readonly code?: string } {
  const code = errorCode(error) ?? (error instanceof Error ? errorCode(error.cause) : undefined);
  return code === undefined ? { error: errorClass(error) } : { error: errorClass(error), code };
}

export const writeLog: Log = (entry) => {
  process.stdout.write(`${JSON.stringify(entry)}\n`);
};
