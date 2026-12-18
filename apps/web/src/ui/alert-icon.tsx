import styles from './alert-icon.module.css';

/**
 * The concept's alert triangle, `size` pixels wide and high, in the colour of the text around it.
 * Decorative: the words beside it say what it marks, so screen readers pass it by.
 */
export function AlertIcon({ size }: { size: number }) {
  return (
    <svg
      className={styles.icon}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 3 2 20h20z" />
      <path d="M12 10v4M12 17h.01" />
    </svg>
  );
}
