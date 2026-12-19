import type { AccountState, FeedItem, Signal, TrajectorySlot } from '@herstelcoach/shared';
import type { TrainingEvent } from '../training/trainings.data.ts';
import type { TrajectoryChangeRow, TrajectoryRow } from '../training/trajectories.data.ts';
import {
  daysBetween,
  type TrajectoryFacts,
  trajectoryState,
} from '../training/trajectories.rules.ts';

/** A "handled" mark; authors are account ids. */
export type MarkFacts = {
  readonly id: string;
  readonly upTo: Date;
  readonly markedBy: string;
  readonly markedAt: Date;
  readonly undoneBy: string | null;
  readonly undoneAt: Date | null;
};

/**
 * What the signals of one client are worked out from: the client's current trajectory, or the
 * newest ended one; of the trainings later than the handled time, whether one has pain `more`, and
 * the newest day logged over all of them; and the inactivity days that apply. `today` is
 * `YYYY-MM-DD` in the organisation's time zone.
 */
export type SignalFacts = {
  readonly clientState: AccountState;
  readonly trajectory: TrajectoryFacts | null;
  readonly tally: { readonly morePain: boolean; readonly lastLoggedOn: string | null };
  readonly days: number;
  readonly today: string;
};

type Person = Extract<FeedItem, { kind: 'handled' }>['by'];

/** The client's handled time: the newest `upTo` among the marks not undone, or null. */
export function handledTime(marks: readonly Pick<MarkFacts, 'upTo' | 'undoneAt'>[]): Date | null {
  let newest: Date | null = null;
  for (const mark of marks) {
    if (mark.undoneAt === null && (newest === null || mark.upTo > newest)) {
      newest = mark.upTo;
    }
  }
  return newest;
}

/** The client's newest mark by when it was made, then id, undone or not; only it can be undone. */
export function newestMark<M extends Pick<MarkFacts, 'id' | 'markedAt' | 'undoneAt'>>(
  marks: readonly M[],
): { mark: M; canUndo: boolean } | null {
  const newest = marks.reduce<M | null>(
    (found, mark) => (found === null || laterMark(mark, found) ? mark : found),
    null,
  );
  return newest === null ? null : { mark: newest, canUndo: newest.undoneAt === null };
}

function laterMark(a: Pick<MarkFacts, 'id' | 'markedAt'>, b: Pick<MarkFacts, 'id' | 'markedAt'>) {
  const difference = a.markedAt.getTime() - b.markedAt.getTime();
  return difference === 0 ? a.id > b.id : difference > 0;
}

/** The client's signals that are on; none for a client who is not active. */
export function signals(facts: SignalFacts): Signal[] {
  if (facts.clientState !== 'active') {
    return [];
  }
  const { trajectory, tally, today } = facts;
  const running =
    trajectory !== null && trajectoryState(trajectory, today) === 'running' ? trajectory : null;
  const found: Signal[] = [];
  if (running !== null) {
    const from =
      tally.lastLoggedOn !== null && tally.lastLoggedOn > running.startDate
        ? tally.lastLoggedOn
        : running.startDate;
    const days = daysBetween(from, today);
    if (days >= facts.days) {
      found.push({ kind: 'nothingLogged', days });
    }
  }
  if (tally.morePain) {
    found.push({ kind: 'morePain' });
  }
  if (running !== null && running.endDate < today) {
    found.push({ kind: 'endDatePassed', endDate: running.endDate });
  }
  return found;
}

/**
 * The client's feed, newest first by time, then by the id of the row it tells of, the higher first.
 * `personOf` names an author by account id. A trajectory's start shows the dates before its first
 * change, and the slot it started in: `next` when another trajectory of the client was open then,
 * since a start beside an open current makes the next and one beside an open current and next is
 * refused; a promotion has since overwritten the row's slot.
 */
