import type { ClientOverview, Language, OpenItem, Signal } from '@herstelcoach/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { locales } from '../../language/locales.ts';
import { useChange } from '../../session/use-change.ts';
import type { Loaded } from '../../session/use-loaded.ts';
import { AlertIcon } from '../../ui/alert-icon.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import listStyles from '../../ui/separated-list.module.css';
import { dayWithYearOf, momentOf } from '../client-home/when.ts';
import styles from './overview-panel.module.css';
import { teamTrainingAddress } from './team-training-address.ts';

type Handled = NonNullable<ClientOverview['handled']>;
type Translate = ReturnType<typeof useTranslation>['t'];
type OverviewAction = 'handle' | 'undo';

interface OverviewPanelProps {
  clientId: string;
  overview: Loaded<ClientOverview>;
  /** Loads the overview again, with everything else on the page that a mark changes. */
  reload: () => Promise<void>;
  /** Asks for the overview again after its load failed. */
  onRetry: () => void;
}

function handledPath(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}/handled`;
}

/** The newest item time among `items`, as the server wrote it; its form sorts as time does. */
function newestOf(items: OpenItem[]): string {
  let newest = '';
  for (const { itemTime } of items) {
    if (itemTime > newest) {
      newest = itemTime;
    }
  }
  return newest;
}

/**
 * A client's open items and signals on their page, for their team: how many items are open and
 * what they are, with "Handled", which marks every item shown — up to the newest item time shown,
 * so an item that came in after the page loaded stays open; the client's newest mark, with "Undo"
 * while it may be undone; each signal as a card; and each open item, linked to its training. A
 * `conflict` means the open items or the marks changed since they were loaded: it is said, and the
 * page is loaded again.
 */
export function OverviewPanel({ clientId, overview, reload, onRetry }: OverviewPanelProps) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { failure, conflict, run } = useChange<OverviewAction>(reload);

  if (overview.status === 'loading') {
    return <p className={styles.text}>{t('overview.loading')}</p>;
  }
  if (overview.status === 'failed') {
    return <LoadFailed code={overview.code} retryLabel={t('overview.retry')} onRetry={onRetry} />;
  }
  const { openItems, handled, signals, days } = overview.value;

  function handle() {
    void run('handle', async () => {
      await apiRequest(null, handledPath(clientId), {
        method: 'POST',
        body: { upTo: newestOf(openItems) },
      });
      await reload();
    });
  }

  function undo(mark: Handled) {
    void run('undo', async () => {
      await apiRequest(null, `${handledPath(clientId)}/${encodeURIComponent(mark.markId)}/undo`, {
        method: 'POST',
        body: {},
      });
      await reload();
    });
  }

  const shown =
    openItems.length > 0 ||
    handled !== null ||
    signals.length > 0 ||
    conflict !== null ||
    failure !== null;
  if (!shown) {
    return null;
  }

  return (
    <div className={styles.overview}>
      {openItems.length > 0 && <OpenBar items={openItems} onHandle={handle} />}
      {handled !== null && handled.undone === null && openItems.length === 0 && (
        <div className={`${styles.bar} ${styles.done}`}>
          <CheckIcon className={styles.barIcon} />
          <p className={styles.barText}>{markText(handled, t, language)}</p>
          {handled.canUndo && <UndoButton onUndo={() => undo(handled)} />}
        </div>
      )}
      {handled !== null && (handled.undone !== null || openItems.length > 0) && (
        <p className={styles.mark}>
          <span>{markText(handled, t, language)}</span>
          {handled.canUndo && (
            <>
              {' '}
              <UndoButton onUndo={() => undo(handled)} />
            </>
          )}
        </p>
      )}
      {conflict !== null && <Notice>{t(`overview.conflict.${conflict}`)}</Notice>}
      {failure !== null && <ErrorNotice code={failure} />}
      {signals.map((signal) => (
        <SignalCard key={signal.kind} signal={signal} days={days.own ?? days.practice} />
      ))}
      {openItems.length > 0 && <OpenItems clientId={clientId} items={openItems} />}
    </div>
  );
}

/** The concept's open bar: how many items are open and what they are, and "Handled". */
function OpenBar({ items, onHandle }: { items: OpenItem[]; onHandle: () => void }) {
  const { t } = useTranslation();
  const { language } = useLanguage();

  return (
    <div className={styles.bar}>
      <BellIcon className={styles.barIcon} />
      <p className={styles.barText}>
        <strong>{t('overview.open', { count: items.length })}</strong>{' '}
        {t('overview.openWhat', { what: whatIsOpen(items, t, language) })}
      </p>
      <Button variant="primary" onClick={onHandle}>
        <CheckIcon className={styles.buttonIcon} />
        {t('overview.handle')}
      </Button>
    </div>
  );
}

/** The number of open items of each kind, as one list in words: "2 trainings". */
function whatIsOpen(items: OpenItem[], t: Translate, language: Language): string {
  const counts = new Map<OpenItem['kind'], number>();
  for (const item of items) {
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  }
  const kinds = [...counts].map(([kind, count]) => t(`overview.kinds.${kind}`, { count }));
  return new Intl.ListFormat(locales[language], { type: 'conjunction' }).format(kinds);
}

/** Who made the client's newest mark and when, or who undid it and when. */
function markText(mark: Handled, t: Translate, language: Language): string {
  return mark.undone === null
    ? t('overview.handledBy', { name: mark.by.name, when: momentOf(mark.at, language) })
    : t('overview.undoneBy', {
        name: mark.undone.by.name,
        when: momentOf(mark.undone.at, language),
      });
}

/** The concept's link-style "Undo". */
function UndoButton({ onUndo }: { onUndo: () => void }) {
  const { t } = useTranslation();

  return (
    <button type="button" className={styles.linkButton} onClick={onUndo}>
      {t('overview.undo')}
    </button>
  );
}

/** A signal as the concept's card: the alert icon, what is the matter, and what to look at. */
function SignalCard({ signal, days }: { signal: Signal; days: number }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [title, help] = signalTexts(signal, days, t, language);

  return (
    <div className={`${styles.signal} ${signal.kind === 'morePain' ? styles.critical : ''}`}>
      <span className={styles.signalIcon}>
        <AlertIcon size={18} />
      </span>
      <p className={styles.signalText}>
        <strong>{title}</strong> {help}
      </p>
    </div>
  );
}

function signalTexts(
  signal: Signal,
  days: number,
  t: Translate,
  language: Language,
): [string, string] {
  switch (signal.kind) {
    case 'nothingLogged':
      return [
        t('overview.signal.nothingLogged', { count: signal.days }),
        t('overview.signal.expected', { count: days }),
      ];
    case 'morePain':
      return [t('overview.signal.morePain'), t('overview.signal.morePainHelp')];
    case 'endDatePassed':
      return [
        t('overview.signal.endDatePassed', { date: dayWithYearOf(signal.endDate, language) }),
        t('overview.signal.endDatePassedHelp'),
      ];
  }
}

/** Each open item, newest first: its workout, linked to the training, when, edited, more pain. */
function OpenItems({ clientId, items }: { clientId: string; items: OpenItem[] }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const heading = useId();

  return (
    <Panel>
      <section aria-labelledby={heading} className={styles.section}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('overview.items')}
        </h2>
        <ul className={listStyles.list}>
          {items.map((item) => (
            <li key={`${item.kind}:${item.id}`} className={`${listStyles.item} ${styles.item}`}>
              <Link className={styles.workout} to={teamTrainingAddress(clientId, item.id)}>
                {item.workoutName}
              </Link>
              <span className={styles.details}>
                <span>
                  {t('overview.item.logged', { when: momentOf(item.loggedAt, language) })}
                </span>
                {item.editedAt !== null && <span>{t('overview.item.edited')}</span>}
                {item.morePain && (
                  <span className={styles.morePain}>{t('overview.item.morePain')}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </Panel>
  );
}

function BellIcon({ className }: { className: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" />
      <path d="M10 21h4" />
    </svg>
  );
}

function CheckIcon({ className }: { className: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
