import type { TrajectorySlot, TrajectoryState } from '@herstelcoach/shared';
import { ConflictError, InvalidInputError } from '../errors.ts';

/** What the rules read of a trajectory; its dates are `YYYY-MM-DD`. */
export type TrajectoryFacts = {
  readonly slot: TrajectorySlot;
  readonly startDate: string;
  readonly endDate: string;
  readonly endedAt: Date | null;
};

/** A client's current and next trajectory that are not ended, each null when there is none. */
export type OpenTrajectories = {
  readonly current: TrajectoryFacts | null;
  readonly next: TrajectoryFacts | null;
};

/** A trajectory's start and end date, `YYYY-MM-DD`, the end date already resolved from weeks. */
export type TrajectoryDates = { readonly startDate: string; readonly endDate: string };

/** Week `number` of `of`, both counted from 1. */
export type Week = { readonly number: number; readonly of: number };

const DAY_MS = 24 * 60 * 60 * 1000;

/** The whole days from `from` to `to`, counted in UTC on the dates' parts. */
export function daysBetween(from: string, to: string): number {
  return (dayValue(to) - dayValue(from)) / DAY_MS;
}

function dayValue(date: string): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
}

/** A trajectory's state on `today`; a next one is `next` whatever its dates. */
export function trajectoryState(
  trajectory: Pick<TrajectoryFacts, 'slot' | 'startDate' | 'endedAt'>,
  today: string,
): TrajectoryState {
  if (trajectory.endedAt !== null) {
    return 'ended';
  }
  if (trajectory.slot === 'next') {
    return 'next';
  }
  return today < trajectory.startDate ? 'planned' : 'running';
}

/** The week of a running trajectory on `today`; past the end date it stays the last week. */
export function weekOf(startDate: string, endDate: string, today: string): Week {
  const of = Math.ceil((daysBetween(startDate, endDate) + 1) / 7);
  const number = Math.floor(daysBetween(startDate, today) / 7) + 1;
  return { number: Math.min(number, of), of };
}

/** The slot a new trajectory takes beside the client's open ones, or why it cannot start. */
export function checkStart(dates: TrajectoryDates, open: OpenTrajectories): TrajectorySlot {
  if (open.current !== null && open.next !== null) {
    throw new ConflictError('The client already has a current and a next trajectory.');
  }
  checkOrder(dates);
  if (open.current === null) {
    return 'current';
  }
  checkAfterCurrent(dates.startDate, open.current);
  return 'next';
}

/** Whether `stored` may take the dates of `input` beside the client's open trajectories. */
export function checkChange(
  stored: TrajectoryFacts,
  others: OpenTrajectories,
  input: TrajectoryDates,
  today: string,
): void {
  const state = trajectoryState(stored, today);
  if (state === 'ended') {
    throw new ConflictError('An ended trajectory cannot be changed.');
  }
  if (state === 'running' && input.startDate !== stored.startDate) {
    throw new ConflictError('The start date of a running trajectory cannot be changed.');
  }
  checkOrder(input);
  if (state === 'next' && others.current !== null) {
    checkAfterCurrent(input.startDate, others.current);
  }
  if (state === 'planned' && others.next !== null && input.startDate >= others.next.startDate) {
    throw new InvalidInputError('A current trajectory must start before the next one.');
  }
}

function checkOrder(dates: TrajectoryDates): void {
  if (dates.endDate < dates.startDate) {
    throw new InvalidInputError('The end date is before the start date.');
  }
}

function checkAfterCurrent(startDate: string, current: TrajectoryFacts): void {
  if (startDate <= current.startDate) {
    throw new InvalidInputError('A next trajectory must start after the current one.');
  }
}