export function feedItems(
  trainings: readonly TrainingEvent[],
  marks: readonly MarkFacts[],
  history: {
    readonly trajectories: readonly TrajectoryRow[];
    readonly changes: readonly TrajectoryChangeRow[];
  },
  personOf: (account: string) => Person,
): FeedItem[] {
  const entries: { id: string; item: FeedItem }[] = [];
  for (const training of trainings) {
    const { id, workoutName } = training;
    entries.push({
      id,
      item: {
        kind: 'trainingLogged',
        trainingId: id,
        workoutName,
        at: training.loggedAt.toISOString(),
        morePain: training.morePain,
      },
    });
    if (training.editedAt !== null) {
      entries.push({
        id,
        item: {
          kind: 'trainingEdited',
          trainingId: id,
          workoutName,
          at: training.editedAt.toISOString(),
        },
      });
    }
  }
  for (const mark of marks) {
    entries.push({
      id: mark.id,
      item: { kind: 'handled', by: personOf(mark.markedBy), at: mark.markedAt.toISOString() },
    });
    if (mark.undoneBy !== null && mark.undoneAt !== null) {
      entries.push({
        id: mark.id,
        item: { kind: 'undone', by: personOf(mark.undoneBy), at: mark.undoneAt.toISOString() },
      });
    }
  }
  for (const trajectory of history.trajectories) {
    const first = firstChangeOf(history.changes, trajectory.id);
    const dates = first === null ? trajectory : first.from;
    entries.push({
      id: trajectory.id,
      item: {
        kind: 'trajectoryStarted',
        by: personOf(trajectory.startedBy),
        at: trajectory.startedAt.toISOString(),
        slot: slotStartedIn(trajectory, history.trajectories),
        startDate: dates.startDate,
        endDate: dates.endDate,
      },
    });
    if (trajectory.endedBy !== null && trajectory.endedAt !== null) {
      entries.push({
        id: trajectory.id,
        item: {
          kind: 'trajectoryEnded',
          by: personOf(trajectory.endedBy),
          at: trajectory.endedAt.toISOString(),
        },
      });
    }
  }
  for (const change of history.changes) {
    entries.push({
      id: change.id,
      item: {
        kind: 'trajectoryChanged',
        by: personOf(change.changedBy),
        at: change.changedAt.toISOString(),
        from: { startDate: change.from.startDate, endDate: change.from.endDate },
        to: { startDate: change.to.startDate, endDate: change.to.endDate },
      },
    });
  }
  // `toISOString` writes every time in one fixed-width form, so the texts sort as the times do.
  return entries
    .sort((a, b) => compareDescending(a.item.at, b.item.at) || compareDescending(a.id, b.id))
    .map((entry) => entry.item);
}

function slotStartedIn(
  trajectory: TrajectoryRow,
  trajectories: readonly TrajectoryRow[],
): TrajectorySlot {
  const { startedAt } = trajectory;
  const openThen = trajectories.some(
    (other) => other.startedAt < startedAt && (other.endedAt === null || other.endedAt > startedAt),
  );
  return openThen ? 'next' : 'current';
}

function firstChangeOf(
  changes: readonly TrajectoryChangeRow[],
  trajectoryId: string,
): TrajectoryChangeRow | null {
  let first: TrajectoryChangeRow | null = null;
  for (const change of changes) {
    if (
      change.trajectoryId === trajectoryId &&
      (first === null ||
        change.changedAt < first.changedAt ||
        (change.changedAt.getTime() === first.changedAt.getTime() && change.id < first.id))
    ) {
      first = change;
    }
  }
  return first;
}

function compareDescending(a: string, b: string): number {
  return a === b ? 0 : a < b ? 1 : -1;
}

/** The newest `limit` of the feed's items, and whether it has more. */
export function feedSlice<T>(items: readonly T[], limit: number): { items: T[]; hasMore: boolean } {
  return { items: items.slice(0, limit), hasMore: items.length > limit };
}
