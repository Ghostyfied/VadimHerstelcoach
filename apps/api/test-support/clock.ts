import type { Clock } from '../src/clock.ts';

export type TestClock = Clock & {
  /** Moves the clock forward by `ms` milliseconds. */
  advance(ms: number): void;
};

/** A clock that stands at `start` and moves only when a test advances it. */
export function testClock(start: Date): TestClock {
  let time = start.getTime();
  return {
    now: () => new Date(time),
    advance: (ms) => {
      time += ms;
    },
  };
}
