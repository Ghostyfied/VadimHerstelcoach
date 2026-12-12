import { type SignInRequest, signInResponseSchema } from '@herstelcoach/shared';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { useSession } from '../../session/session-provider.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { TextField } from '../../ui/text-field.tsx';
import styles from './sign-in-page.module.css';

type Outcome = { kind: 'failed'; code: ApiErrorCode } | { kind: 'setup-link-sent' } | null;

/**
 * Email address and password. A session made by the sign-in is learnt by asking for the session
 * again, after which the guards send the person on; a failure keeps what was typed, and the
 * message that a setup link was sent keeps the address alone.
 */
export function SignInPage() {
  const { t } = useTranslation();
  const { refresh } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [sending, setSending] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) {
      return;
    }
    setSending(true);
    try {
      const body: SignInRequest = { email, password };
      const { next } = await apiRequest(signInResponseSchema, '/auth/sign-in', {
        method: 'POST',
        body,
      });
      if (next === 'setup-link-sent') {
        setOutcome({ kind: 'setup-link-sent' });
        // Nothing follows on this screen, which may stay open: the password does not stay in it.
        setPassword('');
      } else {
        setOutcome(null);
        await refresh();
      }
    } catch (error) {
      setOutcome({ kind: 'failed', code: apiErrorCodeOf(error) });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeading>{t('signIn.heading')}</PageHeading>
      <Panel>
        {/* The browser's own checks would speak its language, not the app's: the server judges. */}
        <form className={styles.form} noValidate onSubmit={(event) => void signIn(event)}>
          <TextField
            label={t('signIn.email')}
            type="email"
            autoComplete="username"
            value={email}
            onChange={setEmail}
          />
          <TextField
            label={t('signIn.password')}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
          />
          {outcome?.kind === 'failed' && <ErrorNotice code={outcome.code} />}
          {outcome?.kind === 'setup-link-sent' && (
            <p className={styles.message} role="status">
              {t('signIn.setupLinkSent')}
            </p>
          )}
          <div className={styles.actions}>
            <Button variant="primary" type="submit">
              {t('signIn.submit')}
            </Button>
            <Link to="/forgot-password">{t('signIn.forgotPassword')}</Link>
          </div>
        </form>
      </Panel>
    </div>
  );
}
