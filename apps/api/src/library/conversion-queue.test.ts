import { setImmediate as settled } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureLog } from '../../test-support/log-capture.ts';
import type { Log } from '../log.ts';
import {
  type ConversionJob,
  type ConversionQueue,
  createConversionQueue,
  type Place,
  waitingLimit,
} from './conversion-queue.ts';

/** A job the test ends by hand, the signal it was given, and whether it has started. */
type HeldJob = {
  readonly job: ConversionJob;
  started(): boolean;
  signal(): AbortSignal | undefined;
  finish(): void;
  fail(reason: unknown): void;
};

function heldJob(): HeldJob {
  let given: AbortSignal | undefined;
  let finish = () => {};
  let fail: (reason: unknown) => void = () => {};
  return {
    job: (signal) => {
      given = signal;
      return new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
    },
    started: () => given !== undefined,
    signal: () => given,
    finish: () => finish(),
    fail: (reason) => fail(reason),
  };
}

/** Lets every promise that can settle now settle, the queue's own steps included. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) {
    await settled();
  }
}

/** Whether `promise` has settled, read after `settle()`. */
function watch(promise: Promise<unknown>): () => boolean {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  return () => done;
}

function queue(log: Log = captureLog().log): ConversionQueue {
  return createConversionQueue({ log });
}

function reserved(conversions: ConversionQueue): Place {
  const place = conversions.reserve();
  if (place === undefined) {
    throw new Error('expected a place');
  }
  return place;
}

// A job that fails must leave no rejection unhandled: in the server's process one ends it.
const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};

beforeEach(() => {
  unhandled.length = 0;
  process.on('unhandledRejection', recordUnhandled);
});

afterEach(() => {
  process.off('unhandledRejection', recordUnhandled);
});

describe('createConversionQueue — order', () => {
  it('runs one job at a time, in the order the places were reserved, whatever order they were started in', async () => {
    const conversions = queue();
    const places = [reserved(conversions), reserved(conversions), reserved(conversions)];
    const [first, second, third] = [heldJob(), heldJob(), heldJob()];

    places[2]?.start(third.job);
    places[1]?.start(second.job);
    await settle();

    // The first place is still only reserved, so nothing behind it runs.
    expect([first.started(), second.started(), third.started()]).toEqual([false, false, false]);

    places[0]?.start(first.job);
    await settle();
    expect([first.started(), second.started(), third.started()]).toEqual([true, false, false]);

    first.finish();
    await settle();
    expect([second.started(), third.started()]).toEqual([true, false]);

    second.finish();
    await settle();
    expect(third.started()).toBe(true);
  });

  it('starts the job of the next place when an earlier place is released unused', async () => {
    const conversions = queue();
    const earlier = reserved(conversions);
    const later = reserved(conversions);
    const job = heldJob();

    later.start(job.job);
    await settle();
    expect(job.started()).toBe(false);

    earlier.release();
    await settle();
    expect(job.started()).toBe(true);
  });

  it('gives each job a signal of its own that has not been aborted', async () => {
    const conversions = queue();
    const [first, second] = [heldJob(), heldJob()];
    reserved(conversions).start(first.job);
    reserved(conversions).start(second.job);
    await settle();
    first.finish();
    await settle();

    expect(first.signal()).toBeInstanceOf(AbortSignal);
    expect(second.signal()).toBeInstanceOf(AbortSignal);
    expect(second.signal()).not.toBe(first.signal());
    expect([first.signal()?.aborted, second.signal()?.aborted]).toEqual([false, false]);
  });
});

