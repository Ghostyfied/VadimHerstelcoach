import { type SignInRequest, signInResponseSchema } from '@herstelcoach/shared';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useSession } from '../../session/session-provider.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { TextField } from '../../ui/text-field.tsx';
import styles from './sign-in-page.module.css';

/**
 * The state with which a page that has just reset a password sends the person here: the screen
 * then says that the password was changed. It holds nothing else, and nothing secret.
 */
export const passwordResetDone = { passwordReset: 'done' } as const;

function cameFromReset(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'passwordReset' in state &&
    state.passwordReset === passwordResetDone.passwordReset
  );
}

/**
 * Email address and password. A session made by the sign-in is learnt by asking for the session
 * again, after which the guards send the person on; a failure keeps what was typed, and the
 * message that a setup link was sent keeps the address alone. After a password reset it says the
 * password was changed, until the person signs in.
 */
export function SignInPage() {
  const { t } = useTranslation();
  const { refresh } = useSession();
  const location = useLocation();
  const [resetDone, setResetDone] = useState(() => cameFromReset(location.state));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const { failure, submit } = useSubmit();

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: SignInRequest = { email, password };
    setResetDone(false);
    void submit(async () => {
      setLinkSent(false);
      const { next } = await apiRequest(signInResponseSchema, '/auth/sign-in', {
        method: 'POST',
        body,
      });
      if (next === 'setup-link-sent') {
        setLinkSent(true);
        // Nothing follows on this screen, which may stay open: the password does not stay in it.
        setPassword('');
      } else {
        await refresh();
      }
    });
  }

  return (
    <div className={styles.page}>
      <PageHeading>{t('signIn.heading')}</PageHeading>
      <Panel>
        {/* The browser's own checks would speak its language, not the app's: the server judges. */}
        <form className={styles.form} noValidate onSubmit={signIn}>
          {resetDone && (
            <p className={styles.message} role="status">
              {t('signIn.passwordReset')}
            </p>
          )}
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
          {failure !== null && <ErrorNotice code={failure} />}
          {linkSent && (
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
