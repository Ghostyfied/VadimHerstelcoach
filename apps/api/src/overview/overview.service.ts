import type {
  AccountState,
  ClientOverview,
  ClientRowOverview,
  FeedPage,
  OpenItem,
  PracticeSettings,
  TrajectoryView,
} from '@herstelcoach/shared';
import {
  type ClientTeamScope,
  isClientTeamScope,
  isOwnerScope,
  type OwnerChangeScope,
  type OwnerScope,
} from '../access/authorise.ts';
import { clientSummaryFields, practitionerNames } from '../accounts/accounts.data.ts';
import {
  organisationTimeZone,
  practiceInactivityDays,
  setPracticeInactivityDays,
} from '../accounts/organisations.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors.ts';
import { localDay } from '../training/today.rules.ts';
import {
  openTrainingsOf,
  type TrainingTally,
  trainingEventsOf,
  trainingTallyOf,
} from '../training/trainings.data.ts';
import {
  type TrajectoryChangeRow,
  type TrajectoryPair,
  type TrajectoryRow,
  trajectoriesOf,
  trajectoryHistory,
} from '../training/trajectories.data.ts';
import { trajectoryState, weekOf } from '../training/trajectories.rules.ts';
import { insertMark, lockMarking, marksOf, undoMark } from './handled-marks.data.ts';
import { inactivityDaysOf, setInactivityDays } from './inactivity-days.data.ts';
import {
  feedItems,
  feedSlice,
  handledTime,
  type MarkFacts,
  newestMark,
  signals,
} from './overview.rules.ts';

type Person = { readonly id: string; readonly name: string };

/** Today, `YYYY-MM-DD`, in the organisation's time zone at the clock's time. */
export async function todayOf(ctx: OrganisationContext, clock: Clock): Promise<string> {
  return localDay(clock.now(), await organisationTimeZone(ctx)).date;
}

function teamScopeChecked(scope: ClientTeamScope): ClientTeamScope {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  return scope;
}

/**
 * The practice's settings, for the owner. A value that is not a real `OwnerScope` is refused with
 * a plain error before any query.
 */
export async function practiceSettings(
  ctx: OrganisationContext,
  scope: OwnerScope,
): Promise<PracticeSettings> {
  if (!isOwnerScope(scope)) {
    throw new Error('Not an owner scope.');
  }
  return { inactivityDays: await practiceInactivityDays(ctx) };
}

/** Sets the practice's inactivity days, for the owner with a fresh code. */
export function setPracticeSettings(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  days: number,
): Promise<void> {
  return setPracticeInactivityDays(ctx, scope, days);
}

/**
 * Sets the scope's client's own inactivity days, or clears them with null so the practice's apply,
 * by the scope's practitioner at the clock's time. A value that is not a real `ClientTeamScope` is
 * refused before any query.
 */
export function setDays(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  days: number | null,
  clock: Clock,
): Promise<void> {
  return setInactivityDays(ctx, scope, days, clock.now());
}

/**
 * Marks the scope's client handled by the scope's practitioner, up to `upTo`, the newest item time
 * their screen showed. Marks of one client are made one after the other: the clock is read once
 * the wait for the client's marking lock is over, so the time a mark is made follows the order the
 * marks are stored, and of two with the same `upTo` the second is the conflict. `InvalidInputError`
 * for an `upTo` after that time; `ConflictError` for one not later than the client's handled time.
 * A value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function markHandled(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  upTo: Date,
  clock: Clock,
): Promise<void> {
  teamScopeChecked(scope);
  await lockMarking(ctx, scope);
  const now = clock.now();
  if (upTo.getTime() > now.getTime()) {
    throw new InvalidInputError('A client cannot be marked handled up to a time after now.');
  }
  const since = handledTime(await marksOf(ctx, scope));
  if (since !== null && upTo.getTime() <= since.getTime()) {
    throw new ConflictError("The time is not later than the client's handled time.");
  }
  await insertMark(ctx, scope, upTo, now);
}

/**
 * Undoes the scope's client's mark `markId` by the scope's practitioner at the clock's time.
 * `NotFoundError` for a text that is not the id of one of the client's marks; `ConflictError` for
 * a mark that is not the client's newest, or is undone, also when a mark was made after the marks
 * were read. A value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function undo(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  markId: string,
  clock: Clock,
): Promise<void> {
  teamScopeChecked(scope);
  const marks = await marksOf(ctx, scope);
  if (!marks.some((mark) => mark.id === markId)) {
    throw new NotFoundError('No such mark of the client.');
  }
  const newest = newestMark(marks);
  if (newest?.mark.id !== markId || !newest.canUndo) {
    throw new ConflictError("The mark is not the client's newest, or is undone.");
  }
  await undoMark(ctx, scope, markId, clock.now());
}

/**
 * Names an author by account id from `names`; throws for one it does not hold, which the author
 * columns' references to the organisation's practitioners leave no way to store.
 */
