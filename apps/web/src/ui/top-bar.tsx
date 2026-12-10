import type { ReactNode } from 'react';
import styles from './top-bar.module.css';

export function TopBar({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className={styles.topBar}>
      <span className={styles.title}>{title}</span>
      {children}
    </header>
  );
}
