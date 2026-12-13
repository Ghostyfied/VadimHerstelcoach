import type { ReactNode } from 'react';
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
