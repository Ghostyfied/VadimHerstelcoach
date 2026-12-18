import {
  amountFits,
  type Measure,
  type Pain,
  type SchemaDocument,
  type TrainingEdit,
  type TrainingInput,
} from '@herstelcoach/shared';
import { InvalidInputError, NotFoundError } from '../errors.ts';
import { weightFits } from './client-schema.rules.ts';
import type { LocalDay } from './today.rules.ts';

type PerformedLine = TrainingInput['lines'][number];
type PerformedSet = PerformedLine['sets'][number];

/** Each exercise's name as the library holds it now, by the exercise's id. */
export type ExerciseNames = ReadonlyMap<string, { readonly name: string }>;

export type NewTrainingSet = {
  readonly position: number;
  readonly amount: number | null;
  readonly weightKg: number | null;
  readonly done: boolean;
  readonly asPrescribed: boolean;
};

export type NewTrainingLine = {
  readonly position: number;
  readonly lineKey: string;
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly measure: Measure;
  readonly prescribedSets: number;
  readonly prescribedAmount: number;
  readonly prescribedWeightKg: number | null;
  readonly effort: number | null;
  readonly pain: Pain | null;
  readonly sets: readonly NewTrainingSet[];
};

/** A training's rows as "done" stores them, but for its organisation, client and version. */
export type NewTraining = {
  readonly requestId: string;
  readonly workoutKey: string;
  readonly workoutName: string;
  readonly loggedAt: Date;
  readonly loggedOn: string;
  readonly note: string | null;
  readonly lines: readonly NewTrainingLine[];
};

/** What an edit is checked against: a stored training's note, and its lines and sets in order. */
export type StoredTraining = {
  readonly note: string | null;
  readonly lines: readonly {
    readonly lineKey: string;
    readonly measure: Measure;
    readonly effort: number | null;
    readonly pain: Pain | null;
    readonly sets: readonly {
      readonly amount: number | null;
      readonly weightKg: number | null;
      readonly done: boolean;
      readonly asPrescribed: boolean;
    }[];
  }[];
};

/** An edit's changes: the note, and only the lines and sets that changed. */
export type TrainingChanges = {
  readonly editedAt: Date;
  readonly note: string | null;
  readonly lines: readonly {
    readonly lineKey: string;
    readonly effort: number | null;
    readonly pain: Pain | null;
  }[];
  readonly sets: readonly ({ readonly lineKey: string } & NewTrainingSet)[];
};

/**
 * Each of `lines` with the performed line sent for it, in the order of `lines`. Throws
 * `NotFoundError` for a performed line whose key is not one of them, and `InvalidInputError` for
 * a line sent twice, a line not sent, or a line sent with another number of sets.
 */
function pairLines<Line>(
  lines: readonly Line[],
  performed: readonly PerformedLine[],
  keyOf: (line: Line) => string,
  setCountOf: (line: Line) => number,
): [Line, PerformedLine][] {
  const setCounts = new Map(lines.map((line) => [keyOf(line), setCountOf(line)]));
  const byKey = new Map<string, PerformedLine>();
  for (const line of performed) {
    const setCount = setCounts.get(line.lineKey);
    if (setCount === undefined) {
      throw new NotFoundError('A line of the training was not found.');
    }
    if (byKey.has(line.lineKey)) {
      throw new InvalidInputError('Each line is sent once.');
    }
    if (line.sets.length !== setCount) {
      throw new InvalidInputError('A line is sent with its number of sets.');
    }
    byKey.set(line.lineKey, line);
  }
  return lines.map((line) => {
    const sent = byKey.get(keyOf(line));
    if (sent === undefined) {
      throw new InvalidInputError('Every line of the training is sent.');
    }
    return [line, sent];
  });
}

/**
 * Throws `InvalidInputError` when `set` does not fit `measure`: a done set needs an amount in range,
 * and a weight exactly on a `weighted_repetitions` line; a set not done may leave either out.
 */
