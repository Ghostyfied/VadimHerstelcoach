import { z } from 'zod';
import { idSchema } from './client-schema.ts';

export const MAX_TRAJECTORY_WEEKS = 104;

export const trajectorySlots = ['current', 'next'] as const;

export type TrajectorySlot = (typeof trajectorySlots)[number];

export const trajectoryStates = ['next', 'planned', 'running', 'ended'] as const;

export type TrajectoryState = (typeof trajectoryStates)[number];

/** The first and the last day `dateSchema` takes. */
export const FIRST_DATE = '2000-01-01';
export const LAST_DATE = '2099-12-31';

/** A day the calendar has, `YYYY-MM-DD`, in the years 2000 to 2099. */
export const dateSchema = z.iso.date().refine((date) => date >= FIRST_DATE && date <= LAST_DATE);

/** A trajectory's length in whole weeks, 1 to 104. */
export const trajectoryWeeksSchema = z.int().min(1).max(MAX_TRAJECTORY_WEEKS);

/**
 * The last day of a trajectory of `weeks` weeks from `startDate`: the start date plus
 * `7 × weeks − 1` days. Counted in UTC on the date's parts, so no clock change moves it.
 */
export function endDateForWeeks(startDate: string, weeks: number): string {
  const [year, month, day] = startDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + 7 * weeks - 1)).toISOString().slice(0, 10);
}

/** A time as the server writes it, with `toISOString()`: `YYYY-MM-DDTHH:mm:ss.SSSZ`. */
export const timeSchema = z.iso.datetime({ precision: 3 });

/** Who did something: their account id and their name. */
export const personSchema = z.strictObject({ id: idSchema, name: z.string() });

const slotSchema = z.enum(trajectorySlots);

/** Week `number` of `of`, both counted from 1. */
export const weekSchema = z.strictObject({ number: z.int().min(1), of: z.int().min(1) });

/** `POST /api/clients/:clientId/trajectories`: an end date, or a number of weeks. */
export const trajectoryInputSchema = z.union([
  z.strictObject({ startDate: dateSchema, endDate: dateSchema }),
  z.strictObject({ startDate: dateSchema, weeks: trajectoryWeeksSchema }),
]);

export type TrajectoryInput = z.infer<typeof trajectoryInputSchema>;

/** The answer to a start: the new trajectory's id and the slot it took. */
export const trajectoryStartResponseSchema = z.strictObject({ id: idSchema, slot: slotSchema });

export type TrajectoryStartResponse = z.infer<typeof trajectoryStartResponseSchema>;

/** `PUT /api/clients/:clientId/trajectories/:trajectoryId`; `expectedSlot` is the slot shown. */
export const trajectoryChangeSchema = z.strictObject({
  expectedSlot: slotSchema,
  startDate: dateSchema,
  endDate: dateSchema,
});

export type TrajectoryChange = z.infer<typeof trajectoryChangeSchema>;

/** `POST /api/clients/:clientId/trajectories/:trajectoryId/end`. */
export const trajectoryEndSchema = z.strictObject({ expectedSlot: slotSchema });

export type TrajectoryEnd = z.infer<typeof trajectoryEndSchema>;

/** A trajectory as the client's team sees it. */
export const trajectoryViewSchema = z.strictObject({
  id: idSchema,
  slot: slotSchema,
  state: z.enum(trajectoryStates),
  startDate: dateSchema,
  endDate: dateSchema,
  week: weekSchema.nullable(),
  startedBy: personSchema,
  startedAt: timeSchema,
  ended: z.strictObject({ by: personSchema, at: timeSchema }).nullable(),
});

export type TrajectoryView = z.infer<typeof trajectoryViewSchema>;

/**
 * The client's current trajectory, as the client sees it on their today view. It names no author,
 * no slot and no next trajectory. `endedOn` is the day it was ended in the organisation's time zone.
 */
export const clientTrajectorySchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('none') }),
  z.strictObject({ state: z.literal('planned'), startDate: dateSchema, endDate: dateSchema }),
  z.strictObject({
    state: z.literal('running'),
    startDate: dateSchema,
    endDate: dateSchema,
    week: weekSchema,
  }),
  z.strictObject({
    state: z.literal('ended'),
    startDate: dateSchema,
    endDate: dateSchema,
    endedOn: dateSchema,
  }),
]);

export type ClientTrajectory = z.infer<typeof clientTrajectorySchema>;
