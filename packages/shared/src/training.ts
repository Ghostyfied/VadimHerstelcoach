import { z } from 'zod';
import {
  amountSchema,
  idSchema,
  MAX_LINES_IN_WORKOUT,
  MAX_SETS,
  plainName,
  setsSchema,
  versionNumberSchema,
  weekdaySchema,
  weekdaysSchema,
  weightKgSchema,
  withinUnits,
} from './client-schema.ts';
import { measures, videoLinkSchema } from './library.ts';
import { clientTrajectorySchema } from './trajectory.ts';

export const NOTE_MAX_LENGTH = 2000;

export const pains = ['less', 'same', 'more'] as const;

export type Pain = (typeof pains)[number];

/** The control characters a note refuses: all of them but the line break. */
const controlCharacterButLineBreak = /[\p{Cc}--\n]/v;

/**
 * A training's note: at most 2,000 UTF-16 units, well-formed, with no control character but a line
 * break, kept as typed. Unlike a name, it may hold the line and paragraph separators and the
 * direction controls: a note is shown as a block of its own, so they reach no text around it, and a
 * client's pasted text is kept rather than refused.
 */
export const plainNote = z
  .string()
  .refine(withinUnits(NOTE_MAX_LENGTH))
  .refine((text) => text.isWellFormed() && !controlCharacterButLineBreak.test(text));

const isoDate = z.iso.date();
const isoTime = z.iso.datetime();
const effortSchema = z.int().min(0).max(10).nullable();
const painSchema = z.enum(pains).nullable();

const performedSetSchema = z.strictObject({
  amount: amountSchema.nullable(),
  weightKg: weightKgSchema.nullable(),
  done: z.boolean(),
});

const performedLineSchema = z.strictObject({
  lineKey: idSchema,
  effort: effortSchema,
  pain: painSchema,
  sets: z.array(performedSetSchema).min(1).max(MAX_SETS),
});

/** The lines of a workout, each at most once. */
const performedLinesSchema = z
  .array(performedLineSchema)
  .min(1)
  .max(MAX_LINES_IN_WORKOUT)
  .refine((lines) => new Set(lines.map((line) => line.lineKey)).size === lines.length, {
    message: 'Each line is sent once.',
  });

/** `POST /api/me/trainings`; `requestId` is made by the page when the training opens. */
export const trainingInputSchema = z.strictObject({
  requestId: idSchema,
  versionNumber: versionNumberSchema,
  workoutKey: idSchema,
  note: plainNote.nullable(),
  lines: performedLinesSchema,
});

export type TrainingInput = z.infer<typeof trainingInputSchema>;

/** `PUT /api/me/trainings/:id`; `basedOnEditedAt` is the `editedAt` of the copy it was made on. */
export const trainingEditSchema = z.strictObject({
  basedOnEditedAt: isoTime.nullable(),
  note: plainNote.nullable(),
  lines: performedLinesSchema,
});

export type TrainingEdit = z.infer<typeof trainingEditSchema>;

/** `POST /api/me/updates/seen`; `upTo` is the newest time the list showed. */
export const updatesSeenInputSchema = z.strictObject({ upTo: isoTime });

export type UpdatesSeenInput = z.infer<typeof updatesSeenInputSchema>;

/**
 * `GET /api/me/today`; `date` and `weekday` are today in the organisation's time zone, and
 * `trajectory` is the client's current one as they may see it.
 */
export const todayViewSchema = z.strictObject({
  date: isoDate,
  weekday: weekdaySchema,
  schema: z
    .strictObject({
      versionNumber: versionNumberSchema,
      workouts: z.array(
        z.strictObject({
          key: idSchema,
          name: plainName,
          weekdays: weekdaysSchema,
          exerciseCount: z.int().min(0),
          today: z.boolean(),
          loggedTodayAt: isoTime.nullable(),
        }),
      ),
    })
    .nullable(),
  nextTrainingDate: isoDate.nullable(),
  updates: z.array(
    z.strictObject({
      kind: z.literal('schema'),
      savedAt: isoTime,
      savedBy: z.strictObject({ name: z.string() }),
    }),
  ),
  trajectory: clientTrajectorySchema,
});

export type TodayView = z.infer<typeof todayViewSchema>;

const [youtubeLinkSchema, vimeoLinkSchema] = videoLinkSchema.options;

/**
 * An exercise's video as a client gets it: a link, with the fields of a `VideoLink`, or a ready
 * upload, which the page plays from the client's file route.
 */
export const clientVideoSchema = z.union([
  youtubeLinkSchema.extend({ kind: z.literal('link') }),
  vimeoLinkSchema.extend({ kind: z.literal('link') }),
  z.strictObject({ kind: z.literal('upload') }),
]);

export type ClientVideo = z.infer<typeof clientVideoSchema>;

/** `GET /api/me/workouts/:workoutKey`: a workout of the newest version, to train. */
export const workoutForTrainingSchema = z.strictObject({
  versionNumber: versionNumberSchema,
  workout: z.strictObject({
    key: idSchema,
    name: plainName,
    blocks: z.array(
      z.strictObject({
        key: idSchema,
        name: plainName,
        lines: z.array(
          z.strictObject({
            key: idSchema,
            exercise: z.strictObject({
              id: idSchema,
              name: z.string(),
              instructions: z.string().nullable(),
              video: clientVideoSchema.nullable(),
            }),
            measure: z.enum(measures),
            sets: setsSchema,
            amount: amountSchema,
            weightKg: weightKgSchema.nullable(),
          }),
        ),
      }),
    ),
  }),
});

export type WorkoutForTraining = z.infer<typeof workoutForTrainingSchema>;

/** `GET /api/me/trainings/:id`, and the answer to logging and editing one: what was stored. */
export const trainingViewSchema = z.strictObject({
  id: idSchema,
  loggedAt: isoTime,
  loggedOn: isoDate,
  editedAt: isoTime.nullable(),
  workoutName: plainName,
  note: plainNote.nullable(),
  lines: z.array(
    z.strictObject({
      lineKey: idSchema,
      exerciseName: z.string(),
      measure: z.enum(measures),
      prescribed: z.strictObject({
        sets: setsSchema,
        amount: amountSchema,
        weightKg: weightKgSchema.nullable(),
      }),
      effort: effortSchema,
      pain: painSchema,
      sets: z.array(performedSetSchema.extend({ asPrescribed: z.boolean() })),
    }),
  ),
});

export type TrainingView = z.infer<typeof trainingViewSchema>;

export const trainingSummarySchema = z.strictObject({
  id: idSchema,
  loggedAt: isoTime,
  loggedOn: isoDate,
  workoutName: plainName,
  editedAt: isoTime.nullable(),
});

export type TrainingSummary = z.infer<typeof trainingSummarySchema>;

/** `GET /api/me/trainings`, newest first. */
export const trainingListSchema = z.strictObject({
  trainings: z.array(trainingSummarySchema),
});

export type TrainingList = z.infer<typeof trainingListSchema>;
