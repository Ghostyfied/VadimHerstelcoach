import {
  amountSchema,
  type Measure,
  type Pain,
  type TrainingInput,
  weightKgSchema,
} from '@herstelcoach/shared';

type PerformedLine = TrainingInput['lines'][number];
type PerformedSet = PerformedLine['sets'][number];

/** What a line asks for: how it is measured, how many sets, and the amount and weight of each. */
export interface Prescription {
  measure: Measure;
  sets: number;
  amount: number;
  weightKg: number | null;
}

/**
 * A set as the client fills it in: the text typed in each field, `null` while the client has not
 * touched it; and whether the set was done.
 */
export interface DraftSet {
  amount: string | null;
  weightKg: string | null;
  done: boolean;
}

/** A line as the client fills it in: its sets, and effort and pain, unset until the client sets them. */
export interface DraftLine {
  sets: DraftSet[];
  effort: number | null;
  pain: Pain | null;
}

/** Whether a line of `measure` has a weight beside its amount. */
export function isWeighed(measure: Measure): boolean {
  return measure === 'weighted_repetitions';
}

/** A new line: one done set per prescribed set, each holding the prescription, and no effort or pain. */
export function draftLineOf(prescription: Prescription): DraftLine {
  return {
    sets: Array.from({ length: prescription.sets }, () => ({
      amount: null,
      weightKg: null,
      done: true,
    })),
    effort: null,
    pain: null,
  };
}

/** `line` with the set at `index` changed by `change`. */
export function withSet(line: DraftLine, index: number, change: Partial<DraftSet>): DraftLine {
  return {
    ...line,
    sets: line.sets.map((set, at) => (at === index ? { ...set, ...change } : set)),
  };
}

/** Whether every set of `line` is marked not done. */
export function isLineNotDone(line: DraftLine): boolean {
  return line.sets.every((set) => !set.done);
}

/** `line` with every set marked not done, or, when all of them already are, every set done again. */
export function withLineNotDone(line: DraftLine): DraftLine {
  const done = isLineNotDone(line);
  return { ...line, sets: line.sets.map((set) => ({ ...set, done })) };
}

/** What a field's text sends: nothing for an empty field, its number, or `undefined` for text that is no value it takes. */
type Read = number | null | undefined;

function amountIn(text: string): Read {
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = amountSchema.safeParse(/^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN);
  return parsed.success ? parsed.data : undefined;
}

/** A weight, written with a decimal comma or a decimal point. */
function weightIn(text: string): Read {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') {
    return null;
  }
  const parsed = weightKgSchema.safeParse(
    /^\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN,
  );
  return parsed.success ? parsed.data : undefined;
}

/** A set as it is sent, or what keeps it from being sent: a field whose value is wrong. */
export interface CheckedSet {
  performed: PerformedSet | null;
  amountWrong: boolean;
  weightWrong: boolean;
}

/**
 * What `set` sends. A field the client did not touch sends the prescription while the set is done
 * and nothing while it is not; a field the client typed in sends what was typed. A done set needs
 * an amount, and on a weighed line a weight; text that is no value is wrong whether the set is done
 * or not.
 */
export function checkSet(set: DraftSet, prescription: Prescription): CheckedSet {
  const weighed = isWeighed(prescription.measure);
  const amount: Read =
    set.amount !== null ? amountIn(set.amount) : set.done ? prescription.amount : null;
  const weightKg: Read = !weighed
    ? null
    : set.weightKg !== null
      ? weightIn(set.weightKg)
      : set.done
        ? prescription.weightKg
        : null;
  const amountWrong = amount === undefined || (set.done && amount === null);
  const weightWrong = weightKg === undefined || (set.done && weighed && weightKg === null);
  if (amount === undefined || weightKg === undefined || amountWrong || weightWrong) {
    return { performed: null, amountWrong, weightWrong };
  }
  return { performed: { amount, weightKg, done: set.done }, amountWrong, weightWrong };
}

/** The line as it is sent, or `null` while a set of it holds a wrong value. */
export function performedLine(
  lineKey: string,
  line: DraftLine,
  prescription: Prescription,
): PerformedLine | null {
  const sets: PerformedSet[] = [];
  for (const set of line.sets) {
    const { performed } = checkSet(set, prescription);
    if (performed === null) {
      return null;
    }
    sets.push(performed);
  }
  return { lineKey, effort: line.effort, pain: line.pain, sets };
}
