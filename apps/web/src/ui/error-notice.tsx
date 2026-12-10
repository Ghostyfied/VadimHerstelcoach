import { useTranslation } from 'react-i18next';
import type { ApiErrorCode } from '../api/api-client.ts';
import styles from './error-notice.module.css';

/** The translated text for an error's code; an error answer's own message is never shown. */
export function ErrorNotice({ code }: { code: ApiErrorCode }) {
  const { t } = useTranslation();

  return (
    <p role="alert" className={styles.notice}>
      {t(`errors.${code}`)}
    </p>
  );
}
