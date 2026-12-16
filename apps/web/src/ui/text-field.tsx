import { type ReactNode, useId } from 'react';
import styles from './text-field.module.css';

interface TextFieldProps {
  label: string;
  type: 'text' | 'email' | 'password';
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  /** For a field that takes digits only: a phone then shows its keys for numbers. */
  inputMode?: 'numeric';
  /**
   * For words written to be read, such as an exercise's name: the browser's own capital,
   * correction and spelling check then stay, as in any text it is given.
   */
  prose?: boolean;
}

/** What keeps a field's text as typed: no correction, no capital, no spelling check. */
const asTyped = { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const;

/**
 * One input with its label above it; the value is the caller's, so a failed save keeps it. What
 * is typed stays as typed — no correction, no capital, no spelling check — for an address, a
 * password, a code or a link; a field told it holds `prose` leaves those to the browser.
 */
export function TextField({
  label,
  type,
  value,
  onChange,
  autoComplete,
  inputMode,
  prose = false,
}: TextFieldProps) {
  return (
    <Labelled label={label}>
      {(id) => (
        <input
          id={id}
          className={styles.input}
          type={type}
          value={value}
          autoComplete={autoComplete}
          inputMode={inputMode}
          {...(prose ? {} : asTyped)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Labelled>
  );
}

interface TextAreaProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/**
 * Text of more than one line with its label above it, such as an exercise's instructions, one tip
 * per line; the value is the caller's. It holds prose, so the browser's own capital, correction
 * and spelling check stay.
 */
export function TextArea({ label, value, onChange }: TextAreaProps) {
  return (
    <Labelled label={label}>
      {(id) => (
        <textarea
          id={id}
          className={`${styles.input} ${styles.multiline}`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Labelled>
  );
}

/** A field's label above what `children` makes of the id that ties the two together. */
function Labelled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children(id)}
    </div>
  );
}
