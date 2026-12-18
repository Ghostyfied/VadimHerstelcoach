import {
  type ClientListResponse,
  type ClientRowOverview,
  clientListResponseSchema,
  type Language,
  type Signal,
} from '@herstelcoach/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import screenReader from '../../ui/screen-reader.module.css';
import listStyles from '../../ui/separated-list.module.css';
import { dayOf } from '../client-home/when.ts';
import styles from './client-list-page.module.css';
import { summaryAddress } from './client-summary-page.tsx';
import { CreateClientForm } from './create-client-form.tsx';

type ClientEntry = ClientListResponse['clients'][number];
type Translate = ReturnType<typeof useTranslation>['t'];

const clientFilters = ['all', 'open', 'attention'] as const;
type ClientFilter = (typeof clientFilters)[number];

const isUnder: Record<ClientFilter, (overview: ClientRowOverview) => boolean> = {
  all: () => true,
  open: (overview) => overview.openItems > 0,
  attention: (overview) => overview.signals.length > 0,
};

/** What the list says when no client is under a filter; under All that is a practitioner on no team. */
const noneUnder = {
  all: 'clients.empty',
  open: 'clients.noneOpen',
  attention: 'clients.noneAttention',
} as const satisfies Record<ClientFilter, string>;

/** The filter the page's address holds: a missing or unknown one is All. */
function filterOf(params: URLSearchParams): ClientFilter {
  return clientFilters.find((known) => known === params.get('filter')) ?? 'all';
}

/**
 * A practitioner's start page: the clients whose treatment team they are on, as the server lists
 * them, by name, each with their state, open items, signals and trajectory and a link to their
 * summary; filters for the clients with open items and those who need attention, counted over the
 * list as loaded; and the way to create a client. The chosen filter is kept in the page's address,
 * replacing it rather than adding a step to go back through. A session that is over when the list
 * is asked for is asked for again, and the guards send the person on.
 */
export function ClientListPage() {
  const { t } = useTranslation();
  const { state: list, load } = useLoaded(() => apiRequest(clientListResponseSchema, '/clients'));
  const [creating, setCreating] = useState(false);
  const [params, setParams] = useSearchParams();
  const filter = filterOf(params);

  function choose(chosen: ClientFilter) {
    setParams(chosen === 'all' ? {} : { filter: chosen }, { replace: true });
  }

  const clients = list.status === 'loaded' ? list.value.clients : [];
  const shown = clients.filter((client) => isUnder[filter](client.overview));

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
          <LoadFailed
            code={list.code}
            retryLabel={t('clients.retry')}
            onRetry={() => void load()}
          />
        )}
        {list.status === 'loaded' && clients.length === 0 && (
          <p className={styles.text}>{t('clients.empty')}</p>
        )}
        {clients.length > 0 && (
          <>
            <fieldset className={styles.filters} aria-label={t('clients.filters')}>
              {clientFilters.map((known) => (
                <button
                  key={known}
                  type="button"
                  className={styles.filter}
                  aria-pressed={filter === known}
                  onClick={() => choose(known)}
                >
                  {t(`clients.filter.${known}`)}{' '}
                  <span className={styles.count}>
                    {clients.filter((client) => isUnder[known](client.overview)).length}
                  </span>
                </button>
              ))}
            </fieldset>
            {shown.length === 0 && <p className={styles.text}>{t(noneUnder[filter])}</p>}
            {shown.length > 0 && (
              <ul className={listStyles.list}>
                {shown.map((client) => (
                  <ClientRow key={client.id} client={client} />
                ))}
              </ul>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}

/**
 * One client: their name, linked to their summary; their state and trajectory below it; each
 * signal on as a flag under those; and the number of their open items at the right.
 */
function ClientRow({ client }: { client: ClientEntry }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { openItems, signals, trajectory, next } = client.overview;
  const trajectoryShown = trajectory === null ? null : trajectoryText(trajectory, t, language);

  return (
    <li className={`${listStyles.item} ${styles.row}`}>
      <div className={styles.main}>
        <Link className={styles.name} to={summaryAddress(client.id)}>
          {client.name}
        </Link>
        <span className={styles.details}>
          <span>{t(`accountStates.${client.state}`)}</span>
          {trajectoryShown !== null && <span>{trajectoryShown}</span>}
          {next !== null && (
            <span>{t('clients.trajectory.next', { date: dayOf(next.startDate, language) })}</span>
          )}
        </span>
        {signals.map((signal) => (
          <span
            key={signal.kind}
            className={`${styles.flag} ${signal.kind === 'morePain' ? styles.critical : styles.warning}`}
          >
            <svg
              className={styles.icon}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 2 20h20z" />
              <path d="M12 10v4M12 17h.01" />
            </svg>
            {signalText(signal, t)}
          </span>
        ))}
      </div>
      {openItems > 0 && (
        <span className={styles.badge}>
          <span aria-hidden="true">{openItems}</span>
          <span className={screenReader.only}>{t('clients.openItems', { count: openItems })}</span>
        </span>
      )}
    </li>
  );
}

function trajectoryText(
  trajectory: NonNullable<ClientRowOverview['trajectory']>,
  t: Translate,
  language: Language,
): string | null {
  switch (trajectory.state) {
    case 'planned':
      return t('clients.trajectory.planned', { date: dayOf(trajectory.startDate, language) });
    case 'running':
      return trajectory.week === null ? null : t('clients.trajectory.running', trajectory.week);
    case 'ended':
      return t('clients.trajectory.ended');
  }
}

function signalText(signal: Signal, t: Translate): string {
  switch (signal.kind) {
    case 'nothingLogged':
      return t('clients.signal.nothingLogged', { count: signal.days });
    case 'morePain':
      return t('clients.signal.morePain');
    case 'endDatePassed':
      return t('clients.signal.endDatePassed');
  }
}
