import { setupLinkOpenResponseSchema, type TokenRequest } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLinkToken } from '../../links/link-token.ts';
import { addressFor } from '../../session/guards.tsx';
import { holdsSession, useSession } from '../../session/session-provider.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import styles from './setup-link-page.module.css';

/**
 * The page a second-step setup email links to. It asks the server nothing as it opens: the link
 * is used only when the person presses the button, so that software which opens the links in an
 * email cannot use it up. The setup session the server then gives is asked for, and the person is
 * sent to the setup in place of this page. A person who is signed in already is told that going on
 * puts the link's account in that session's place.
 */
export function SetupLinkPage() {
  const { t } = useTranslation();
  const token = useLinkToken();
  const { state, refresh } = useSession();
  const navigate = useNavigate();
  const { failure, submit } = useSubmit();

  function open() {
    if (token === null) {
      return;
    }
    const body: TokenRequest = { token };
    void submit(async () => {
      await apiRequest(setupLinkOpenResponseSchema, '/links/setup/open', { method: 'POST', body });
      await refresh();
      await navigate(addressFor('setup'), { replace: true });
    });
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
            {holdsSession(state) && <p className={styles.text}>{t('links.replacesSession')}</p>}
            {failure !== null && <ErrorNotice code={failure} />}
            <div className={styles.actions}>
              <Button variant="primary" onClick={open}>
                {t('setupLink.submit')}
              </Button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