export function authorNamed(names: ReadonlyMap<string, Person>): (id: string) => Person {
  return (id) => {
    const found = names.get(id);
    if (found === undefined) {
      throw new Error('An author of the record is not a practitioner of the organisation.');
    }
    return { id: found.id, name: found.name };
  };
}

/** What the overview and the row of one client are both worked out from. */
type ClientFacts = {
  readonly marks: MarkFacts[];
  readonly since: Date | null;
  readonly tally: TrainingTally;
  readonly trajectories: TrajectoryPair;
  readonly ownDays: number | null;
};

async function factsOf(ctx: OrganisationContext, scope: ClientTeamScope): Promise<ClientFacts> {
  const marks = await marksOf(ctx, scope);
  const since = handledTime(marks);
  return {
    marks,
    since,
    tally: await trainingTallyOf(ctx, scope, since),
    trajectories: await trajectoriesOf(ctx, scope),
    ownDays: await inactivityDaysOf(ctx, scope),
  };
}

function signalsOf(
  facts: ClientFacts,
  clientState: AccountState,
  practiceDays: number,
  today: string,
) {
  return signals({
    clientState,
    trajectory: facts.trajectories.current,
    tally: facts.tally,
    days: facts.ownDays ?? practiceDays,
    today,
  });
}

/** A trajectory's state on `today`, and its week while it runs. */
function stateAndWeek(trajectory: TrajectoryRow, today: string) {
  const state = trajectoryState(trajectory, today);
  return {
    state,
    week: state === 'running' ? weekOf(trajectory.startDate, trajectory.endDate, today) : null,
  };
}

/**
 * The scope's client's row of the client list on `today`: the number of trainings since the
 * handled time, the signals with the client's own inactivity days or else `practiceDays`, the
 * current trajectory's state, start date and week, and the next's start date; no open item and
 * no signal for a client whose `clientState` is not active. A value that is not a real
 * `ClientTeamScope` is refused before any query.
 */
export async function rowOf(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  clientState: AccountState,
  practiceDays: number,
  today: string,
): Promise<ClientRowOverview> {
  teamScopeChecked(scope);
  const facts = await factsOf(ctx, scope);
  const { current, next } = facts.trajectories;
  return {
    openItems: clientState === 'active' ? facts.tally.count : 0,
    signals: signalsOf(facts, clientState, practiceDays, today),
    trajectory: current === null ? null : rowTrajectory(current, today),
    next: next === null ? null : { startDate: next.startDate },
  };
}

function rowTrajectory(current: TrajectoryRow, today: string): ClientRowOverview['trajectory'] {
  const { state, week } = stateAndWeek(current, today);
  if (state === 'next') {
    throw new Error('A current trajectory in the next slot.');
  }
  return { state, startDate: current.startDate, week };
}

function viewOf(
  trajectory: TrajectoryRow,
  today: string,
  personOf: (id: string) => Person,
): TrajectoryView {
  const { endedBy, endedAt } = trajectory;
  return {
    id: trajectory.id,
    slot: trajectory.slot,
    ...stateAndWeek(trajectory, today),
    startDate: trajectory.startDate,
    endDate: trajectory.endDate,
    startedBy: personOf(trajectory.startedBy),
    startedAt: trajectory.startedAt.toISOString(),
    ended:
      endedBy !== null && endedAt !== null
        ? { by: personOf(endedBy), at: endedAt.toISOString() }
        : null,
  };
}

