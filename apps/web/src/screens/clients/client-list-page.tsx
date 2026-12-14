import { type ClientListResponse, clientListResponseSchema } from '@herstelcoach/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { useSession } from '../../session/session-provider.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import styles from './client-list-page.module.css';

/** The clients as asked for: being loaded, answered, or what the request failed with. */
type ListState =
  | { status: 'loading' }
  | { status: 'loaded'; clients: ClientListResponse['clients'] }
  | { status: 'failed'; code: ApiErrorCode };

/**
 * A practitioner's start page: the clients whose treatment team they are on, each with their
 * state and a link to their summary, as the server lists them. A session that is over when the
 * list is asked for is asked for again, and the guards send the person on.
 */
export function ClientListPage() {
  const { t } = useTranslation();
  const { refresh } = useSession();
  const [list, setList] = useState<ListState>({ status: 'loading' });
  const asked = useRef(false);

  const load = useCallback(async () => {
    setList({ status: 'loading' });
    try {
      const { clients } = await apiRequest(clientListResponseSchema, '/clients');
      setList({ status: 'loaded', clients });
    } catch (error) {
      const code = apiErrorCodeOf(error);
      if (code === 'not_signed_in') {
        await refresh();
      } else {
        setList({ status: 'failed', code });
      }
    }
  }, [refresh]);

  // Once, also where React runs an effect twice.
  useEffect(() => {
    if (!asked.current) {
      asked.current = true;
      void load();
    }
  }, [load]);

  return (
    <div className={styles.page}>
      <PageHeading>{t('clients.heading')}</PageHeading>
      <Panel>
        {list.status === 'loading' && <p className={styles.text}>{t('clients.loading')}</p>}
        {list.status === 'failed' && (
          <div className={styles.failed}>
            <ErrorNotice code={list.code} />
            <div>
              <Button variant="secondary" onClick={() => void load()}>
                {t('clients.retry')}
              </Button>
            </div>
          </div>
        )}
        {list.status === 'loaded' && list.clients.length === 0 && (
          <p className={styles.text}>{t('clients.empty')}</p>
        )}
        {list.status === 'loaded' && list.clients.length > 0 && (
          <ul className={styles.list}>
            {list.clients.map((client) => (
              <li key={client.id} className={styles.row}>
                <Link className={styles.name} to={`/clients/${encodeURIComponent(client.id)}`}>
                  {client.name}
                </Link>
                <span className={styles.state}>{t(`accountStates.${client.state}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
