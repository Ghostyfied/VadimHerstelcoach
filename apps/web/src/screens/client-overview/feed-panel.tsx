import {
  FEED_LIMIT_MAX,
  FEED_LIMIT_STEP,
  type FeedItem,
  type FeedPage,
  feedPageSchema,
  type Language,
} from '@herstelcoach/shared';
import { type ReactNode, useCallback, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { type Loaded, useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import listStyles from '../../ui/separated-list.module.css';
import { dayWithYearOf, momentOf } from '../client-home/when.ts';
import styles from './feed-panel.module.css';
import { teamTrainingAddress } from './team-training-address.ts';

type Translate = ReturnType<typeof useTranslation>['t'];

/** A client's activity as loaded, with the ways to load it again. */
export interface Feed {
  state: Loaded<FeedPage>;
  /** Asks again for as many items as were last asked for. */
  load: () => Promise<void>;
  /** Asks again for 30 more than were asked for last, whose answer replaces what is shown. */
  showMore: () => Promise<void>;
}

/**
 * Loads a client's activity, the newest 30 items first; "Show more" asks for 30 more at a time, and
 * a load after a change asks for as many as were asked for last.
 */
export function useFeed(clientId: string): Feed {
  const limit = useRef(FEED_LIMIT_STEP);
  const { state, load } = useLoaded(() =>
    apiRequest(
      feedPageSchema,
      `/clients/${encodeURIComponent(clientId)}/feed?limit=${limit.current}`,
    ),
  );
  const showMore = useCallback(() => {
    // A second press before the answer never asks for more than the server gives.
    limit.current = Math.min(limit.current + FEED_LIMIT_STEP, FEED_LIMIT_MAX);
    return load();
  }, [load]);
  return { state, load, showMore };
}

/**
 * A client's activity on their page, newest first: trainings logged and edited, each linked to the
 * training, "handled" marks and their undoing, and trajectories started, changed and ended, each
 * with who did it and when; "Show more" while there are more, up to the most the server gives.
 */
export function FeedPanel({ clientId, feed }: { clientId: string; feed: Feed }) {
  const { t } = useTranslation();
  const heading = useId();
  const { state } = feed;

  return (
    <Panel>
      <section aria-labelledby={heading} className={styles.section}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('feed.heading')}
        </h2>
        {state.status === 'loading' && <p className={styles.text}>{t('feed.loading')}</p>}
        {state.status === 'failed' && (
          <LoadFailed
            code={state.code}
            retryLabel={t('feed.retry')}
            onRetry={() => void feed.load()}
          />
        )}
        {state.status === 'loaded' && state.value.items.length === 0 && (
          <p className={styles.text}>{t('feed.none')}</p>
        )}
        {state.status === 'loaded' && state.value.items.length > 0 && (
          <ul className={listStyles.list}>
            {state.value.items.map((item) => (
              <FeedEntry key={keyOf(item)} clientId={clientId} item={item} />
            ))}
          </ul>
        )}
        {state.status === 'loaded' &&
          state.value.hasMore &&
          state.value.items.length < FEED_LIMIT_MAX && (
            <div>
              <Button variant="secondary" onClick={() => void feed.showMore()}>
                {t('feed.showMore')}
              </Button>
            </div>
          )}
      </section>
    </Panel>
  );
}

function keyOf(item: FeedItem): string {
  return 'trainingId' in item
    ? `${item.kind}:${item.trainingId}`
    : `${item.kind}:${item.at}:${item.by.id}`;
}

/** One item: what happened and who did it, what it was about, and when. */
function FeedEntry({ clientId, item }: { clientId: string; item: FeedItem }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const detail = detailOf(item, clientId, t, language);

  return (
    <li className={`${listStyles.item} ${styles.entry}`}>
      <div className={styles.what}>
        <p className={styles.title}>{titleOf(item, t)}</p>
        {detail !== null && <p className={styles.detail}>{detail}</p>}
      </div>
      <time className={styles.time} dateTime={item.at}>
        {momentOf(item.at, language)}
      </time>
    </li>
  );
}

function titleOf(item: FeedItem, t: Translate): string {
  switch (item.kind) {
    case 'trainingLogged':
      return t('feed.trainingLogged');
    case 'trainingEdited':
      return t('feed.trainingEdited');
    case 'handled':
      return t('feed.handled', { name: item.by.name });
    case 'undone':
      return t('feed.undone', { name: item.by.name });
    case 'trajectoryStarted':
      return t(item.slot === 'next' ? 'feed.nextTrajectoryStarted' : 'feed.trajectoryStarted', {
        name: item.by.name,
      });
    case 'trajectoryChanged':
      return t('feed.trajectoryChanged', { name: item.by.name });
    case 'trajectoryEnded':
      return t('feed.trajectoryEnded', { name: item.by.name });
  }
}

function detailOf(item: FeedItem, clientId: string, t: Translate, language: Language): ReactNode {
  const day = (date: string) => dayWithYearOf(date, language);
  switch (item.kind) {
    case 'trainingLogged':
      return (
        <>
          <Link to={teamTrainingAddress(clientId, item.trainingId)}>{item.workoutName}</Link>
          {item.morePain && <span className={styles.morePain}>{t('feed.morePain')}</span>}
        </>
      );
    case 'trainingEdited':
      return <Link to={teamTrainingAddress(clientId, item.trainingId)}>{item.workoutName}</Link>;
    case 'trajectoryStarted':
      return t('feed.dates', { start: day(item.startDate), end: day(item.endDate) });
    case 'trajectoryChanged':
      return t('feed.datesChanged', {
        fromStart: day(item.from.startDate),
        fromEnd: day(item.from.endDate),
        toStart: day(item.to.startDate),
        toEnd: day(item.to.endDate),
      });
    case 'handled':
    case 'undone':
    case 'trajectoryEnded':
      return null;
  }
}
