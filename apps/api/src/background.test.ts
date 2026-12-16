import { setImmediate as settled } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureLog } from '../test-support/log-capture.ts';
import { createBackground, type Job } from './background.ts';
import type { Log } from './log.ts';

/** A job the test ends by hand, and whether it has started. */
type HeldJob = {
  readonly job: Job;
  started(): boolean;
  finish(): void;
  fail(reason: unknown): void;
};

function heldJob(): HeldJob {
  let started = false;
  let finish = () => {};
  let fail: (reason: unknown) => void = () => {};
  return {
    job: () => {
      started = true;
      return new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
    },
    started: () => started,
    finish: () => finish(),
    fail: (reason) => fail(reason),
  };
}

function heldJobs(count: number): HeldJob[] {
  return Array.from({ length: count }, heldJob);
}

/** Lets every promise that can settle now settle, the queue's own steps included. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) {
    await settled();
  }
}

function background(log: Log = captureLog().log) {
  return createBackground({ concurrency: 2, maxQueued: 50, log });
}

/** Whether `promise` has settled, read after `settle()`. */
function watch(promise: Promise<unknown>): () => boolean {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  return () => done;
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

describe('createBackground — limits', () => {
  it('runs at most two jobs at once, and starts the next when one ends', async () => {
    const queue = background();
    const [first, second, third] = heldJobs(3) as [HeldJob, HeldJob, HeldJob];

    for (const held of [first, second, third]) {
      queue.run('password-reset', held.job);
    }
    await settle();

    expect([first.started(), second.started(), third.started()]).toEqual([true, true, false]);

    second.finish();
    await settle();

    expect(third.started()).toBe(true);
  });

  it('holds fifty jobs beyond the two running, and drops and logs each one past that by its kind', async () => {
    const capture = captureLog();
    const queue = background(capture.log);
    const kept = heldJobs(52);
    const dropped = heldJobs(2);

    for (const held of kept) {
      queue.run('password-reset', held.job);
    }
    queue.run('second-step-setup-link', dropped[0]?.job ?? (async () => {}));
    queue.run('password-reset', dropped[1]?.job ?? (async () => {}));

    expect(capture.entries).toEqual([
      { event: 'background job dropped', kind: 'second-step-setup-link' },
      { event: 'background job dropped', kind: 'password-reset' },
    ]);

    // Every kept job runs in turn; a dropped one never does.
    for (let index = 0; index < kept.length; index += 1) {
      await settle();
      expect(kept[index]?.started(), `job ${index + 1}`).toBe(true);
      kept[index]?.finish();
    }
    await settle();
    expect(dropped.map((held) => held.started())).toEqual([false, false]);
  });

  it('takes a new job into a place that a started job left', async () => {
    const capture = captureLog();
    const queue = background(capture.log);
    const kept = heldJobs(52);
    for (const held of kept) {
      queue.run('password-reset', held.job);
    }
    await settle();

    kept[0]?.finish();
    await settle();
    const late = heldJob();
    queue.run('password-reset', late.job);

    expect(capture.entries).toEqual([]);
  });

  it('returns nothing from run, and run does not throw when the log it drops a job to fails', () => {
    const queue = background(() => {
      throw new Error('the log fails');
    });
    for (const held of heldJobs(52)) {
      queue.run('password-reset', held.job);
    }

    expect(queue.run('password-reset', async () => {})).toBeUndefined();
  });
});

describe('createBackground — drain', () => {
  it('resolves at once when nothing is queued or running', async () => {
    const drained = watch(background().drain());

    await settle();

    expect(drained()).toBe(true);
  });

  it('waits for the running and the queued jobs, and resolves when the last has ended', async () => {
    const queue = background();
    const jobs = heldJobs(4);
    for (const held of jobs) {
      queue.run('password-reset', held.job);
    }

    const drained = watch(queue.drain());
    for (const held of jobs.slice(0, 3)) {
      await settle();
      held.finish();
    }
    await settle();

    expect(drained()).toBe(false);
    expect(jobs[3]?.started()).toBe(true);

    jobs[3]?.finish();
    await settle();

    expect(drained()).toBe(true);
  });

  it('accepts a job queued while it waits, and waits for that job too', async () => {
    const queue = background();
    const first = heldJob();
    const late = heldJob();
    queue.run('password-reset', first.job);

    const drained = watch(queue.drain());
    queue.run('password-reset', late.job);
    await settle();
    first.finish();
    await settle();

    expect(late.started()).toBe(true);
    expect(drained()).toBe(false);

    late.finish();
    await settle();

    expect(drained()).toBe(true);
  });

  it('lets every caller that drains wait for the same work', async () => {
    const queue = background();
    const held = heldJob();
    queue.run('password-reset', held.job);

    const first = watch(queue.drain());
    const second = watch(queue.drain());
    await settle();
    expect([first(), second()]).toEqual([false, false]);

    held.finish();
    await settle();

    expect([first(), second()]).toEqual([true, true]);
  });
});

describe('createBackground — a job that fails', () => {
  const marker = 'marker-job-failure-4c1d';

  class MarkerCarryingError extends Error {}

  it.each<[string, (held: HeldJob) => Job, string]>([
    [
      'throws before it returns a promise',
      () => () => {
        throw new MarkerCarryingError(marker);
      },
      'MarkerCarryingError',
    ],
    [
      'rejects with an error',
      (held) => () => {
        const running = held.job();
        held.fail(new TypeError(marker));
        return running;
      },
      'TypeError',
    ],
    [
      'rejects with a value that is not an error',
      (held) => () => {
        const running = held.job();
        held.fail(marker);
        return running;
      },
      'string',
    ],
  ])(
    'is logged by its class alone when it %s, and the next job still runs',
    async (_how, failing, error) => {
      const capture = captureLog();
      const queue = background(capture.log);
      const next = heldJob();

      queue.run('password-reset', failing(heldJob()));
      queue.run('password-reset', heldJob().job);
      queue.run('password-reset', next.job);
      await settle();

      expect(capture.entries).toEqual([
        { event: 'background job failed', kind: 'password-reset', error },
      ]);
      expect(JSON.stringify(capture.entries)).not.toContain(marker);
      expect(next.started()).toBe(true);
      expect(unhandled).toEqual([]);
    },
  );

  it('is logged as unknown when what it throws fails on being asked its class, and the next job still runs', async () => {
    const capture = captureLog();
    const queue = background(capture.log);
    const next = heldJob();
    // An error whose constructor is gone: reading its class throws.
    const classless = Object.assign(new Error(marker), { constructor: undefined });

    queue.run('password-reset', () => Promise.reject(classless));
    queue.run('password-reset', heldJob().job);
    queue.run('password-reset', next.job);
    await settle();

    expect(capture.entries).toEqual([
      { event: 'background job failed', kind: 'password-reset', error: 'unknown' },
    ]);
    expect(next.started()).toBe(true);
    expect(unhandled).toEqual([]);
  });

  it('lets drain resolve, and leaves no rejection unhandled', async () => {
    const queue = background();
    const held = heldJob();
    queue.run('password-reset', held.job);

    const drained = watch(queue.drain());
    await settle();
    held.fail(new Error(marker));
    await settle();

    expect(drained()).toBe(true);
    expect(unhandled).toEqual([]);
  });

  it('leaves no rejection unhandled when the log it is reported to fails too', async () => {
    const queue = background(() => {
      throw new Error('the log fails');
    });
    const next = heldJob();

    queue.run('password-reset', async () => {
      throw new Error(marker);
    });
    queue.run('password-reset', heldJob().job);
    queue.run('password-reset', next.job);
    await settle();

    expect(next.started()).toBe(true);
    expect(unhandled).toEqual([]);
  });
});
