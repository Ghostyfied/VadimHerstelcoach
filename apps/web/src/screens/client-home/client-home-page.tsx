import { clientSummaryResponseSchema } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useMe } from '../../session/session-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import styles from './client-home-page.module.css';

/**
 * A client's start page: a greeting by name, and the practitioners of their treatment team with
 * their role labels, from the client's own summary. A session that is over when the summary is
 * asked for is asked for again, and the guards send the person on.
 */
export function ClientHomePage() {
  const { t } = useTranslation();
  const me = useMe();
  const { state: summary, load } = useLoaded(() =>
    apiRequest(clientSummaryResponseSchema, `/clients/${encodeURIComponent(me.id)}`),
  );

  return (
    <div className={styles.page}>
      <PageHeading>{t('home.greeting', { name: me.name })}</PageHeading>
      <Panel>
        <div className={styles.team}>
          <h2 className={styles.heading}>{t('home.team')}</h2>
          {summary.status === 'loading' && <p className={styles.text}>{t('home.loading')}</p>}
          {summary.status === 'failed' && (
            <div className={styles.failed}>
              <ErrorNotice code={summary.code} />
              <div>
                <Button variant="secondary" onClick={() => void load()}>
                  {t('home.retry')}
                </Button>
              </div>
            </div>
          )}
          {summary.status === 'loaded' && summary.value.team.length === 0 && (
            <p className={styles.text}>{t('home.noTeam')}</p>
          )}
          {summary.status === 'loaded' && summary.value.team.length > 0 && (
            <ul className={styles.list}>
              {summary.value.team.map((member) => (
                <li key={member.id} className={styles.member}>
                  <span className={styles.name}>{member.name}</span>
                  <span>{t(`roleLabels.${member.roleLabel}`)}</span>
                  {!member.active && <span>{t('home.inactive')}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>
    </div>
  );
}
