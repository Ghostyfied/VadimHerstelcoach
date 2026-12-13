import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordLengthOf,
  type TokenPasswordRequest,
} from '@herstelcoach/shared';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLinkToken } from '../../links/link-token.ts';
import { addressFor } from '../../session/guards.tsx';
import { useSession } from '../../session/session-provider.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { TextField } from '../../ui/text-field.tsx';
import { passwordResetDone } from '../sign-in/sign-in-page.tsx';
import styles from './password-reset.module.css';

const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };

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
  const [password, setPassword] = useState('');
  // The length is judged here, before anything is sent; every other refusal is the server's.
  const [wrongLength, setWrongLength] = useState(false);
  const { failure, submit } = useSubmit();

  function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (token === null) {
      return;
    }
    const tooShortOrLong = passwordLengthOf(password) !== 'ok';
    setWrongLength(tooShortOrLong);
    if (tooShortOrLong) {
      return;
    }
    const body: TokenPasswordRequest = { token, password };
    void submit(async () => {
      await apiRequest(null, '/links/password-reset/complete', { method: 'POST', body });
      setPassword('');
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
            <TextField
              label={t('resetPassword.password')}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
            />
            <p className={styles.text}>{t('newPassword.rule', lengths)}</p>
            {wrongLength ? (
              <p role="alert" className={styles.problem}>
                {t('newPassword.wrongLength', lengths)}
              </p>
            ) : (
              failure !== null && <ErrorNotice code={failure} />
            )}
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