function checkSet(set: PerformedSet, measure: Measure): void {
  const amountOk = (!set.done && set.amount === null) || amountFits(set.amount, measure);
  if (!amountOk) {
    throw new InvalidInputError('An amount is outside the range of its line.');
  }
  const weightOk = (!set.done && set.weightKg === null) || weightFits(set.weightKg, measure);
  if (!weightOk) {
    throw new InvalidInputError('A weight is given only for a line with weight.');
  }
}

/** The note as stored: an empty one is no note, so an untouched note field never reads as a change. */
function noteOf(note: string | null): string | null {
  return note === '' ? null : note;
}

/**
 * The rows of a training of the workout of `workoutKey` in `document`, the version it was opened
 * on: the workout's name, each exercise's name from `exercises`, and each line's measure and
 * prescription copied; each set as sent, as prescribed when it is done with the prescribed values.
 * Throws `NotFoundError` for an unknown workout or line key and `InvalidInputError` for any other
 * difference from the workout. `input` has passed `trainingInputSchema`.
 */
export function buildTraining(
  document: SchemaDocument,
  workoutKey: string,
  input: TrainingInput,
  exercises: ExerciseNames,
  today: LocalDay,
  now: Date,
): NewTraining {
  const workout = document.workouts.find((each) => each.key === workoutKey);
  if (workout === undefined) {
    throw new NotFoundError('The workout was not found.');
  }
  const pairs = pairLines(
    workout.blocks.flatMap((block) => block.lines),
    input.lines,
    (line) => line.key,
    (line) => line.sets,
  );
  return {
    requestId: input.requestId,
    workoutKey: workout.key,
    workoutName: workout.name,
    loggedAt: now,
    loggedOn: today.date,
    note: noteOf(input.note),
    lines: pairs.map(([line, performed], index) => {
      const exercise = exercises.get(line.exerciseId);
      if (exercise === undefined) {
        throw new Error('An exercise of the version was not given its name.');
      }
      return {
        position: index + 1,
        lineKey: line.key,
        exerciseId: line.exerciseId,
        exerciseName: exercise.name,
        measure: line.measure,
        prescribedSets: line.sets,
        prescribedAmount: line.amount,
        prescribedWeightKg: line.weightKg,
        effort: performed.effort,
        pain: performed.pain,
        sets: performed.sets.map((set, at) => {
          checkSet(set, line.measure);
          return {
            position: at + 1,
            amount: set.amount,
            weightKg: set.weightKg,
            done: set.done,
            asPrescribed: set.done && set.amount === line.amount && set.weightKg === line.weightKg,
          };
        }),
      };
    }),
  };
}

/**
 * The changes `edit` makes to `stored`, checked by the rules of a new training against each line's
 * stored measure, or null when it changes nothing. A set whose amount, weight or done mark changed
 * is no longer as prescribed; no set becomes so. `edit` has passed `trainingEditSchema`.
 */
export function applyEdit(
  stored: StoredTraining,
  edit: TrainingEdit,
  now: Date,
): TrainingChanges | null {
  const pairs = pairLines(
    stored.lines,
    edit.lines,
    (line) => line.lineKey,
    (line) => line.sets.length,
  );
  const lines: TrainingChanges['lines'][number][] = [];
  const sets: TrainingChanges['sets'][number][] = [];
  for (const [line, edited] of pairs) {
    if (edited.effort !== line.effort || edited.pain !== line.pain) {
      lines.push({ lineKey: line.lineKey, effort: edited.effort, pain: edited.pain });
    }
    // pairLines has checked that the edited line has as many sets as the stored one.
    for (const [index, before] of line.sets.entries()) {
      const set = edited.sets[index];
      checkSet(set, line.measure);
      if (
        set.amount !== before.amount ||
        set.weightKg !== before.weightKg ||
        set.done !== before.done
      ) {
        sets.push({
          lineKey: line.lineKey,
          position: index + 1,
          amount: set.amount,
          weightKg: set.weightKg,
          done: set.done,
          asPrescribed: false,
        });
      }
    }
  }
  const note = noteOf(edit.note);
  if (note === stored.note && lines.length === 0 && sets.length === 0) {
    return null;
  }
  return { editedAt: now, note, lines, sets };
}
