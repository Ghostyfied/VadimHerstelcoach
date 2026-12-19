import type { ClientTrajectory, TodayView } from '@herstelcoach/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  errorOf,
  fakeApi,
  noAnswer,
  requestsTo,
  runningTrajectory,
  todayAnswer,
} from '../../../test-support/fake-api.ts';
import { ApiError, apiErrorCodeOf } from '../../api/api-client.ts';
import { savedWhileRunning } from './trajectory-gate.ts';

/** The client's today with `trajectory`, as the gate reads it again after a conflict. */
function todayWith(trajectory: ClientTrajectory): TodayView {
  return {
    date: '2026-12-18',
    weekday: 5,
    schema: null,
    nextTrainingDate: null,
    updates: [],
    trajectory,
  };
}

/** A save the server refused with `error`. */
function refused(error: Error): () => Promise<unknown> {
  return () => Promise.reject(error);
}

/** What `promise` was rejected with. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('The promise was not rejected.');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('savedWhileRunning', () => {
  it('answers true for a save that succeeds, and reads nothing more', async () => {
    const fake = fakeApi();

    await expect(savedWhileRunning(() => Promise.resolve('stored'))).resolves.toBe(true);
    expect(requestsTo(fake)).toEqual([]);
  });

  it.each(['invalid_input', 'not_found', 'unreachable', 'not_signed_in'] as const)(
    'throws a refusal %s on as it came, without reading today',
    async (code) => {
      const fake = fakeApi();
      const refusal = new ApiError(code);

      expect(await rejectionOf(savedWhileRunning(refused(refusal)))).toBe(refusal);
      expect(requestsTo(fake)).toEqual([]);
    },
  );

  it('throws the conflict on when today says the trajectory runs', async () => {
    const fake = fakeApi(todayAnswer(todayWith(runningTrajectory)));
    const conflict = new ApiError('conflict');

    expect(await rejectionOf(savedWhileRunning(refused(conflict)))).toBe(conflict);
    expect(requestsTo(fake)).toEqual([{ method: 'GET', path: '/api/me/today', body: undefined }]);
  });

  it.each([
    ['planned', { state: 'planned', startDate: '2027-01-04', endDate: '2027-03-28' }],
    [
      'ended',
      { state: 'ended', startDate: '2026-09-07', endDate: '2026-12-27', endedOn: '2026-12-17' },
    ],
    ['none', { state: 'none' }],
  ] as const)(
    'answers false on a conflict when today says the trajectory is %s',
    async (_, trajectory) => {
      fakeApi(todayAnswer(todayWith(trajectory)));

      await expect(savedWhileRunning(refused(new ApiError('conflict')))).resolves.toBe(false);
    },
  );

  it.each([
    ['no answer came', noAnswer],
    ['the server failed', errorOf('unexpected')],
    ['the session is over', errorOf('not_signed_in')],
  ] as const)('throws the conflict on when today cannot be read because %s', async (_, failure) => {
    fakeApi(failure);
    const conflict = new ApiError('conflict');

    const thrown = await rejectionOf(savedWhileRunning(refused(conflict)));

    expect(thrown).toBe(conflict);
    expect(apiErrorCodeOf(thrown)).toBe('conflict');
  });
});
