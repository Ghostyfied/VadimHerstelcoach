import { practiceSettingsSchema } from '@herstelcoach/shared';
import { useId } from 'react';
import styles from './marked-field.module.css';

/** The whole number `text` holds, written in digits only, else `null`. */
export function wholeNumberIn(text: string): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

const daysSchema = practiceSettingsSchema.shape.inactivityDays;

/** The inactivity days `text` holds: a whole number the shared schemas take, 1 to 90, else `null`. */
export function daysIn(text: string): number | null {
  const parsed = daysSchema.safeParse(wholeNumberIn(text));
  return parsed.success ? parsed.data : null;
}

interface WholeNumberFieldProps {
  label: string;
  /** The unit beside the field for a count, such as "day" for 1 and "days" otherwise. */
  unitOf: (count: number) => string;
  text: string;
  onChange: (text: string) => void;
  /** Whether what is typed was refused: the field is then marked. */
  wrong: boolean;
  /** The count the unit agrees with while the field holds no whole number. */
  fallback: number;
}

/**
 * A field for a whole number with its label above it and its unit beside it, holding the text
 * typed; the unit agrees with the number typed. A refused value is marked, on the field's outline
 * and to a screen reader.
 */
export function WholeNumberField({
  label,
  unitOf,
  text,
  onChange,
  wrong,
  fallback,
}: WholeNumberFieldProps) {
  const id = useId();

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <span className={styles.entry}>
        <input
          id={id}
          className={`${styles.input} ${styles.number}${wrong ? ` ${styles.wrong}` : ''}`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-invalid={wrong || undefined}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
        <span className={styles.unit}>{unitOf(wholeNumberIn(text) ?? fallback)}</span>
      </span>
    </div>
  );
}
