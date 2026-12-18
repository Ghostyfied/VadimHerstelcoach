import {
  type Language,
  MAX_SETS,
  type Measure,
  type SchemaInput,
  type SchemaView,
  schemaInputSchema,
} from '@herstelcoach/shared';
import { amountIn, isWeighed, weightIn, weightText } from '../training/training-draft.ts';

type ViewLine = SchemaView['workouts'][number]['blocks'][number]['lines'][number];

/** A line's exercise as the library has it now: its name, archived mark and current measure. */
export type LineExercise = ViewLine['exercise'];

/** An ISO weekday, Monday 1. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type Direction = 'up' | 'down';

/** The three fields of a line's prescription. */
export type PrescriptionField = 'sets' | 'amount' | 'weightKg';

/**
 * A line as the practitioner edits it: its exercise, the measure it is recorded in, and its
 * prescription as the text typed in each field — the weight empty on a line without one.
 */
export interface DraftLine {
  key: string;
  exercise: LineExercise;
  measure: Measure;
  sets: string;
  amount: string;
  weightKg: string;
}

export interface DraftBlock {
  key: string;
  name: string;
  lines: DraftLine[];
}

export interface DraftWorkout {
  key: string;
  name: string;
  weekdays: number[];
  blocks: DraftBlock[];
}

/** The schema as the editor holds it until it is saved. */
export interface SchemaDraft {
  workouts: DraftWorkout[];
}

/**
 * What the editor does to its draft. A new workout, block or line takes the key the action carries,
 * which the editor makes with `crypto.randomUUID()`; `open` puts a whole draft in place of the one
 * held.
 */
export type SchemaDraftAction =
  | { type: 'open'; draft: SchemaDraft }
  | { type: 'addWorkout'; key: string }
  | { type: 'renameWorkout'; key: string; name: string }
  | { type: 'moveWorkout'; key: string; direction: Direction }
  | { type: 'removeWorkout'; key: string }
  | { type: 'toggleWeekday'; key: string; weekday: Weekday }
  | { type: 'addBlock'; workoutKey: string; key: string }
  | { type: 'renameBlock'; key: string; name: string }
  | { type: 'moveBlock'; key: string; direction: Direction }
  | { type: 'removeBlock'; key: string }
  | { type: 'addLine'; blockKey: string; key: string; exercise: LineExercise }
  | { type: 'moveLine'; key: string; direction: Direction }
  | { type: 'removeLine'; key: string }
  | { type: 'setPrescription'; key: string; field: PrescriptionField; text: string };

type Keyed = { key: string };

/** The schema of `view` as the editor opens it, each weight written in `language`. */
export function draftOf(view: SchemaView, language: Language): SchemaDraft {
  return {
    workouts: view.workouts.map((workout) => ({
      key: workout.key,
      name: workout.name,
      weekdays: workout.weekdays,
      blocks: workout.blocks.map((block) => ({
        key: block.key,
        name: block.name,
        lines: block.lines.map((line) => ({
          key: line.key,
          exercise: line.exercise,
          measure: line.measure,
          sets: String(line.sets),
          amount: String(line.amount),
          weightKg: line.weightKg === null ? '' : weightText(line.weightKg, language),
        })),
      })),
    })),
  };
}

/**
 * A new line of `exercise`, taking its measure, as the concept's editor starts one: three sets of 10
 * repetitions or 20 seconds, at 2 kg when weighed.
 */
function newLine(key: string, exercise: LineExercise): DraftLine {
  const { measure } = exercise;
  return {
    key,
    exercise: { id: exercise.id, name: exercise.name, archived: exercise.archived, measure },
    measure,
    sets: '3',
    amount: measure === 'seconds' ? '20' : '10',
    weightKg: isWeighed(measure) ? '2' : '',
  };
}

/** `items` with the item under `key` changed by `change`. */
function changed<Item extends Keyed>(items: Item[], key: string, change: (item: Item) => Item) {
  return items.map((item) => (item.key === key ? change(item) : item));
}

/** `items` with the item under `key` swapped with its neighbour; at the edge, as they are. */
function moved<Item extends Keyed>(items: Item[], key: string, direction: Direction): Item[] {
  const from = items.findIndex((item) => item.key === key);
  const to = from + (direction === 'up' ? -1 : 1);
  if (from === -1 || to < 0 || to >= items.length) {
    return items;
  }
  const next = [...items];
  [next[from], next[to]] = [items[to], items[from]];
  return next;
}

function removed<Item extends Keyed>(items: Item[], key: string): Item[] {
  return items.filter((item) => item.key !== key);
}

/** `draft` with the blocks of every workout changed by `change`. */
function withBlocks(draft: SchemaDraft, change: (blocks: DraftBlock[]) => DraftBlock[]) {
  return {
    workouts: draft.workouts.map((workout) => ({ ...workout, blocks: change(workout.blocks) })),
  };
}

/** `draft` with the lines of every block changed by `change`. */
function withLines(draft: SchemaDraft, change: (lines: DraftLine[]) => DraftLine[]) {
  return withBlocks(draft, (blocks) =>
    blocks.map((block) => ({ ...block, lines: change(block.lines) })),
  );
}

