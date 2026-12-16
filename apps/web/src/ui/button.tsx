import type { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './button.module.css';

type ButtonProps = {
  variant: 'primary' | 'secondary';
  children: ReactNode;
} & (
  | { type?: 'button'; onClick: () => void }
  // A submit button acts through its form's submit handler, so a click handler is its own choice.
  | { type: 'submit'; onClick?: () => void }
);

export function Button({ variant, type = 'button', onClick, children }: ButtonProps) {
  return (
    <button type={type} className={`${styles.button} ${styles[variant]}`} onClick={onClick}>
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
  children: ReactNode;
}

/** A link that looks like the button of `variant`, for an action that opens another page. */
export function LinkButton({ variant, to, state, children }: LinkButtonProps) {
  return (
    <Link className={`${styles.button} ${styles[variant]}`} to={to} state={state}>
      {children}
    </Link>
  );
}