function handledOf(
  marks: readonly MarkFacts[],
  personOf: (id: string) => Person,
): ClientOverview['handled'] {
  const newest = newestMark(marks);
  if (newest === null) {
    return null;
  }
  const { mark, canUndo } = newest;
  return {
    markId: mark.id,
    by: personOf(mark.markedBy),
    at: mark.markedAt.toISOString(),
    upTo: mark.upTo.toISOString(),
    undone:
      mark.undoneBy !== null && mark.undoneAt !== null
        ? { by: personOf(mark.undoneBy), at: mark.undoneAt.toISOString() }
        : null,
    canUndo,
  };
}

/** What the overview and the feed show with their authors: marks, trajectories and changes. */
type Authored = {
  readonly marks: readonly MarkFacts[];
  readonly trajectories: readonly TrajectoryRow[];
  readonly changes: readonly TrajectoryChangeRow[];
};

/**
 * Names every author of `authored` — who made and undid each mark, who started and ended each
 * trajectory, who made each change — with one read, and answers the naming function.
 */
async function personOfAuthors(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  { marks, trajectories, changes }: Authored,
): Promise<(id: string) => Person> {
  const ids = [
    ...marks.flatMap((mark) => [mark.markedBy, mark.undoneBy]),
    ...trajectories.flatMap((row) => [row.startedBy, row.endedBy]),
    ...changes.map((change) => change.changedBy),
  ].filter((id): id is string => id !== null);
  return authorNamed(await practitionerNames(ctx, scope, ids));
}

/**
 * The scope's client's overview at the clock's time, in the organisation's time zone: the signals
 * and the trainings open since the handled time — none for a client who is not active — the newest
 * mark, the current and next trajectory with their authors named, and the client's own and the
 * practice's inactivity days. `NotFoundError` for a client the context cannot read. A value that is
 * not a real `ClientTeamScope` is refused before any query.
 */
export async function clientOverview(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  clock: Clock,
): Promise<ClientOverview> {
  teamScopeChecked(scope);
  const client = await clientSummaryFields(ctx, scope);
  if (client === null) {
    throw new NotFoundError('No such client.');
  }
  const today = await todayOf(ctx, clock);
  const practiceDays = await practiceInactivityDays(ctx);
  const facts = await factsOf(ctx, scope);
  const active = client.state === 'active';
  const open = active ? await openTrainingsOf(ctx, scope, facts.since) : [];
  const { current, next } = facts.trajectories;
  const personOf = await personOfAuthors(ctx, scope, {
    marks: facts.marks,
    trajectories: [current, next].filter((row): row is TrajectoryRow => row !== null),
    changes: [],
  });
  return {
    signals: signalsOf(facts, client.state, practiceDays, today),
    openItems: open.map(
      (training): OpenItem => ({
        kind: training.kind,
        id: training.id,
        workoutName: training.workoutName,
        loggedAt: training.loggedAt.toISOString(),
        editedAt: training.editedAt === null ? null : training.editedAt.toISOString(),
        itemTime: training.itemTime.toISOString(),
        morePain: training.morePain,
      }),
    ),
    handled: handledOf(facts.marks, personOf),
    trajectory: current === null ? null : viewOf(current, today, personOf),
    next: next === null ? null : viewOf(next, today, personOf),
    days: { own: facts.ownDays, practice: practiceDays },
  };
}

/**
 * The newest `limit` items of the scope's client's feed, newest first, and whether there are more:
 * every training logged and its latest edit, every mark and undo, and every trajectory started,
 * changed and ended, with its author named. A value that is not a real `ClientTeamScope` is refused
 * before any query.
 */
export async function feed(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  limit: number,
): Promise<FeedPage> {
  teamScopeChecked(scope);
  const trainings = await trainingEventsOf(ctx, scope);
  const marks = await marksOf(ctx, scope);
  const history = await trajectoryHistory(ctx, scope);
  const personOf = await personOfAuthors(ctx, scope, { marks, ...history });
  return feedSlice(feedItems(trainings, marks, history, personOf), limit);
}
