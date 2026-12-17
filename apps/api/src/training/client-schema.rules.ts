import type { Measure, SchemaDocument, SchemaInput } from '@herstelcoach/shared';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors.ts';

type Workout = SchemaDocument['workouts'][number];
type DocumentLine = Workout['blocks'][number]['lines'][number];
type InputLine = SchemaInput['workouts'][number]['blocks'][number]['lines'][number];

/** What the library holds of an exercise, by its id. */
export type ExerciseMeasures = ReadonlyMap<
  string,
  { readonly measure: Measure; readonly archived: boolean }
>;

const MAX_REPETITIONS = 300;
const MAX_SECONDS = 3600;

const maxAmountOf: Readonly<Record<Measure, number>> = {
  repetitions: MAX_REPETITIONS,
  weighted_repetitions: MAX_REPETITIONS,
  seconds: MAX_SECONDS,
};

/** Throws `InvalidInputError` when a key of a workout, block or line is used more than once. */
function checkKeysOnce(input: SchemaInput): void {
  const keys = new Set<string>();
  for (const workout of input.workouts) {
    for (const { key } of [workout, ...workout.blocks, ...workout.blocks.flatMap((b) => b.lines)]) {
      if (keys.has(key)) {
        throw new InvalidInputError('Each key is used once in a schema.');
      }
      keys.add(key);
    }
  }
}

/** The lines of `document` by their key. */
function linesByKey(document: SchemaDocument | null): Map<string, DocumentLine> {
  const lines = new Map<string, DocumentLine>();
  for (const workout of document?.workouts ?? []) {
    for (const block of workout.blocks) {
      for (const line of block.lines) {
        lines.set(line.key, line);
      }
    }
  }
  return lines;
}

/**
 * The measure of `line`: a kept line's own, an added line's from the library, where its exercise
 * must be and must not be archived.
 */
function measureOf(
  line: InputLine,
  newestLines: Map<string, DocumentLine>,
  exercises: ExerciseMeasures,
): Measure {
  const kept = newestLines.get(line.key);
  if (kept !== undefined && kept.exerciseId === line.exerciseId) {
    return kept.measure;
  }
  const exercise = exercises.get(line.exerciseId);
  if (exercise === undefined) {
    throw new NotFoundError('An exercise of the schema was not found.');
  }
  if (exercise.archived) {
    throw new ConflictError('An archived exercise cannot be added to a schema.');
  }
  return exercise.measure;
}

/** Whether `amount` is within the range of `measure`: 1–300 repetitions or 1–3,600 seconds. */
export function amountFits(amount: number | null, measure: Measure): boolean {
  // Written so that NaN is outside the range too.
  return amount !== null && amount >= 1 && amount <= maxAmountOf[measure];
}

/** Whether `weightKg` fits `measure`: a number for `weighted_repetitions`, null for the others. */
export function weightFits(weightKg: number | null, measure: Measure): boolean {
  return measure === 'weighted_repetitions'
    ? typeof weightKg === 'number' && Number.isFinite(weightKg)
    : weightKg === null;
}

/** Throws `InvalidInputError` when the line's amount or weight does not fit `measure`. */
function checkPrescription(line: InputLine, measure: Measure): void {
  if (!amountFits(line.amount, measure)) {
    throw new InvalidInputError('An amount is outside the range of its measure.');
  }
  if (!weightFits(line.weightKg, measure)) {
    throw new InvalidInputError('A weight is given exactly for a line with weight.');
  }
}

/**
 * The document `input` saves on top of `newest`, the client's newest version (null for the first
 * schema). A line `newest` has under the same key with the same exercise is kept with its own
 * measure; any other line is added and takes its measure from `exercises`. Throws
 * `InvalidInputError` for a key used twice or a prescription that does not fit the line's measure,
 * `NotFoundError` for an added line's exercise not in `exercises`, `ConflictError` for an archived one.
 * `input` has passed `schemaInputSchema`, which holds the limits that do not depend on a measure.
 */
export function settleLines(
  input: SchemaInput,
  newest: SchemaDocument | null,
  exercises: ExerciseMeasures,
): SchemaDocument {
  checkKeysOnce(input);
  const newestLines = linesByKey(newest);
  return {
    workouts: input.workouts.map((workout) => ({
      key: workout.key,
      name: workout.name,
      weekdays: workout.weekdays,
      blocks: workout.blocks.map((block) => ({
        key: block.key,
        name: block.name,
        lines: block.lines.map((line) => {
          const measure = measureOf(line, newestLines, exercises);
          checkPrescription(line, measure);
          return {
            key: line.key,
            exerciseId: line.exerciseId,
            measure,
            sets: line.sets,
            amount: line.amount,
            weightKg: line.weightKg,
          };
        }),
      })),
    })),
  };
}

/** The number of exercise lines in `workout`, over all its blocks. */
export function exerciseCount(workout: Workout): number {
  return workout.blocks.reduce((count, block) => count + block.lines.length, 0);
}
