import { clientSummaryResponseSchema } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useMe } from '../../session/session-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import listStyles from '../../ui/separated-list.module.css';
import styles from './client-home-page.module.css';
import { TodaySection } from './today-section.tsx';

/**
 * A client's start page: a greeting by name, the client's today, and below it the practitioners of
 * their treatment team with their role labels, from the client's own summary. A session that is
 * over when either is asked for is asked for again, and the guards send the person on.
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
      <TodaySection />
      <Panel>
        <div className={styles.team}>
          <h2 className={headingStyles.heading}>{t('home.team')}</h2>
          {summary.status === 'loading' && <p className={styles.text}>{t('home.loading')}</p>}
          {summary.status === 'failed' && (
            <LoadFailed
              code={summary.code}
              retryLabel={t('home.retry')}
              onRetry={() => void load()}
            />
          )}
          {summary.status === 'loaded' && summary.value.team.length === 0 && (
            <p className={styles.text}>{t('home.noTeam')}</p>
          )}
          {summary.status === 'loaded' && summary.value.team.length > 0 && (
            <ul className={listStyles.list}>
              {summary.value.team.map((member) => (
                <li key={member.id} className={`${listStyles.item} ${styles.member}`}>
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
