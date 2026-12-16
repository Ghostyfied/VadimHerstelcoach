import type { EmailRequest } from '@herstelcoach/shared';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { addressFor } from '../../session/guards.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { TextField } from '../../ui/text-field.tsx';
import styles from './password-reset.module.css';

/**
 * Asks for a reset link for an email address. The server answers every request it accepts the
 * same, whether the address has an account or not, and so does this screen: one message after
 * every such answer. The address is sent without the spaces around it and stays as typed, so that
 * a mistyped one can be corrected and sent again.
 */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { failure, submit } = useSubmit();

  function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: EmailRequest = { email: email.trim() };
    void submit(async () => {
      setSent(false);
      await apiRequest(null, '/password-resets', { method: 'POST', body });
      setSent(true);
    });
  }

  return (
    <div className={styles.page}>
      <PageHeading>{t('forgotPassword.heading')}</PageHeading>
      <Panel>
        {/* The browser's own checks would speak its language, not the app's: the server judges. */}
        <form className={styles.form} noValidate onSubmit={ask}>
          <p className={styles.text}>{t('forgotPassword.help')}</p>
          <TextField
            label={t('forgotPassword.email')}
            type="email"
            autoComplete="username"
            value={email}
            onChange={setEmail}
          />
          {failure !== null && <ErrorNotice code={failure} />}
          {sent && (
            <p className={styles.text} role="status">
              {t('forgotPassword.sent')}
            </p>
          )}
          <div className={styles.actions}>
            <Button variant="primary" type="submit">
              {t('forgotPassword.submit')}
            </Button>
            <Link to={addressFor('signed-out')}>{t('forgotPassword.toSignIn')}</Link>
          </div>
        </form>
      </Panel>
    </div>
  );
}
