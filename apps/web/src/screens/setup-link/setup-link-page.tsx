import { setupLinkOpenResponseSchema, type TokenRequest } from '@herstelcoach/shared';
import { useState } from 'react';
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
import styles from './setup-link-page.module.css';

/**
 * The page a second-step setup email links to. It asks the server nothing as it opens: the link
 * is used only when the person presses the button, so that software which opens the links in an
 * email cannot use it up. The setup session the server then gives is asked for, and the person is
 * sent to the setup in place of this page.
 */
export function SetupLinkPage() {
  const { t } = useTranslation();
  const token = useLinkToken();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [failure, setFailure] = useState<ApiErrorCode | null>(null);
  const [sending, setSending] = useState(false);

  async function open() {
    if (token === null || sending) {
      return;
    }
    setSending(true);
    setFailure(null);
    try {
      const body: TokenRequest = { token };
      await apiRequest(setupLinkOpenResponseSchema, '/links/setup/open', { method: 'POST', body });
      await refresh();
      await navigate(addressFor('setup'), { replace: true });
    } catch (error) {
      setFailure(apiErrorCodeOf(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={styles.page}>
      <PageHeading>{t('setupLink.heading')}</PageHeading>
      <Panel>
        {token === null ? (
          <p className={styles.text}>{t('links.missing')}</p>
        ) : failure === 'link_invalid' ? (
          <div className={styles.content}>
            <ErrorNotice code="link_invalid" />
            <Link to={addressFor('signed-out')}>{t('links.toSignIn')}</Link>
          </div>
        ) : (
          <div className={styles.content}>
            <p className={styles.text}>{t('setupLink.help')}</p>
            {failure !== null && <ErrorNotice code={failure} />}
            <div className={styles.actions}>
              <Button variant="primary" onClick={() => void open()}>
                {t('setupLink.submit')}
              </Button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
