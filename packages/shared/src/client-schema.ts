import { z } from 'zod';
import { type Measure, measures } from './library.ts';

export const PLAIN_NAME_MAX_LENGTH = 80;
export const MAX_WORKOUTS = 14;
export const MAX_BLOCKS_IN_WORKOUT = 10;
export const MAX_LINES_IN_BLOCK = 30;
export const MAX_LINES_IN_WORKOUT = 100;
export const MAX_LINES_IN_SCHEMA = 200;
export const MAX_SETS = 10;
/** The largest number the database's `integer` column holds. */
export const MAX_VERSION_NUMBER = 2_147_483_647;

/**
 * An id or a key in the one form the database gives a UUID: lower case, with its hyphens, of any
 * version. The same pattern as the server's `isAccountId`.
 */
export const idSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/**
 * What a name refuses: a control character (U+0000 to U+001F and U+007F to U+009F), the line and
 * paragraph separators, and the characters that override or isolate the direction of text, which
 * would turn the text shown after a name around.
 */
const refusedInName = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;

/**
 * At most `max` UTF-16 units, as `String.length` counts them. Zod's own `.max` counts code points,
 * which would let a text of four-byte characters take twice the room the limits are set for.
 */
export function withinUnits(max: number) {
  return (text: string) => text.length <= max;
}

/**
 * The name of a workout or a block: well-formed, with none of the characters above anywhere in what
 * was sent, then trimmed to between 1 and 80 UTF-16 units.
 */
export const plainName = z
  .string()
  .refine((text) => text.isWellFormed() && !refusedInName.test(text))
  .trim()
  .min(1)
  .refine(withinUnits(PLAIN_NAME_MAX_LENGTH));

/** A weight in kg, in steps of 0.5. */
export const weightKgSchema = z.number().min(0).max(500).multipleOf(0.5);

export const setsSchema = z.int().min(1).max(MAX_SETS);

/** The largest amount a line of each measure takes: 300 repetitions, or 3,600 seconds. */
export const maxAmountOf: Readonly<Record<Measure, number>> = {
  repetitions: 300,
  weighted_repetitions: 300,
  seconds: 3600,
};

/** Whether `amount` is within the range of `measure`: 1–300 repetitions or 1–3,600 seconds. */
export function amountFits(amount: number | null, measure: Measure): boolean {
  // Written so that NaN is outside the range too.
  return amount !== null && amount >= 1 && amount <= maxAmountOf[measure];
}

/** Repetitions or seconds; which of the two, and its own limit, follow from the line's measure. */
export const amountSchema = z.int().min(1).max(maxAmountOf.seconds);

export const versionNumberSchema = z.int().min(1).max(MAX_VERSION_NUMBER);

/** An ISO weekday, Monday 1. */
export const weekdaySchema = z.int().min(1).max(7);

/** ISO weekdays, each at most once. */
export const weekdaysSchema = z
  .array(weekdaySchema)
  .refine((weekdays) => new Set(weekdays).size === weekdays.length);

type Keyed = { key: string };
type KeyedWorkout = Keyed & { blocks: (Keyed & { lines: Keyed[] })[] };

/** The limits on the lines of a workout and of the whole schema, and every key used once. */
function checkTotalsAndKeys(workouts: KeyedWorkout[], context: z.RefinementCtx): void {
  const keys = new Set<string>();
  let total = 0;
  let repeated = false;
  for (const [index, workout] of workouts.entries()) {
    const lines = workout.blocks.flatMap((block) => block.lines);
    if (lines.length > MAX_LINES_IN_WORKOUT) {
      context.addIssue({
        code: 'custom',
        path: [index],
        message: `A workout holds at most ${MAX_LINES_IN_WORKOUT} lines.`,
      });
    }
    total += lines.length;
    for (const { key } of [workout, ...workout.blocks, ...lines]) {
      repeated ||= keys.has(key);
      keys.add(key);
    }
  }
  if (total > MAX_LINES_IN_SCHEMA) {
    context.addIssue({
      code: 'custom',
      message: `A schema holds at most ${MAX_LINES_IN_SCHEMA} lines.`,
    });
  }
  if (repeated) {
    context.addIssue({ code: 'custom', message: 'Each key is used once in a schema.' });
  }
}

/** The workouts of a schema, within its limits, each line of the shape `line`. */
function workoutsOf<Line extends z.ZodType<Keyed>>(line: Line, minWorkouts: number) {
  const block = z.strictObject({
    key: idSchema,
    name: plainName,
    lines: z.array(line).min(1).max(MAX_LINES_IN_BLOCK),
  });
  const workout = z.strictObject({
    key: idSchema,
    name: plainName,
    weekdays: weekdaysSchema,
    blocks: z.array(block).min(1).max(MAX_BLOCKS_IN_WORKOUT),
  });
  return z.array(workout).min(minWorkouts).max(MAX_WORKOUTS).superRefine(checkTotalsAndKeys);
}

const inputLineSchema = z.strictObject({
  key: idSchema,
  exerciseId: idSchema,
  sets: setsSchema,
  amount: amountSchema,
  weightKg: weightKgSchema.nullable(),
});

const documentLineSchema = inputLineSchema.extend({ measure: z.enum(measures) });

/** `PUT /api/clients/:clientId/schema`; `basedOn` is the number of the version it was made from. */
export const schemaInputSchema = z.strictObject({
  basedOn: versionNumberSchema.nullable(),
  workouts: workoutsOf(inputLineSchema, 1),
});

export type SchemaInput = z.infer<typeof schemaInputSchema>;

/** A schema version as stored: each line also carries the measure it was saved with. */
export const schemaDocumentSchema = z.strictObject({
  workouts: workoutsOf(documentLineSchema, 1),
});

export type SchemaDocument = z.infer<typeof schemaDocumentSchema>;

/**
 * `GET` and `PUT /api/clients/:clientId/schema`. Each line's `exercise` is the library's exercise as
 * it is now; a client with no schema has no version and no workouts.
 */
export const schemaViewSchema = z.strictObject({
  version: z
    .strictObject({
      number: versionNumberSchema,
      savedBy: z.strictObject({ id: idSchema, name: z.string() }),
      savedAt: z.iso.datetime(),
    })
    .nullable(),
  workouts: workoutsOf(
    documentLineSchema.extend({
      exercise: z.strictObject({
        id: idSchema,
        name: z.string(),
        archived: z.boolean(),
        measure: z.enum(measures),
      }),
    }),
    0,
  ),
});

export type SchemaView = z.infer<typeof schemaViewSchema>;
