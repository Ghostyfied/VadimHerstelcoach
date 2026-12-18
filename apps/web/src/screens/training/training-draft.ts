import {
  amountFits,
  type Language,
  type Measure,
  type Pain,
  type TrainingInput,
  type TrainingView,
  type WorkoutForTraining,
  weightKgSchema,
} from '@herstelcoach/shared';
import { locales } from '../../language/locales.ts';

type Line = WorkoutForTraining['workout']['blocks'][number]['lines'][number];
type PerformedLine = TrainingInput['lines'][number];
type PerformedSet = PerformedLine['sets'][number];
/** A line of a stored training: what it prescribed, and what was done. */
export type StoredLine = TrainingView['lines'][number];

/** What a line asks for: how it is measured, how many sets, and the amount and weight of each. */
export type Prescription = Pick<Line, 'measure' | 'sets' | 'amount' | 'weightKg'>;

/** The two fields of a set. */
export type SetField = 'amount' | 'weightKg';

/** The prescription of each field as the field shows it, in the client's language. */
export type PrescribedTexts = Readonly<Record<SetField, string>>;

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

const weightFormats: Readonly<Record<Language, Intl.NumberFormat>> = {
  nl: new Intl.NumberFormat(locales.nl, { maximumFractionDigits: 1 }),
  en: new Intl.NumberFormat(locales.en, { maximumFractionDigits: 1 }),
};

/** A weight as the client reads and writes it in `language`: `12,5` in Dutch, `12.5` in English. */
export function weightText(weightKg: number, language: Language): string {
  return weightFormats[language].format(weightKg);
}

/** The prescription of a set's fields as they show it; no weight for a line without one. */
export function prescribedTexts(prescription: Prescription, language: Language): PrescribedTexts {
  return {
    amount: String(prescription.amount),
    weightKg: prescription.weightKg === null ? '' : weightText(prescription.weightKg, language),
  };
}

/** What a stored line prescribed. */
export function prescriptionOfStored(line: StoredLine): Prescription {
  return { measure: line.measure, ...line.prescribed };
}

/**
 * A field of a stored set as the form opens it: left to follow the prescription on a done set that
 * holds it, as on a new line; else the stored value's text, also on a set not done.
 */
function storedField(
  value: number | null,
  prescribed: number | null,
  done: boolean,
  text: (value: number) => string,
): string | null {
  return value === null || (done && value === prescribed) ? null : text(value);
}

/**
 * A stored line as the form opens it to edit: each set done or not as stored and holding its stored
 * values, and effort and pain as stored. Sent unchanged, it sends what is stored.
 */
export function draftLineOfStored(line: StoredLine, language: Language): DraftLine {
  const { amount, weightKg } = line.prescribed;
  return {
    sets: line.sets.map((set) => ({
      amount: storedField(set.amount, amount, set.done, String),
      weightKg: storedField(set.weightKg, weightKg, set.done, (kg) => weightText(kg, language)),
      done: set.done,
    })),
    effort: line.effort,
    pain: line.pain,
  };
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

/**
 * What a field of `set` holds, as it is shown and as it is sent: what the client typed; else, while
 * the set is done, the prescription; else nothing.
 */
export function fieldText(set: DraftSet, field: SetField, prescribedText: string): string {
  return set[field] ?? (set.done ? prescribedText : '');
}

/** What a field's text sends: nothing for an empty field, its number, or `wrong` for no value it takes. */
export type FieldValue = number | null | 'wrong';

/** An amount: a whole number within the limit of the line's measure. */
export function amountIn(text: string, measure: Measure): FieldValue {
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  const amount = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return amountFits(amount, measure) ? amount : 'wrong';
}

/** A weight, written with a decimal comma or a decimal point. */
export function weightIn(text: string): FieldValue {
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  const weightKg = /^\d+([.,]\d+)?$/.test(trimmed) ? Number(trimmed.replace(',', '.')) : Number.NaN;
  return weightKgSchema.safeParse(weightKg).success ? weightKg : 'wrong';
}

/** A set as it is sent, or what keeps it from being sent: a field whose value is wrong. */
export interface CheckedSet {
  performed: PerformedSet | null;
  amountWrong: boolean;
  weightWrong: boolean;
}

/**
 * What `set` sends: what its fields hold (`fieldText`). A done set needs an amount, and on a weighed
 * line a weight; text that is no value the field takes is wrong whether the set is done or not.
 */
export function checkSet(
  set: DraftSet,
  prescription: Prescription,
  prescribed: PrescribedTexts,
): CheckedSet {
  const weighed = isWeighed(prescription.measure);
  const amount = amountIn(fieldText(set, 'amount', prescribed.amount), prescription.measure);
  const weightKg = weighed ? weightIn(fieldText(set, 'weightKg', prescribed.weightKg)) : null;
  const amountWrong = amount === 'wrong' || (set.done && amount === null);
  const weightWrong = weightKg === 'wrong' || (set.done && weighed && weightKg === null);
  if (amountWrong || weightWrong) {
    return { performed: null, amountWrong, weightWrong };
  }
  return { performed: { amount, weightKg, done: set.done }, amountWrong, weightWrong };
}

/** The line as it is sent, or `null` while a set of it holds a wrong value. */
export function performedLine(
  lineKey: string,
  line: DraftLine,
  prescription: Prescription,
  prescribed: PrescribedTexts,
): PerformedLine | null {
  const sets: PerformedSet[] = [];
  for (const set of line.sets) {
    const { performed } = checkSet(set, prescription, prescribed);
    if (performed === null) {
      return null;
    }
    sets.push(performed);
  }
  return { lineKey, effort: line.effort, pain: line.pain, sets };
}

/** A line of a form: its key and what it prescribes. */
export type KeyedPrescription = Prescription & { key: string };

/** What a form's lines send, or the key of the first line holding a value that keeps it from being sent. */
export type CheckedLines =
  | { sent: PerformedLine[]; wrongKey: null }
  | { sent: null; wrongKey: string };

/** The lines of a form as they are sent, in the form's order, each filled in as `draft` holds it. */
export function checkLines(
  lines: readonly KeyedPrescription[],
  draft: Readonly<Record<string, DraftLine>>,
  language: Language,
): CheckedLines {
  const sent: PerformedLine[] = [];
  for (const line of lines) {
    const performed = performedLine(
      line.key,
      draft[line.key],
      line,
      prescribedTexts(line, language),
    );
    if (performed === null) {
      return { sent: null, wrongKey: line.key };
    }
    sent.push(performed);
  }
  return { sent, wrongKey: null };
}