/** `weekdays` with `weekday` added in weekday order, or taken out when it is there. */
function toggled(weekdays: number[], weekday: Weekday): number[] {
  return weekdays.includes(weekday)
    ? weekdays.filter((day) => day !== weekday)
    : [...weekdays, weekday].sort((a, b) => a - b);
}

/**
 * `draft` after `action`. A key the draft does not hold changes nothing. A name or a prescription
 * is kept as typed, also when it is no value a save takes; `checkPrescription` and `toInput` judge it.
 */
export function schemaDraftReducer(draft: SchemaDraft, action: SchemaDraftAction): SchemaDraft {
  switch (action.type) {
    case 'open':
      return action.draft;
    case 'addWorkout':
      return {
        workouts: [...draft.workouts, { key: action.key, name: '', weekdays: [], blocks: [] }],
      };
    case 'renameWorkout':
      return {
        workouts: changed(draft.workouts, action.key, (workout) => ({
          ...workout,
          name: action.name,
        })),
      };
    case 'moveWorkout':
      return { workouts: moved(draft.workouts, action.key, action.direction) };
    case 'removeWorkout':
      return { workouts: removed(draft.workouts, action.key) };
    case 'toggleWeekday':
      return {
        workouts: changed(draft.workouts, action.key, (workout) => ({
          ...workout,
          weekdays: toggled(workout.weekdays, action.weekday),
        })),
      };
    case 'addBlock':
      return {
        workouts: changed(draft.workouts, action.workoutKey, (workout) => ({
          ...workout,
          blocks: [...workout.blocks, { key: action.key, name: '', lines: [] }],
        })),
      };
    case 'renameBlock':
      return withBlocks(draft, (blocks) =>
        changed(blocks, action.key, (block) => ({ ...block, name: action.name })),
      );
    case 'moveBlock':
      return withBlocks(draft, (blocks) => moved(blocks, action.key, action.direction));
    case 'removeBlock':
      return withBlocks(draft, (blocks) => removed(blocks, action.key));
    case 'addLine':
      return withBlocks(draft, (blocks) =>
        changed(blocks, action.blockKey, (block) => ({
          ...block,
          lines: [...block.lines, newLine(action.key, action.exercise)],
        })),
      );
    case 'moveLine':
      return withLines(draft, (lines) => moved(lines, action.key, action.direction));
    case 'removeLine':
      return withLines(draft, (lines) => removed(lines, action.key));
    case 'setPrescription':
      return withLines(draft, (lines) =>
        changed(lines, action.key, (line) => ({ ...line, [action.field]: action.text })),
      );
  }
}

/** A line's prescription as it is sent, or `null` while a field holds a wrong value, and which. */
export interface CheckedPrescription {
  prescription: { sets: number; amount: number; weightKg: number | null } | null;
  setsWrong: boolean;
  amountWrong: boolean;
  weightWrong: boolean;
}

/** A number of sets: a whole number from 1 to 10. */
function setsIn(text: string): number | null {
  const trimmed = text.trim();
  const sets = /^\d+$/.test(trimmed) ? Number(trimmed) : 0;
  return sets >= 1 && sets <= MAX_SETS ? sets : null;
}

/**
 * What `line` prescribes, judged by the line's own measure: its sets and amount are required and
 * within their limits, and a weighed line needs a weight; a line without one sends none, whatever
 * its weight field holds.
 */
export function checkPrescription(line: DraftLine): CheckedPrescription {
  const sets = setsIn(line.sets);
  const amount = amountIn(line.amount, line.measure);
  const weightKg = isWeighed(line.measure) ? weightIn(line.weightKg) : null;
  const weightWrong = weightKg === 'wrong' || (isWeighed(line.measure) && weightKg === null);
  const prescription =
    sets !== null && typeof amount === 'number' && weightKg !== 'wrong' && !weightWrong
      ? { sets, amount, weightKg }
      : null;
  return {
    prescription,
    setsWrong: sets === null,
    amountWrong: typeof amount !== 'number',
    weightWrong,
  };
}

/**
 * The whole schema as `PUT /clients/:clientId/schema` takes it, based on version `basedOn` (`null`
 * for a first schema), each key as the draft holds it; or `null` when the draft is no schema the
 * save takes: a wrong prescription, a name the shared rule refuses, a workout with no block, a
 * block with no line, no workout at all, or a limit of the shared schema passed.
 */
export function toInput(draft: SchemaDraft, basedOn: number | null): SchemaInput | null {
  const candidate = {
    basedOn,
    workouts: draft.workouts.map((workout) => ({
      key: workout.key,
      name: workout.name,
      weekdays: workout.weekdays,
      blocks: workout.blocks.map((block) => ({
        key: block.key,
        name: block.name,
        // A line with a wrong prescription is sent as null, which the parse below refuses.
        lines: block.lines.map((line) => {
          const { prescription } = checkPrescription(line);
          return prescription && { key: line.key, exerciseId: line.exercise.id, ...prescription };
        }),
      })),
    })),
  };
  const parsed = schemaInputSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
