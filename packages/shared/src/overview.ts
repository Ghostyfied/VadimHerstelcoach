import { z } from 'zod';
import { idSchema, plainName } from './client-schema.ts';
import {
  dateSchema,
  personSchema,
  timeSchema,
  trajectorySlots,
  trajectoryViewSchema,
  weekSchema,
} from './trajectory.ts';

export const MAX_INACTIVITY_DAYS = 90;
/** The feed is asked for in pages of this many items, up to `FEED_LIMIT_MAX` at once. */
export const FEED_LIMIT_STEP = 30;
export const FEED_LIMIT_MAX = 600;

const inactivityDaysSchema = z.int().min(1).max(MAX_INACTIVITY_DAYS);
const datesSchema = z.strictObject({ startDate: dateSchema, endDate: dateSchema });

export const signalSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('nothingLogged'), days: z.int().min(1) }),
  z.strictObject({ kind: z.literal('morePain') }),
  z.strictObject({ kind: z.literal('endDatePassed'), endDate: dateSchema }),
]);

export type Signal = z.infer<typeof signalSchema>;

/** What the client list shows of one client beside their name and state. */
export const clientRowOverviewSchema = z.strictObject({
  openItems: z.int().min(0),
  signals: z.array(signalSchema),
  trajectory: z
    .strictObject({
      state: z.enum(['planned', 'running', 'ended']),
      startDate: dateSchema,
      week: weekSchema.nullable(),
    })
    .nullable(),
  next: z.strictObject({ startDate: dateSchema }).nullable(),
});

export type ClientRowOverview = z.infer<typeof clientRowOverviewSchema>;

/** Something that came in after the client's handled time; `itemTime` is what a mark compares. */
export const openItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('training'),
    id: idSchema,
    workoutName: plainName,
    loggedAt: timeSchema,
    editedAt: timeSchema.nullable(),
    itemTime: timeSchema,
    morePain: z.boolean(),
  }),
]);

export type OpenItem = z.infer<typeof openItemSchema>;

/** `GET /api/clients/:clientId/overview`; `handled` is the client's newest mark, undone or not. */
export const clientOverviewSchema = z.strictObject({
  signals: z.array(signalSchema),
  openItems: z.array(openItemSchema),
  handled: z
    .strictObject({
      markId: idSchema,
      by: personSchema,
      at: timeSchema,
      upTo: timeSchema,
      undone: z.strictObject({ by: personSchema, at: timeSchema }).nullable(),
      canUndo: z.boolean(),
    })
    .nullable(),
  trajectory: trajectoryViewSchema.nullable(),
  next: trajectoryViewSchema.nullable(),
  days: z.strictObject({ own: inactivityDaysSchema.nullable(), practice: inactivityDaysSchema }),
});

export type ClientOverview = z.infer<typeof clientOverviewSchema>;

/**
 * `POST /api/clients/:clientId/handled`; `upTo` is the newest item time the screen showed, sent back
 * as the server wrote it. Whether it is after now is the server's to judge.
 */
export const handledInputSchema = z.strictObject({
  upTo: timeSchema.refine((time) => time >= '2000-01-01T00:00:00.000Z'),
});

export type HandledInput = z.infer<typeof handledInputSchema>;

/** `PUT /api/clients/:clientId/inactivity-days`; `null` follows the practice setting. */
export const inactivityDaysInputSchema = z.strictObject({ days: inactivityDaysSchema.nullable() });

export type InactivityDaysInput = z.infer<typeof inactivityDaysInputSchema>;

/** `GET` and `PUT /api/practice-settings`. */
export const practiceSettingsSchema = z.strictObject({ inactivityDays: inactivityDaysSchema });

export type PracticeSettings = z.infer<typeof practiceSettingsSchema>;

export const feedItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('trainingLogged'),
    trainingId: idSchema,
    workoutName: plainName,
    at: timeSchema,
    morePain: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('trainingEdited'),
    trainingId: idSchema,
    workoutName: plainName,
    at: timeSchema,
  }),
  z.strictObject({ kind: z.literal('handled'), by: personSchema, at: timeSchema }),
  z.strictObject({ kind: z.literal('undone'), by: personSchema, at: timeSchema }),
  z.strictObject({
    kind: z.literal('trajectoryStarted'),
    by: personSchema,
    at: timeSchema,
    slot: z.enum(trajectorySlots),
    startDate: dateSchema,
    endDate: dateSchema,
  }),
  z.strictObject({
    kind: z.literal('trajectoryChanged'),
    by: personSchema,
    at: timeSchema,
    from: datesSchema,
    to: datesSchema,
  }),
  z.strictObject({ kind: z.literal('trajectoryEnded'), by: personSchema, at: timeSchema }),
]);

export type FeedItem = z.infer<typeof feedItemSchema>;

/** `GET /api/clients/:clientId/feed`: the newest items, newest first. */
export const feedPageSchema = z.strictObject({
  items: z.array(feedItemSchema),
  hasMore: z.boolean(),
});

export type FeedPage = z.infer<typeof feedPageSchema>;

/** The feed query's `limit` text, read as a number: a multiple of 30 from 30 to 600. */
export const feedLimitSchema = z
  .string()
  .regex(/^[1-9]\d{0,2}$/)
  .transform(Number)
  .pipe(z.int().min(FEED_LIMIT_STEP).max(FEED_LIMIT_MAX).multipleOf(FEED_LIMIT_STEP));
