// A fake of this project's own API, not of an external one. Its contract source is the shared
// schemas of `packages/shared` and the routes files that answer with them, `apps/api/src/**/*.routes.ts`:
// every answer below that has a body is parsed with the schema its route answers with, so a fake
// cannot drift from the contract.
import {
  type ErrorCode,
  type ErrorEnvelope,
  errorEnvelopeSchema,
  type HealthResponse,
  healthResponseSchema,
  type MeResponse,
  meResponseSchema,
  type SecondStepResponse,
  type SessionResponse,
  type SignInResponse,
  secondStepResponseSchema,
  sessionResponseSchema,
  signInResponseSchema,
} from '@herstelcoach/shared';
import { type Mock, vi } from 'vitest';

/** One answer of the fake API: a response, or a request that fails before any response came. */
export type Answer = () => Promise<Response>;

function jsonAnswer(status: number, body: unknown): Answer {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
}

/** A health answer; the body is parsed with the shared health schema first. */
export function healthAnswer(status: 200 | 503, body: HealthResponse): Answer {
  return jsonAnswer(status, healthResponseSchema.parse(body));
}

/** An error answer; the body is parsed with the shared schema of the one error shape first. */
export function errorAnswer(status: number, body: ErrorEnvelope): Answer {
  return jsonAnswer(status, errorEnvelopeSchema.parse(body));
}

/** The status the server answers each error code with (`statusOf` in `apps/api/src/errors.ts`). */
const errorStatuses: Readonly<Record<ErrorCode, number>> = {
  not_signed_in: 401,
  not_found: 404,
  not_allowed: 403,
  invalid_input: 400,
  conflict: 409,
  sign_in_failed: 401,
  too_many_attempts: 429,
  link_invalid: 400,
  email_unavailable: 409,
  second_step_required: 403,
  code_not_accepted: 400,
  current_password_wrong: 400,
  password_too_common: 400,
  unexpected: 500,
};

/** The error answer the server gives for `code`, with its status and a developer's message. */
export function errorOf(code: ErrorCode, message = 'A message for developers only'): Answer {
  return errorAnswer(errorStatuses[code], { error: { code, message } });
}

/** `GET /api/auth/session` without a usable session: 401 `not_signed_in`. */
export const signedOutAnswer: Answer = errorOf('not_signed_in');

/** `GET /api/auth/session`, parsed with `sessionResponseSchema`. */
export function sessionAnswer(body: SessionResponse): Answer {
  return jsonAnswer(200, sessionResponseSchema.parse(body));
}

/** `GET /api/me`, parsed with `meResponseSchema`. */
export function meAnswer(body: MeResponse): Answer {
  return jsonAnswer(200, meResponseSchema.parse(body));
}

/** `POST /api/auth/sign-in`, parsed with `signInResponseSchema`. */
export function signInAnswer(body: SignInResponse): Answer {
  return jsonAnswer(200, signInResponseSchema.parse(body));
}

/** `POST /api/auth/second-step`, parsed with `secondStepResponseSchema`. */
export function secondStepAnswer(body: SecondStepResponse): Answer {
  return jsonAnswer(200, secondStepResponseSchema.parse(body));
}

/** A success without a body — `POST /api/auth/sign-out` answers 204, a reset request 202. */
export function noContentAnswer(status: 202 | 204): Answer {
  return async () => new Response(null, { status });
}

/**
 * A deliberately malformed answer, for the cases where the web app must see that a body is not
 * what the API sends. Nothing is parsed with a shared schema here, on purpose.
 */
export function malformedAnswer(
  status: number,
  body: string,
  contentType = 'application/json',
): Answer {
  return async () => new Response(body, { status, headers: { 'Content-Type': contentType } });
}

/** A request that fails before any response came, as `fetch` reports a network failure. */
export const noAnswer: Answer = () => Promise.reject(new TypeError('Failed to fetch'));

/** A request that is never answered. */
export const pendingAnswer: Answer = () => new Promise<Response>(() => {});

/**
 * Answers the web app's requests at the HTTP boundary, one answer per request in the given order;
 * a request beyond them is refused, and the test sees it in the calls of the returned mock.
 */
export function fakeApi(...answers: Answer[]): Mock<typeof fetch> {
  const fake = vi.fn<typeof fetch>(() =>
    Promise.reject(new Error('The fake API has no answer for this request')),
  );
  for (const answer of answers) {
    fake.mockImplementationOnce(answer);
  }
  vi.stubGlobal('fetch', fake);
  return fake;
}

/** Each request the fake was sent, in order: its method, its address and its body as sent. */
export function requestsTo(fake: Mock<typeof fetch>): Array<{
  method: string;
  path: string;
  body: unknown;
}> {
  return fake.mock.calls.map(([input, init]) => ({
    method: init?.method ?? 'GET',
    path: String(input),
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
  }));
}
