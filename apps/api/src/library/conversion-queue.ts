import { errorClass, type Log } from '../log.ts';

/** How many places may wait beside the running conversion, reserved or given their job. */
export const waitingLimit = 5;

/**
 * One conversion's work. `signal` aborts when the queue stops; the job hands it to the
 * converter's `probe` and `convert`, which then kill their program and end as `cancelled`.
 */
export type ConversionJob = (signal: AbortSignal) => Promise<void>;

/**
 * A place in the queue, used once: `start` gives it its job and answers whether the job was
 * taken — not when the place was already used or the queue has stopped; `release` hands back a
 * place that was not given a job, and does nothing to one that was.
 */
export type Place = {
  start(job: ConversionJob): boolean;
  release(): void;
};

export type ConversionQueue = {
  /** A place, or nothing when `waitingLimit` places already wait or the queue has stopped. */
  reserve(): Place | undefined;
  /** The places that wait, reserved or given their job; the running one is not counted. */
  waiting(): number;
  /**
   * Takes no more work, forgets every waiting place, aborts the running job's signal and resolves
   * once that job has ended. It has no time limit of its own: the server bounds its stop.
   */
  stop(): Promise<void>;
};

/** A waiting place; its job is set once the place is started. */
type Entry = { job: ConversionJob | undefined };

/**
 * The library's conversions, one at a time, in the order their places were reserved: a place
 * started early waits for every place reserved before it to start or be released. A job that
 * fails is caught here and logged by its class, never its message.
 */
export function createConversionQueue({ log }: { readonly log: Log }): ConversionQueue {
  let entries: Entry[] = [];
  let running: { readonly controller: AbortController; readonly ended: Promise<void> } | undefined;
  let stopped = false;

  // A log that fails has nowhere left to report to, and what was thrown may be an object that
  // fails when asked for its class; either escaping would leave a rejection unhandled, which ends
  // the server's process.
  const report = (error: unknown): void => {
    let name: string;
    try {
      name = errorClass(error);
    } catch {
      name = 'unknown';
    }
    try {
      log({ event: 'conversion job failed', error: name });
    } catch {}
  };

  const runNext = (): void => {
    const job = entries[0]?.job;
    if (stopped || running !== undefined || job === undefined) {
      return;
    }
    entries.shift();
    const controller = new AbortController();
    // Called inside a promise, so that a job that throws before it returns one is caught too.
    const ended = Promise.resolve()
      .then(() => job(controller.signal))
      .catch(report)
      .finally(() => {
        running = undefined;
        runNext();
      });
    running = { controller, ended };
  };

  return {
    reserve() {
      if (stopped || entries.length >= waitingLimit) {
        return undefined;
      }
      const entry: Entry = { job: undefined };
      entries.push(entry);
      let used = false;
      return {
        start(job) {
          if (used || stopped) {
            return false;
          }
          used = true;
          entry.job = job;
          runNext();
          return true;
        },
        release() {
          if (used) {
            return;
          }
          used = true;
          entries = entries.filter((other) => other !== entry);
          runNext();
        },
      };
    },
    waiting() {
      return entries.length;
    },
    stop() {
      stopped = true;
      entries = [];
      running?.controller.abort();
      return running?.ended ?? Promise.resolve();
    },
  };
}
