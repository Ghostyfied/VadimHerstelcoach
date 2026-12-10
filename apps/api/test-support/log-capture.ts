import type { Log, LogEntry } from '../src/log.ts';

export type LogCapture = {
  readonly log: Log;
  readonly entries: readonly LogEntry[];
};

/** A `Log` that keeps every entry it is given, for a test to read. */
export function captureLog(): LogCapture {
  const entries: LogEntry[] = [];
  return {
    log: (entry) => {
      entries.push(entry);
    },
    entries,
  };
}