describe('createConversionQueue — places', () => {
  it(`lets ${waitingLimit} places wait beside a running job and refuses the next`, async () => {
    const conversions = queue();
    const running = heldJob();
    reserved(conversions).start(running.job);
    await settle();
    expect(running.started()).toBe(true);
    expect(conversions.waiting()).toBe(0);

    // Reserved places and places with a job waiting both count.
    reserved(conversions).start(heldJob().job);
    reserved(conversions).start(heldJob().job);
    for (let index = 2; index < waitingLimit; index += 1) {
      reserved(conversions);
    }

    expect(waitingLimit).toBe(5);
    expect(conversions.waiting()).toBe(5);
    expect(conversions.reserve()).toBeUndefined();
    expect(conversions.waiting()).toBe(5);
  });

  it('frees a place when a waiting job starts to run', async () => {
    const conversions = queue();
    const first = heldJob();
    const places = Array.from({ length: waitingLimit }, () => reserved(conversions));
    expect(conversions.reserve()).toBeUndefined();

    places[0]?.start(first.job);
    await settle();

    expect(first.started()).toBe(true);
    expect(conversions.waiting()).toBe(4);
    expect(conversions.reserve()).toBeDefined();
  });

  it('makes a released place reusable, once', () => {
    const conversions = queue();
    const places = Array.from({ length: waitingLimit }, () => reserved(conversions));

    places[0]?.release();
    places[0]?.release();

    expect(conversions.waiting()).toBe(4);
    expect(conversions.reserve()).toBeDefined();
    expect(conversions.reserve()).toBeUndefined();
  });

  it('ignores a release of a place that was given its job, and runs that job', async () => {
    const conversions = queue();
    const blocker = heldJob();
    const job = heldJob();
    reserved(conversions).start(blocker.job);
    const place = reserved(conversions);
    place.start(job.job);

    place.release();
    expect(conversions.waiting()).toBe(1);

    await settle();
    expect(job.started()).toBe(false);
    blocker.finish();
    await settle();
    expect(job.started()).toBe(true);
  });

  it('takes one job per place: a second start, or a start after a release, is refused and never runs', async () => {
    const conversions = queue();
    const place = reserved(conversions);
    const released = reserved(conversions);
    const [first, second, late] = [heldJob(), heldJob(), heldJob()];

    expect(place.start(first.job)).toBe(true);
    expect(place.start(second.job)).toBe(false);
    released.release();
    expect(released.start(late.job)).toBe(false);
    await settle();
    first.finish();
    await settle();

    expect([first.started(), second.started(), late.started()]).toEqual([true, false, false]);
    expect(conversions.waiting()).toBe(0);
  });
});

describe('createConversionQueue — a job that fails', () => {
  const marker = 'marker-conversion-failure-7e2a';

  class MarkerCarryingError extends Error {}

  it.each<[string, (held: HeldJob) => ConversionJob, string]>([
    [
      'throws before it returns a promise',
      () => () => {
        throw new MarkerCarryingError(marker);
      },
      'MarkerCarryingError',
    ],
    [
      'rejects with an error',
      (held) => (signal) => {
        const running = held.job(signal);
        held.fail(new TypeError(marker));
        return running;
      },
      'TypeError',
    ],
    [
      'rejects with a value that is not an error',
      (held) => (signal) => {
        const running = held.job(signal);
        held.fail(marker);
        return running;
      },
      'string',
    ],
  ])(
    'is logged by its class alone when it %s, and the next job still runs',
    async (_how, failing, error) => {
      const capture = captureLog();
      const conversions = queue(capture.log);
      const next = heldJob();

      reserved(conversions).start(failing(heldJob()));
      reserved(conversions).start(next.job);
      await settle();

      expect(capture.entries).toEqual([{ event: 'conversion job failed', error }]);
      expect(JSON.stringify(capture.entries)).not.toContain(marker);
      expect(next.started()).toBe(true);
      expect(unhandled).toEqual([]);
    },
  );

  it('is logged as unknown when what it throws fails on being asked its class, and the next job still runs', async () => {
    const capture = captureLog();
    const conversions = queue(capture.log);
    const next = heldJob();
    // An error whose constructor is gone: reading its class throws.
    const classless = Object.assign(new Error(marker), { constructor: undefined });

    reserved(conversions).start(() => Promise.reject(classless));
    reserved(conversions).start(next.job);
    await settle();

    expect(capture.entries).toEqual([{ event: 'conversion job failed', error: 'unknown' }]);
    expect(next.started()).toBe(true);
    expect(unhandled).toEqual([]);
  });

  it('leaves no rejection unhandled when the log it is reported to fails too', async () => {
    const conversions = queue(() => {
      throw new Error('the log fails');
    });
    const next = heldJob();

    reserved(conversions).start(async () => {
      throw new Error(marker);
    });
    reserved(conversions).start(next.job);
    await settle();

    expect(next.started()).toBe(true);
    expect(unhandled).toEqual([]);
  });

  it('logs nothing for a job that ends normally', async () => {
    const capture = captureLog();
    const conversions = queue(capture.log);
    const job = heldJob();
    reserved(conversions).start(job.job);
    await settle();
    job.finish();
    await settle();

    expect(capture.entries).toEqual([]);
  });
});

