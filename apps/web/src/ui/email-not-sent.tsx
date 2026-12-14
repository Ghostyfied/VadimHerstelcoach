import { useTranslation } from 'react-i18next';
import { Button } from './button.tsx';
import styles from './email-not-sent.module.css';
import { Notice } from './error-notice.tsx';

/**
 * After an invitation answered `emailSent: false`: the invitation is stored and its email was not
 * sent. Says so, with a button that sends it again; what the button sends is the caller's.
 */
export function EmailNotSent({ onResend }: { onResend: () => void }) {
  const { t } = useTranslation();

  return (
    <div className={styles.notSent}>
      <Notice>{t('emailNotSent.text')}</Notice>
      <div>
        <Button variant="secondary" onClick={onResend}>
          {t('emailNotSent.resend')}
        </Button>
      </div>
    </div>
  );
}
