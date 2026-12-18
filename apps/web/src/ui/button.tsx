import type { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './button.module.css';
import screenReader from './screen-reader.module.css';

/** A button's size: the default, or the large one of a card's one action, across its width. */
type Size = 'default' | 'large';

function classOf(variant: 'primary' | 'secondary', size: Size): string {
  const base = `${styles.button} ${styles[variant]}`;
  return size === 'large' ? `${base} ${styles.large}` : base;
}

type ButtonProps = {
  variant: 'primary' | 'secondary';
  /** Whether it is out of use for now, as while what it started is still under way. */
  disabled?: boolean;
  /** For a button that shows and hides a part of the page: whether that part is shown. */
  expanded?: boolean;
  size?: Size;
  children: ReactNode;
} & (
  | { type?: 'button'; onClick: () => void }
  // A submit button acts through its form's submit handler, so a click handler is its own choice.
  | { type: 'submit'; onClick?: () => void }
);

export function Button({
  variant,
  type = 'button',
  disabled = false,
  expanded,
  size = 'default',
  onClick,
  children,
}: ButtonProps) {
  return (
    <button
      type={type}
      className={classOf(variant, size)}
      disabled={disabled}
      aria-expanded={expanded}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface LinkButtonProps {
  variant: 'primary' | 'secondary';
  /** The address within the app it opens. */
  to: string;
  /** The history state it hands the page it opens. */
  state?: unknown;
  size?: Size;
  children: ReactNode;
}

/** A link that looks like the button of `variant`, for an action that opens another page. */
export function LinkButton({ variant, to, state, size = 'default', children }: LinkButtonProps) {
  return (
    <Link className={classOf(variant, size)} to={to} state={state}>
      {children}
    </Link>
  );
}

interface FileButtonProps {
  variant: 'primary' | 'secondary';
  /** The kinds of file the browser offers, as the file input's `accept`. */
  accept: string;
  /** Whether a phone offers its camera to make the file, as the file input's `capture`. */
  capture?: boolean;
  /** Takes the file chosen; each choice hands its file once, the same file chosen again too. */
  onChoose: (file: File) => void;
  children: ReactNode;
}

/**
 * A control that looks like the button of `variant` and opens the browser's choice of one file: a
 * label around a file input that the keyboard and a screen reader reach and the eye does not see,
 * so the words are the app's own and not the browser's.
 */
export function FileButton({
  variant,
  accept,
  capture = false,
  onChoose,
  children,
}: FileButtonProps) {
  return (
    <label className={`${classOf(variant, 'default')} ${styles.file}`}>
      <input
        type="file"
        className={screenReader.only}
        accept={accept}
        capture={capture}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Emptied, so that choosing the same file again is a change the input reports.
          event.target.value = '';
          if (file !== undefined) {
            onChoose(file);
          }
        }}
      />
      {children}
    </label>
  );
}
