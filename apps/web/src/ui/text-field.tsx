import { useId } from 'react';
import styles from './text-field.module.css';

interface TextFieldProps {
  label: string;
  type: 'text' | 'email' | 'password';
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  /** For a field that takes digits only: a phone then shows its keys for numbers. */
  inputMode?: 'numeric';
}

/**
 * One input with its label above it; the value is the caller's, so a failed save keeps it. What
 * is typed stays as typed — no correction, no capital, no spelling check: the fields so far take
 * an address, a password or a code.
 */
export function TextField({
  label,
  type,
  value,
  onChange,
  autoComplete,
  inputMode,
}: TextFieldProps) {
  const id = useId();

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        type={type}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
