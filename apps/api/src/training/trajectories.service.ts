import {
  dateSchema,
  endDateForWeeks,
  type TrajectoryChange,
  type TrajectoryEnd,
  type TrajectoryInput,
  type TrajectorySlot,
} from '@herstelcoach/shared';
import { type ClientTeamScope, isClientTeamScope } from '../access/authorise.ts';
import { organisationTimeZone } from '../accounts/organisations.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors.ts';
import { localDay } from './today.rules.ts';
import {
  endTrajectory,
  insertTrajectory,
  openTrajectories,
  type TrajectoryPair,
  type TrajectoryRow,
  trajectoryOf,
  updateDates,
} from './trajectories.data.ts';
import { checkChange, checkStart, type TrajectoryDates } from './trajectories.rules.ts';

function teamScopeChecked(scope: ClientTeamScope): ClientTeamScope {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  return scope;
}

/**
 * The start and end date of `input`, a number of weeks turned into its end date; an end date
 * that leaves the years 2000 to 2099 is `InvalidInputError`.
 */
function datesOf(input: TrajectoryInput): TrajectoryDates {
  if ('endDate' in input) {
    return { startDate: input.startDate, endDate: input.endDate };
  }
  const endDate = endDateForWeeks(input.startDate, input.weeks);
  if (!dateSchema.safeParse(endDate).success) {
    throw new InvalidInputError('The end date is outside the years 2000 to 2099.');
  }
  return { startDate: input.startDate, endDate };
}

/**
 * The row of `open` — the client's open trajectories, held locked — whose id is `id`, as `open`
 * holds it. `NotFoundError` for an id that is no trajectory of the client, `ConflictError` for one
 * that is ended and for one no longer in `expectedSlot`.
 */
async function heldTarget(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  open: TrajectoryPair,
  id: string,
  expectedSlot: TrajectorySlot,
): Promise<TrajectoryRow> {
  const held = [open.current, open.next].find((row): row is TrajectoryRow => row?.id === id);
  if (held === undefined) {
    if ((await trajectoryOf(ctx, scope, id)) === null) {
      throw new NotFoundError('The trajectory is not one of the client.');
    }
    throw new ConflictError('The trajectory has ended.');
  }
  if (held.slot !== expectedSlot) {
    throw new ConflictError('The trajectory is no longer in the slot the request names.');
  }
  return held;
}

/**
 * Starts a trajectory of the scope's client, by the scope's practitioner at the clock's time, in
 * the slot the rules give beside the client's open trajectories, held locked; answers its id and
 * slot. A value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function start(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  input: TrajectoryInput,
  clock: Clock,
): Promise<{ id: string; slot: TrajectorySlot }> {
  const checked = teamScopeChecked(scope);
  const dates = datesOf(input);
  const now = clock.now();
  const slot = checkStart(dates, await openTrajectories(ctx, checked, { lock: true }));
  const { id } = await insertTrajectory(ctx, checked, slot, dates, now);
  return { id, slot };
}

/**
 * Gives the scope's client's open trajectory `id` the dates of `input`, by the scope's
 * practitioner at the clock's time, as the rules allow on today in the organisation's time zone,
 * judged on the client's open trajectories held locked. A value that is not a real
 * `ClientTeamScope` is refused before any query.
 */
export async function change(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  id: string,
  input: TrajectoryChange,
  clock: Clock,
): Promise<void> {
  const checked = teamScopeChecked(scope);
  const now = clock.now();
  const today = localDay(now, await organisationTimeZone(ctx)).date;
  const dates = { startDate: input.startDate, endDate: input.endDate };
  const open = await openTrajectories(ctx, checked, { lock: true });
  const held = await heldTarget(ctx, checked, open, id, input.expectedSlot);
  checkChange(held, open, dates, today);
  await updateDates(ctx, checked, held, dates, now);
}

/**
 * Ends the scope's client's open trajectory `id`, by the scope's practitioner at the clock's time,
 * found among the client's open trajectories held locked; ending the current one makes a waiting
 * next the current one. A value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function end(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  id: string,
  input: TrajectoryEnd,
  clock: Clock,
): Promise<void> {
  const checked = teamScopeChecked(scope);
  const now = clock.now();
  const open = await openTrajectories(ctx, checked, { lock: true });
  const held = await heldTarget(ctx, checked, open, id, input.expectedSlot);
  await endTrajectory(ctx, checked, held.id, now);
}
