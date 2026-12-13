import type { TokenPasswordRequest } from '@herstelcoach/shared';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLinkToken } from '../../links/link-token.ts';
import { addressFor } from '../../session/guards.tsx';
import { useSession } from '../../session/session-provider.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { NewPasswordField, useNewPassword } from '../../ui/new-password-field.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { passwordResetDone } from '../sign-in/sign-in-page.tsx';
import styles from './password-reset.module.css';

/**
 * The page a password-reset email links to. It asks the server nothing as it opens: the link is
 * used only when the person presses the button, so that software which opens the links in an
 * email cannot use it up. The new password's length is checked here first, counted as the server
 * counts it. A completed reset gives no session and ends every session of the account, so the
 * session is asked for again before the person is sent to sign in, in place of this page.
 */
export function ResetPasswordPage() {
  const { t } = useTranslation();
  const token = useLinkToken();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const password = useNewPassword();
  const { failure, submit } = useSubmit();

  function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (token === null || !password.hasRightLength()) {
      return;
    }
    const body: TokenPasswordRequest = { token, password: password.value };
    void submit(async () => {
      await apiRequest(null, '/links/password-reset/complete', { method: 'POST', body });
      password.setValue('');
      await refresh();
      await navigate(addressFor('signed-out'), { replace: true, state: passwordResetDone });
    });
  }

  const newLink = <Link to="/forgot-password">{t('resetPassword.newLink')}</Link>;

  return (
    <div className={styles.page}>
      <PageHeading>{t('resetPassword.heading')}</PageHeading>
      <Panel>
        {token === null ? (
          <div className={styles.form}>
            <p className={styles.text}>{t('links.missing')}</p>
            {newLink}
          </div>
        ) : failure === 'link_invalid' ? (
          <div className={styles.form}>
            <ErrorNotice code="link_invalid" />
            <div className={styles.actions}>
              {newLink}
              <Link to={addressFor('signed-out')}>{t('links.toSignIn')}</Link>
            </div>
          </div>
        ) : (
          <form className={styles.form} noValidate onSubmit={reset}>
            <NewPasswordField label={t('resetPassword.password')} password={password} />
            {!password.wrongLength && failure !== null && <ErrorNotice code={failure} />}
            <div className={styles.actions}>
              <Button variant="primary" type="submit">
                {t('resetPassword.submit')}
              </Button>
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}
