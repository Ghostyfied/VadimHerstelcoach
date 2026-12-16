import { type ErrorCode, errorEnvelopeSchema } from '@herstelcoach/shared';

/** The codes a failed request is shown by: the API's own, and `unreachable` when no answer came. */
export type ApiErrorCode = ErrorCode | 'unreachable';

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode) {
    super(`The API request failed with the code ${code}`);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** What `apiRequest` needs of a shared Zod schema. */
interface ResponseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Statuses outside 200–299 whose body the API sends in the same schema as a success. */
  schemaStatuses?: readonly number[];
}

async function bodyOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/**
 * How long a request may take before the app gives it up. It is longer than the server's slowest
 * honest answer: a route that stores an invitation and then sends its email is bound by the
 * database's limit on a statement (some 10 seconds) and then by the mailer's limit on a whole send
 * (30 seconds, `apps/api/src/mail/mailer.ts`), and answers `emailSent: false` at that limit. A
 * request given up earlier would hide that answer behind `unreachable`.
 */
export const requestTimeLimitMs = 60_000;

/** The code to show for what a request threw: an `ApiError`'s own, `unexpected` for anything else. */
export function apiErrorCodeOf(error: unknown): ApiErrorCode {
  return error instanceof ApiError ? error.code : 'unexpected';
}

/**
 * Requests `/api` + `path` on the app's own origin and returns the body parsed with `schema`; with
 * `null` as the schema, a success without a body — a 202 or a 204 — resolves with nothing.
 * Throws an `ApiError` with the error envelope's code, with `unexpected` for an answer that is not
 * the API's, and with `unreachable` when no answer came — also when none came, whole, within
 * `requestTimeLimitMs`: the request is given up then, so that nothing waits on it for ever.
 */
export async function apiRequest(
  schema: null,
  path: string,
  options?: ApiRequestOptions,
): Promise<void>;
export async function apiRequest<T>(
  schema: ResponseSchema<T>,
  path: string,
  options?: ApiRequestOptions,
): Promise<T>;
export async function apiRequest<T>(
  schema: ResponseSchema<T> | null,
  path: string,
  options: ApiRequestOptions = {},
): Promise<T | undefined> {
  // The whole request, the reading of its body included, is given up when the time limit passes.
  // One function and no second one around it: an answer reaches the caller no turn later than
  // it would without the limit.
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), requestTimeLimitMs);
  try {
    const method = options.method ?? 'GET';
    let response: Response;
    try {
      response = await fetch(`/api${path}`, {
        method,
        headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: limit.signal,
      });
    } catch {
      throw new ApiError('unreachable');
    }

    if (schema === null && (response.status === 202 || response.status === 204)) {
      return undefined;
    }
    const body = await bodyOf(response);
    if (limit.signal.aborted) {
      throw new ApiError('unreachable');
    }
    if (response.ok || options.schemaStatuses?.includes(response.status)) {
      const parsed = schema?.safeParse(body);
      if (parsed?.success) {
        return parsed.data;
      }
      throw new ApiError('unexpected');
    }
    const envelope = errorEnvelopeSchema.safeParse(body);
    throw new ApiError(envelope.success ? envelope.data.error.code : 'unexpected');
  } finally {
    clearTimeout(timer);
  }
}