describe('createConversionQueue — stop', () => {
  it('aborts the running job’s signal, forgets the waiting jobs, and resolves once the running job has ended', async () => {
    const conversions = queue();
    const running = heldJob();
    const waitingJob = heldJob();
    reserved(conversions).start(running.job);
    reserved(conversions).start(waitingJob.job);
    const unused = reserved(conversions);
    await settle();
    expect(running.signal()?.aborted).toBe(false);

    const stopped = watch(conversions.stop());
    await settle();

    expect(running.signal()?.aborted).toBe(true);
    expect(conversions.waiting()).toBe(0);
    // The running job has not ended yet, so the stop has not either.
    expect(stopped()).toBe(false);

    running.finish();
    await settle();

    expect(stopped()).toBe(true);
    expect(waitingJob.started()).toBe(false);
    // A place reserved before the stop takes no job after it.
    const late = heldJob();
    expect(unused.start(late.job)).toBe(false);
    await settle();
    expect(late.started()).toBe(false);
  });

  it('resolves when the running job ends by failing, and logs that failure', async () => {
    const capture = captureLog();
    const conversions = queue(capture.log);
    const running = heldJob();
    reserved(conversions).start(running.job);
    await settle();

    const stopped = watch(conversions.stop());
    running.fail(new RangeError('cancelled'));
    await settle();

    expect(stopped()).toBe(true);
    expect(capture.entries).toEqual([{ event: 'conversion job failed', error: 'RangeError' }]);
    expect(unhandled).toEqual([]);
  });

  it('takes no more work after a stop', async () => {
    const conversions = queue();
    await conversions.stop();

    expect(conversions.reserve()).toBeUndefined();
    expect(conversions.waiting()).toBe(0);
  });

  it('resolves at once when no job runs, forgetting places that wait', async () => {
    const conversions = queue();
    const head = reserved(conversions);
    const behind = reserved(conversions);
    const job = heldJob();
    behind.start(job.job);

    const stopped = watch(conversions.stop());
    await settle();

    expect(stopped()).toBe(true);
    expect(conversions.waiting()).toBe(0);
    head.release();
    await settle();
    expect(job.started()).toBe(false);
  });

  it('hands a job started just before the stop an aborted signal, and waits for it', async () => {
    const conversions = queue();
    const job = heldJob();
    reserved(conversions).start(job.job);

    const stopped = watch(conversions.stop());
    await settle();

    expect(job.started()).toBe(true);
    expect(job.signal()?.aborted).toBe(true);
    expect(stopped()).toBe(false);

    job.finish();
    await settle();
    expect(stopped()).toBe(true);
  });

  it('lets every caller that stops wait for the same running job', async () => {
    const conversions = queue();
    const job = heldJob();
    reserved(conversions).start(job.job);
    await settle();

    const first = watch(conversions.stop());
    const second = watch(conversions.stop());
    await settle();
    expect([first(), second()]).toEqual([false, false]);

    job.finish();
    await settle();
    expect([first(), second()]).toEqual([true, true]);
  });
});
