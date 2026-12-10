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
 * Requests `/api` + `path` on the app's own origin and returns the body parsed with `schema`.
 * Throws an `ApiError` with the error envelope's code, with `unexpected` for an answer that is not
 * the API's, and with `unreachable` when no answer came.
 */
export async function apiRequest<T>(
  schema: ResponseSchema<T>,
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError('unreachable');
  }

  const body = await bodyOf(response);
  if (response.ok || options.schemaStatuses?.includes(response.status)) {
    const parsed = schema.safeParse(body);
    if (parsed.success) {
      return parsed.data;
    }
    throw new ApiError('unexpected');
  }
  const envelope = errorEnvelopeSchema.safeParse(body);
  throw new ApiError(envelope.success ? envelope.data.error.code : 'unexpected');
}
