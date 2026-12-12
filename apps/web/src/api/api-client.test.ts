import { errorCodes, healthResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import {
  errorAnswer,
  fakeApi,
  healthAnswer,
  malformedAnswer,
  noAnswer,
  noContentAnswer,
} from '../../test-support/fake-api.ts';
import { ApiError, apiErrorCodeOf, apiRequest } from './api-client.ts';

async function failureOf(request: Promise<unknown>): Promise<ApiError> {
  try {
    await request;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('The request did not fail');
}

function requestOf(fake: ReturnType<typeof fakeApi>, index = 0) {
  const [input, init] = fake.mock.calls[index] ?? [];
  return { input, method: init?.method ?? 'GET', headers: new Headers(init?.headers), init };
}

const leakedMessage = 'A developer message that must never reach the screen';

describe('apiRequest', () => {
  it('asks the same origin under /api and returns the body parsed with the schema for a success', async () => {
    const fake = fakeApi(healthAnswer(200, { database: 'reachable' }));

    const body = await apiRequest(healthResponseSchema, '/health');

    expect(body).toEqual({ database: 'reachable' });
    expect(requestOf(fake).input).toBe('/api/health');
    expect(requestOf(fake).method).toBe('GET');
  });

  it('returns the body parsed with the schema for a status the caller named', async () => {
    fakeApi(healthAnswer(503, { database: 'unreachable' }));

    const body = await apiRequest(healthResponseSchema, '/health', { schemaStatuses: [503] });

    expect(body).toEqual({ database: 'unreachable' });
  });

  it('does not parse a status the caller did not name with the schema', async () => {
    fakeApi(healthAnswer(503, { database: 'unreachable' }));

    expect((await failureOf(apiRequest(healthResponseSchema, '/health'))).code).toBe('unexpected');
  });

  it('sends the JSON content type and the body as JSON on a POST with a body', async () => {
    const fake = fakeApi(healthAnswer(200, { database: 'reachable' }));

    await apiRequest(healthResponseSchema, '/things', { method: 'POST', body: { name: 'a' } });

    const request = requestOf(fake);
    expect(request.input).toBe('/api/things');
    expect(request.method).toBe('POST');
    expect(request.headers.get('Content-Type')).toBe('application/json');
    expect(request.init?.body).toBe('{"name":"a"}');
  });

  it('sends the JSON content type on a POST without a body', async () => {
    const fake = fakeApi(healthAnswer(200, { database: 'reachable' }));

    await apiRequest(healthResponseSchema, '/things', { method: 'POST' });

    const request = requestOf(fake);
    expect(request.method).toBe('POST');
    expect(request.headers.get('Content-Type')).toBe('application/json');
    expect(request.init?.body).toBeUndefined();
  });

  it('sends no content type on a GET', async () => {
    const fake = fakeApi(healthAnswer(200, { database: 'reachable' }));

    await apiRequest(healthResponseSchema, '/health', { method: 'GET' });

    expect(requestOf(fake).headers.has('Content-Type')).toBe(false);
  });

  it.each(errorCodes)('throws an ApiError with the envelope’s code %s', async (code) => {
    fakeApi(errorAnswer(400, { error: { code, message: leakedMessage } }));

    const failure = await failureOf(apiRequest(healthResponseSchema, '/health'));

    expect(failure.code).toBe(code);
    expect(failure.message).not.toContain(leakedMessage);
  });

  it('takes a body that fails the schema, for a status the caller named, as unexpected', async () => {
    fakeApi(errorAnswer(503, { error: { code: 'not_found', message: leakedMessage } }));

    const failure = await failureOf(
      apiRequest(healthResponseSchema, '/health', { schemaStatuses: [503] }),
    );

    expect(failure.code).toBe('unexpected');
  });

  // Each body below is deliberately malformed: it is what the API never sends.
  it.each([
    ['an error body that is not the shared shape', malformedAnswer(400, '{"error":"no"}')],
    [
      'an error body with an unknown code',
      malformedAnswer(409, `{"error":{"code":"teapot","message":"${leakedMessage}"}}`),
    ],
    [
      'an error body that is not JSON',
      malformedAnswer(502, '<html>Bad gateway</html>', 'text/html'),
    ],
    ['a success body that fails the schema', malformedAnswer(200, '{"database":"maybe"}')],
    ['a success body that is not JSON', malformedAnswer(200, 'reachable', 'text/plain')],
  ])('throws an ApiError with unexpected for %s', async (_, answer) => {
    fakeApi(answer);

    const failure = await failureOf(apiRequest(healthResponseSchema, '/health'));

    expect(failure.code).toBe('unexpected');
    expect(failure.message).not.toContain(leakedMessage);
  });

  it('throws an ApiError with unreachable when the request itself fails', async () => {
    fakeApi(noAnswer);

    expect((await failureOf(apiRequest(healthResponseSchema, '/health'))).code).toBe('unreachable');
  });

  it.each([202, 204] as const)(
    'takes null as the schema for a %s, and resolves with nothing',
    async (status) => {
      const fake = fakeApi(noContentAnswer(status));

      await expect(apiRequest(null, '/auth/sign-out', { method: 'POST' })).resolves.toBeUndefined();

      expect(requestOf(fake).input).toBe('/api/auth/sign-out');
      expect(requestOf(fake).method).toBe('POST');
    },
  );

  it('takes a 200 with a body as unexpected when the caller named no schema', async () => {
    fakeApi(healthAnswer(200, { database: 'reachable' }));

    expect((await failureOf(apiRequest(null, '/auth/sign-out', { method: 'POST' }))).code).toBe(
      'unexpected',
    );
  });

  it('throws the envelope’s code when the caller named no schema', async () => {
    fakeApi(errorAnswer(401, { error: { code: 'not_signed_in', message: leakedMessage } }));

    const failure = await failureOf(apiRequest(null, '/auth/sign-out', { method: 'POST' }));

    expect(failure.code).toBe('not_signed_in');
    expect(failure.message).not.toContain(leakedMessage);
  });
});

describe('apiErrorCodeOf', () => {
  it('gives an ApiError’s code', () => {
    expect(apiErrorCodeOf(new ApiError('too_many_attempts'))).toBe('too_many_attempts');
  });

  it('gives unexpected for anything else that was thrown', () => {
    expect(apiErrorCodeOf(new Error(leakedMessage))).toBe('unexpected');
    expect(apiErrorCodeOf('a string')).toBe('unexpected');
  });
});
