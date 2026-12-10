import { describe, expect, it } from 'vitest';
import { testClock } from '../test-support/clock.ts';
import { type Clock, systemClock } from './clock.ts';

describe('systemClock', () => {
  it("gives the machine's current time", () => {
    const before = Date.now();
    const now = systemClock.now();
    const after = Date.now();

    expect(now).toBeInstanceOf(Date);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
  });
});

describe('testClock', () => {
  const start = new Date('2026-12-10T09:00:00.000Z');

  it('is a Clock that stands still at its start', () => {
    const clock: Clock = testClock(start);

    expect(clock.now()).toEqual(start);
    expect(clock.now()).toEqual(start);
  });

  it('moves forward by the milliseconds it is advanced, and only then', () => {
    const clock = testClock(start);

    clock.advance(15 * 60 * 1000);
    expect(clock.now()).toEqual(new Date('2026-12-10T09:15:00.000Z'));

    clock.advance(1);
    expect(clock.now()).toEqual(new Date('2026-12-10T09:15:00.001Z'));
  });

  it('gives a new Date each time, so a caller that changes one does not move the clock', () => {
    const clock = testClock(start);

    clock.now().setUTCFullYear(2000);

    expect(clock.now()).toEqual(start);
  });

  it('is not moved when the Date it started from is changed', () => {
    const begin = new Date(start);
    const clock = testClock(begin);

    begin.setUTCFullYear(2000);

    expect(clock.now()).toEqual(start);
  });
});
