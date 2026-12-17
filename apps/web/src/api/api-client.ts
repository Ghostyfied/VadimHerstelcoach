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

/** Whether an answer is a success without a body: a 202 or a 204, for a caller that named no schema. */
function hasNoBody(schema: ResponseSchema<unknown> | null, status: number): boolean {
  return schema === null && (status === 202 || status === 204);
}

/**
 * What an answer of the API comes to, for `apiRequest` and `apiUpload` alike: a success without a
 * body is nothing; a success, or a status in `schemaStatuses`, is its body parsed with `schema`;
 * anything else throws an `ApiError` with the error envelope's code. A body that is not what the
 * API sends throws `unexpected`.
 */
function answerOf<T>(
  schema: ResponseSchema<T> | null,
  status: number,
  body: unknown,
  schemaStatuses?: readonly number[],
): T | undefined {
  if (hasNoBody(schema, status)) {
    return undefined;
  }
  if ((status >= 200 && status <= 299) || schemaStatuses?.includes(status)) {
    const parsed = schema?.safeParse(body);
    if (parsed?.success) {
      return parsed.data;
    }
    throw new ApiError('unexpected');
  }
  const envelope = errorEnvelopeSchema.safeParse(body);
  throw new ApiError(envelope.success ? envelope.data.error.code : 'unexpected');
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

    if (hasNoBody(schema, response.status)) {
      return undefined;
    }
    const body = await bodyOf(response);
    if (limit.signal.aborted) {
      throw new ApiError('unreachable');
    }
    return answerOf(schema, response.status, body, options.schemaStatuses);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The content type an upload of `file` declares: the file's own type when it names a video, and
 * `application/octet-stream` otherwise — what `apiUpload` sends, and what the check route is told.
 */
export function uploadContentTypeOf(file: File): string {
  return file.type.startsWith('video/') ? file.type : 'application/octet-stream';
}

/**
 * Sends `file` as the whole body of a `PUT` to `/api` + `path` on the app's own origin, with the
 * content type `uploadContentTypeOf` gives, and reports to `onProgress` the share of the file sent so far, from 0 to 1 — an empty
 * file is all sent at once, so it reports 1. Resolves
 * with nothing on a 202. Throws an `ApiError` as `apiRequest` does: with the error envelope's code,
 * with `unexpected` for an answer that is not the API's, and with `unreachable` when the upload
 * ended without an answer. It is not given up after `requestTimeLimitMs`: an upload takes as long
 * as the file takes to travel.
 */
export function apiUpload(
  path: string,
  file: File,
  onProgress: (share: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', `/api${path}`);
    request.setRequestHeader('Content-Type', uploadContentTypeOf(file));
    request.upload.addEventListener('progress', (event) => {
      onProgress(file.size === 0 ? 1 : event.loaded / file.size);
    });
    // `loadend` comes for every ending; only an answer gives a status other than 0.
    request.addEventListener('loadend', () => {
      if (request.status === 0) {
        reject(new ApiError('unreachable'));
        return;
      }
      try {
        resolve(answerOf(null, request.status, jsonOf(request.responseText)));
      } catch (error) {
        reject(error);
      }
    });
    request.send(file);
  });
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
