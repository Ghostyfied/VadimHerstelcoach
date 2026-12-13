import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiErrorCode } from '../api/api-client.ts';
import styles from './error-notice.module.css';

/** A text that says something was refused or went wrong, announced as it appears. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className={styles.notice}>
      {children}
    </p>
  );
}

/** The translated text for an error's code; an error answer's own message is never shown. */
export function ErrorNotice({ code }: { code: ApiErrorCode }) {
  const { t } = useTranslation();

  return <Notice>{t(`errors.${code}`)}</Notice>;
}
