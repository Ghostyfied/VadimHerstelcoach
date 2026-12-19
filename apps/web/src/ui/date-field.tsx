import { FIRST_DATE, LAST_DATE } from '@herstelcoach/shared';
import { useId } from 'react';
import styles from './marked-field.module.css';

interface DateFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Whether the day entered was refused: the field is then marked. */
  wrong: boolean;
}

/**
 * A day picked or typed, with its label above it, offering the days the shared date schema takes.
 * A refused day is marked, on the field's outline and to a screen reader.
 */
export function DateField({ label, value, onChange, wrong }: DateFieldProps) {
  const id = useId();

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={wrong ? `${styles.input} ${styles.wrong}` : styles.input}
        type="date"
        min={FIRST_DATE}
        max={LAST_DATE}
        aria-invalid={wrong || undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
