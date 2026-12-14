import { clientListResponseSchema } from '@herstelcoach/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import styles from './client-list-page.module.css';
import { summaryAddress } from './client-summary-page.tsx';
import { CreateClientForm } from './create-client-form.tsx';

/**
 * A practitioner's start page: the clients whose treatment team they are on, each with their
 * state and a link to their summary, as the server lists them, and the way to create a client. A
 * session that is over when the list is asked for is asked for again, and the guards send the
 * person on.
 */
export function ClientListPage() {
  const { t } = useTranslation();
  const { state: list, load } = useLoaded(() => apiRequest(clientListResponseSchema, '/clients'));
  const [creating, setCreating] = useState(false);

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <PageHeading>{t('clients.heading')}</PageHeading>
        {!creating && (
          <Button variant="primary" onClick={() => setCreating(true)}>
            {t('clients.create')}
          </Button>
        )}
      </div>
      {creating && <CreateClientForm onCancel={() => setCreating(false)} />}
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
        {list.status === 'loaded' && list.value.clients.length === 0 && (
          <p className={styles.text}>{t('clients.empty')}</p>
        )}
        {list.status === 'loaded' && list.value.clients.length > 0 && (
          <ul className={styles.list}>
            {list.value.clients.map((client) => (
              <li key={client.id} className={styles.row}>
                <Link className={styles.name} to={summaryAddress(client.id)}>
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
