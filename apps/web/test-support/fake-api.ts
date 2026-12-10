import {
  type ErrorEnvelope,
  errorEnvelopeSchema,
  type HealthResponse,
  healthResponseSchema,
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
