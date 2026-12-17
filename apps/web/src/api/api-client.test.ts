import { errorCodes, healthResponseSchema } from '@herstelcoach/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  errorAnswer,
  fakeApi,
  fakeUploads,
  healthAnswer,
  malformedAnswer,
  noAnswer,
  noContentAnswer,
  pendingAnswer,
  type SentUpload,
  stalledBodyAnswer,
  stalledBodyAnswerOf,
  uploadNotFaked,
} from '../../test-support/fake-api.ts';
import {
  ApiError,
  apiErrorCodeOf,
  apiRequest,
  apiUpload,
  requestTimeLimitMs,
} from './api-client.ts';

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

describe('apiRequest, the time a request may take', () => {
  // Only the two timers the limit is made of are faked; everything else runs as it does.
  function fakeTimers() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  }

  /** What became of a request so far, without waiting for it. */
  function outcomeOf(request: Promise<unknown>) {
    const outcome: { settled: boolean; failure?: unknown } = { settled: false };
    request.then(
      () => {
        outcome.settled = true;
      },
      (failure: unknown) => {
        outcome.settled = true;
        outcome.failure = failure;
      },
    );
    return outcome;
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  // Longer than the server's slowest honest answer: a statement's limit and then the mailer's
  // 30 seconds for a whole send (`apps/api/src/mail/mailer.ts`).
  it('is 60 seconds', () => {
    expect(requestTimeLimitMs).toBe(60_000);
  });

  it('fails as unreachable when no answer came within the limit, and not before', async () => {
    fakeTimers();
    const fake = fakeApi(pendingAnswer);
    const outcome = outcomeOf(apiRequest(healthResponseSchema, '/health'));

    await vi.advanceTimersByTimeAsync(requestTimeLimitMs - 1);
    expect(outcome.settled).toBe(false);
    expect(requestOf(fake).init?.signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    expect(outcome.failure).toBeInstanceOf(ApiError);
    expect(apiErrorCodeOf(outcome.failure)).toBe('unreachable');
    expect(requestOf(fake).init?.signal?.aborted).toBe(true);
  });

  it('fails as unreachable when a body stopped arriving and the limit passed', async () => {
    fakeTimers();
    fakeApi(stalledBodyAnswer);
    const outcome = outcomeOf(apiRequest(healthResponseSchema, '/health'));

    await vi.advanceTimersByTimeAsync(requestTimeLimitMs - 1);
    expect(outcome.settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    expect(apiErrorCodeOf(outcome.failure)).toBe('unreachable');
  });

  // A 204 cannot carry a body at all (the Fetch Standard's null body status), so a 202 stands here.
  it('resolves a 202 at once, without reading its body, when the caller named no schema', async () => {
    fakeTimers();
    fakeApi(stalledBodyAnswerOf(202));
    const outcome = outcomeOf(apiRequest(null, '/auth/password-reset', { method: 'POST' }));

    await vi.advanceTimersByTimeAsync(0);

    expect(outcome).toEqual({ settled: true });
  });

  it.each([
    ['a success', healthAnswer(200, { database: 'reachable' }), undefined],
    [
      'an error',
      errorAnswer(409, { error: { code: 'conflict', message: leakedMessage } }),
      'conflict',
    ],
    ['a request that itself fails', noAnswer, 'unreachable'],
  ] as const)('leaves %s as it is, and gives the request up no later', async (_, answer, code) => {
    fakeTimers();
    const fake = fakeApi(answer);

    const request = apiRequest(healthResponseSchema, '/health');
    if (code === undefined) {
      await expect(request).resolves.toEqual({ database: 'reachable' });
    } else {
      expect((await failureOf(request)).code).toBe(code);
    }

    // Its timer is gone with the answer: nothing is left to give the request up later.
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(requestTimeLimitMs * 2);
    expect(requestOf(fake).init?.signal?.aborted).toBe(false);
  });
});

describe('apiUpload', () => {
  const video = new File(['eight by'], 'squat.mov', { type: 'video/quicktime' });
  const path = '/exercises/one/video-upload';

  function onlyUpload(uploads: SentUpload[]): SentUpload {
    expect(uploads).toHaveLength(1);
    return uploads[0] as SentUpload;
  }

  it('sends the file as the body of a PUT to the same origin under /api, and resolves with nothing on a 202', async () => {
    const uploads = fakeUploads(noContentAnswer(202));

    await expect(apiUpload(path, video, () => {})).resolves.toBeUndefined();

    const upload = onlyUpload(uploads);
    expect(upload.method).toBe('PUT');
    expect(upload.path).toBe('/api/exercises/one/video-upload');
    expect(upload.body).toBe(video);
  });

  it.each(['video/quicktime', 'video/mp4', 'video/x-matroska'])(
    'sends the file’s own type %s as the content type',
    async (type) => {
      const uploads = fakeUploads(noContentAnswer(202));

      await apiUpload(path, new File(['x'], 'clip', { type }), () => {});

      expect(onlyUpload(uploads).contentType).toBe(type);
    },
  );

  it.each([
    ['no type', ''],
    ['a type that is not a video', 'image/jpeg'],
    ['a type that only mentions video', 'application/x-video'],
  ])('sends application/octet-stream for a file with %s', async (_, type) => {
    const uploads = fakeUploads(noContentAnswer(202));

    await apiUpload(path, new File(['x'], 'clip', { type }), () => {});

    expect(onlyUpload(uploads).contentType).toBe('application/octet-stream');
  });

  it('reports the share of the file sent so far, from 0 to 1', async () => {
    const uploads = fakeUploads();
    const shares: number[] = [];
    const request = apiUpload(path, video, (share) => shares.push(share));

    const upload = onlyUpload(uploads);
    upload.progress(0);
    upload.progress(2);
    upload.progress(8);
    await upload.end(noContentAnswer(202));
    await request;

    expect(shares).toEqual([0, 0.25, 1]);
  });

  it('reports an empty file as all sent', async () => {
    const uploads = fakeUploads();
    const shares: number[] = [];
    const request = apiUpload(
      path,
      new File([], 'empty.mov', { type: 'video/quicktime' }),
      (share) => shares.push(share),
    );

    const upload = onlyUpload(uploads);
    upload.progress(0);
    await upload.end(noContentAnswer(202));
    await request;

    expect(shares).toEqual([1]);
  });

  it.each(errorCodes)('throws an ApiError with the envelope’s code %s', async (code) => {
    fakeUploads(errorAnswer(409, { error: { code, message: leakedMessage } }));

    const failure = await failureOf(apiUpload(path, video, () => {}));

    expect(failure.code).toBe(code);
    expect(failure.message).not.toContain(leakedMessage);
  });

  // A session that ended while the file travelled is answered once the whole body has arrived.
  it('throws not_signed_in for a 401 that came after progress', async () => {
    const uploads = fakeUploads();
    const request = apiUpload(path, video, () => {});

    const upload = onlyUpload(uploads);
    upload.progress(8);
    await upload.end(
      errorAnswer(401, { error: { code: 'not_signed_in', message: leakedMessage } }),
    );

    expect((await failureOf(request)).code).toBe('not_signed_in');
  });

  // Each answer below is deliberately malformed: it is what the API never sends.
  it.each([
    ['an error body that is not the shared shape', malformedAnswer(400, '{"error":"no"}')],
    [
      'an error body that is not JSON',
      malformedAnswer(502, '<html>Bad gateway</html>', 'text/html'),
    ],
    ['a success with a body', healthAnswer(200, { database: 'reachable' })],
  ])('throws an ApiError with unexpected for %s', async (_, answer) => {
    fakeUploads(answer);

    expect((await failureOf(apiUpload(path, video, () => {}))).code).toBe('unexpected');
  });

  // A server that refuses a large body may close the connection while the body still arrives; the
  // reset that follows can erase its answer before the browser reads it (RFC 9112, section 9.6,
  // "Tear-down"), and the browser reports an upload without one.
  it('throws an ApiError with unreachable when the upload ended without an answer', async () => {
    const uploads = fakeUploads();
    const request = apiUpload(path, video, () => {});

    const upload = onlyUpload(uploads);
    upload.progress(2);
    await upload.end(noAnswer);

    expect((await failureOf(request)).code).toBe('unreachable');
  });

  describe('the time an upload may take', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('is not held to the limit of a request: it waits for its answer, however long', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const uploads = fakeUploads();
      let settled = false;
      const request = apiUpload(path, video, () => {}).finally(() => {
        settled = true;
      });

      // Longer than the server's own limit on a whole request, 30 minutes.
      await vi.advanceTimersByTimeAsync(requestTimeLimitMs * 60);

      const upload = onlyUpload(uploads);
      expect(settled).toBe(false);
      expect(upload.givenUp).toBe(false);

      await upload.end(noContentAnswer(202));
      await expect(request).resolves.toBeUndefined();
    });
  });

  // The setup refuses every upload until a test gives `fakeUploads` its answers.
  it('is refused, and sends nothing, in a test that gave no fakeUploads', async () => {
    await expect(apiUpload(path, video, () => {})).rejects.toThrow(uploadNotFaked);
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
