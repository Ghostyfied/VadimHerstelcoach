import { errorClass, type Log, type LogEntry } from './log.ts';

/** What a job is for: the one thing about it, besides an error's class, that the log is told. */
export type JobKind = 'password-reset' | 'second-step-setup-link';

export type Job = () => Promise<void>;

export type Background = {
  /**
   * Starts `job` when a worker is free, queues it when none is, and drops it when the queue is
   * full. Returns nothing to wait for and never throws, so a handler calls it and answers at once.
   */
  run(kind: JobKind, job: Job): void;
  /**
   * Resolves once no job is running or queued, counting jobs queued while it waits. It has no
   * time limit of its own: each job is bounded by its own, a send by its 30 seconds and a database
   * statement by its 10.
   */
  drain(): Promise<void>;
};

/**
 * A queue for work done after a response: `concurrency` jobs at once, at most `maxQueued` more
 * waiting. A job that fails is caught here and logged by its class, never its message, which may
 * hold an address or a link.
 */
export function createBackground({
  concurrency,
  maxQueued,
  log,
}: {
  readonly concurrency: number;
  readonly maxQueued: number;
  readonly log: Log;
}): Background {
  const waiting: { readonly kind: JobKind; readonly job: Job }[] = [];
  let running = 0;
  let idle: (() => void)[] = [];

  // A log that fails has nowhere left to report to; letting it throw would make `run` throw or
  // leave a rejection unhandled, which ends the server's process.
  const report = (entry: LogEntry): void => {
    try {
      log(entry);
    } catch {}
  };

  // What was thrown may be anything, an object that fails when asked for its class included.
  const classOf = (error: unknown): string => {
    try {
      return errorClass(error);
    } catch {
      return 'unknown';
    }
  };

  const start = (kind: JobKind, job: Job): void => {
    running += 1;
    // Started inside a promise, so that a job that throws before it returns one is caught too.
    void Promise.resolve()
      .then(job)
      .catch((error: unknown) => {
        report({ event: 'background job failed', kind, error: classOf(error) });
      })
      .finally(() => {
        running -= 1;
        const next = waiting.shift();
        if (next !== undefined) {
          start(next.kind, next.job);
        } else if (running === 0) {
          const waiters = idle;
          idle = [];
          for (const resolve of waiters) {
            resolve();
          }
        }
      });
  };

  return {
    run(kind, job) {
      if (running < concurrency) {
        start(kind, job);
      } else if (waiting.length < maxQueued) {
        waiting.push({ kind, job });
      } else {
        report({ event: 'background job dropped', kind });
      }
    },
    drain() {
      if (running === 0) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        idle.push(resolve);
      });
    },
  };
}
