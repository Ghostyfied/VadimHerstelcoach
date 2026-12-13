import {
  invitationAcceptResponseSchema,
  invitationInspectResponseSchema,
  type Language,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordLengthOf,
  type TokenPasswordRequest,
  type TokenRequest,
} from '@herstelcoach/shared';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { useLinkToken } from '../../links/link-token.ts';
import { addressFor } from '../../session/guards.tsx';
import { useSession } from '../../session/session-provider.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { TextField } from '../../ui/text-field.tsx';
import styles from './invitation-page.module.css';

/** What is known of the link: being asked about, usable, used up or unknown, or not asked yet. */
type LinkState =
  | { status: 'checking' }
  | { status: 'usable'; name: string; language: Language }
  | { status: 'invalid' }
  | { status: 'failed'; code: ApiErrorCode };

/** Why the password was not set: its length, judged here, or the server's answer. */
type Problem = { kind: 'length' } | { kind: 'failed'; code: ApiErrorCode } | null;

const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };

/**
 * The page an invitation's email links to. It asks the server about its link as it opens, which
 * uses nothing up, and shows the invited name and the account's language; the link is used only
 * when the person presses the button. The new password's length is checked here first, counted
 * as the server counts it. After the link is used, the session the server gave is asked for and
 * the person is sent to its address in place of this page.
 */
export function InvitationPage() {
  const token = useLinkToken();
  return token === null ? <LinkMissing /> : <Invitation token={token} />;
}

function LinkMissing() {
  const { t } = useTranslation();

  return (
    <div className={styles.page}>
      <PageHeading>{t('invitation.heading')}</PageHeading>
      <Panel>
        <p className={styles.text}>{t('links.missing')}</p>
      </Panel>
    </div>
  );
}

function Invitation({ token }: { token: string }) {
  const { t } = useTranslation();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [link, setLink] = useState<LinkState>({ status: 'checking' });
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<Problem>(null);
  const [sending, setSending] = useState(false);
  const asked = useRef(false);

  const inspect = useCallback(async () => {
    setLink({ status: 'checking' });
    try {
      const body: TokenRequest = { token };
      const { name, language } = await apiRequest(
        invitationInspectResponseSchema,
        '/links/invitation/inspect',
        { method: 'POST', body },
      );
      setLink({ status: 'usable', name, language });
    } catch (error) {
      const code = apiErrorCodeOf(error);
      setLink(code === 'link_invalid' ? { status: 'invalid' } : { status: 'failed', code });
    }
  }, [token]);

  // Once, also where React runs an effect twice.
  useEffect(() => {
    if (!asked.current) {
      asked.current = true;
      void inspect();
    }
  }, [inspect]);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) {
      return;
    }
    if (passwordLengthOf(password) !== 'ok') {
      setProblem({ kind: 'length' });
      return;
    }
    setSending(true);
    setProblem(null);
    try {
      const body: TokenPasswordRequest = { token, password };
      const { next } = await apiRequest(
        invitationAcceptResponseSchema,
        '/links/invitation/accept',
        { method: 'POST', body },
      );
      await refresh();
      await navigate(addressFor(next === 'home' ? 'full' : 'setup'), { replace: true });
    } catch (error) {
      const code = apiErrorCodeOf(error);
      if (code === 'link_invalid') {
        setLink({ status: 'invalid' });
      } else {
        setProblem({ kind: 'failed', code });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeading>{t('invitation.heading')}</PageHeading>
      <Panel>
        {link.status === 'checking' && <p className={styles.text}>{t('invitation.checking')}</p>}
        {link.status === 'invalid' && (
          <div className={styles.form}>
            <ErrorNotice code="link_invalid" />
            <Link to={addressFor('signed-out')}>{t('links.toSignIn')}</Link>
          </div>
        )}
        {link.status === 'failed' && (
          <div className={styles.form}>
            <ErrorNotice code={link.code} />
            <div className={styles.actions}>
              <Button variant="secondary" onClick={() => void inspect()}>
                {t('links.retry')}
              </Button>
            </div>
          </div>
        )}
        {link.status === 'usable' && (
          <form className={styles.form} noValidate onSubmit={(event) => void accept(event)}>
            <p className={styles.text}>{t('invitation.greeting', { name: link.name })}</p>
            <p className={styles.text}>
              {t('invitation.language', { language: t(`languages.${link.language}`) })}
            </p>
            <TextField
              label={t('invitation.password')}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
            />
            <p className={styles.text}>{t('newPassword.rule', lengths)}</p>
            {problem?.kind === 'length' && (
              <p role="alert" className={styles.problem}>
                {t('newPassword.wrongLength', lengths)}
              </p>
            )}
            {problem?.kind === 'failed' && <ErrorNotice code={problem.code} />}
            <div className={styles.actions}>
              <Button variant="primary" type="submit">
                {t('invitation.submit')}
              </Button>
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}
