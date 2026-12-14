import { type ClientSummaryResponse, clientSummaryResponseSchema } from '@herstelcoach/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { useMe, useSession } from '../../session/session-provider.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import styles from './client-home-page.module.css';

/** The client's team as asked for: being loaded, answered, or what the request failed with. */
type TeamState =
  | { status: 'loading' }
  | { status: 'loaded'; team: ClientSummaryResponse['team'] }
  | { status: 'failed'; code: ApiErrorCode };

/**
 * A client's start page: a greeting by name, and the practitioners of their treatment team with
 * their role labels, from the client's own summary. A session that is over when the summary is
 * asked for is asked for again, and the guards send the person on.
 */
export function ClientHomePage() {
  const { t } = useTranslation();
  const me = useMe();
  const { refresh } = useSession();
  const [team, setTeam] = useState<TeamState>({ status: 'loading' });
  const asked = useRef(false);

  const load = useCallback(async () => {
    setTeam({ status: 'loading' });
    try {
      const summary = await apiRequest(
        clientSummaryResponseSchema,
        `/clients/${encodeURIComponent(me.id)}`,
      );
      setTeam({ status: 'loaded', team: summary.team });
    } catch (error) {
      const code = apiErrorCodeOf(error);
      if (code === 'not_signed_in') {
        await refresh();
      } else {
        setTeam({ status: 'failed', code });
      }
    }
  }, [me.id, refresh]);

  // Once, also where React runs an effect twice.
  useEffect(() => {
    if (!asked.current) {
      asked.current = true;
      void load();
    }
  }, [load]);

  return (
    <div className={styles.page}>
      <PageHeading>{t('home.greeting', { name: me.name })}</PageHeading>
      <Panel>
        <div className={styles.team}>
          <h2 className={styles.heading}>{t('home.team')}</h2>
          {team.status === 'loading' && <p className={styles.text}>{t('home.loading')}</p>}
          {team.status === 'failed' && (
            <div className={styles.failed}>
              <ErrorNotice code={team.code} />
              <div>
                <Button variant="secondary" onClick={() => void load()}>
                  {t('home.retry')}
                </Button>
              </div>
            </div>
          )}
          {team.status === 'loaded' && team.team.length === 0 && (
            <p className={styles.text}>{t('home.noTeam')}</p>
          )}
          {team.status === 'loaded' && team.team.length > 0 && (
            <ul className={styles.list}>
              {team.team.map((member) => (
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
