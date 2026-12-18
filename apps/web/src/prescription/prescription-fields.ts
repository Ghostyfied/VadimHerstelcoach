import { amountFits, type Language, type Measure, weightKgSchema } from '@herstelcoach/shared';
import { locales } from '../language/locales.ts';

// The fields of a prescription — an amount and a weight — as they are shown and read back, shared by
// the training form and the schema editor.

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
