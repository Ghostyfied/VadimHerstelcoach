import { type TrainingSummary, trainingListSchema } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import listStyles from '../../ui/separated-list.module.css';
import { dayOf, timeOf } from '../client-home/when.ts';
import { todayAddress } from '../training/training-page.tsx';
import styles from './trainings.module.css';

/** The address of a stored training of the client. */
export function storedTrainingAddress(id: string): string {
  return `/trainings/${encodeURIComponent(id)}`;
}

/**
 * The client's trainings as the server lists them, the latest first: each with its workout, the day
 * it was logged on and the time, and whether it was edited since; each opens the training.
 */
export function TrainingsPage() {
  const { t } = useTranslation();
  const { state: listed, load } = useLoaded(() => apiRequest(trainingListSchema, '/me/trainings'));

  return (
    <div className={styles.page}>
      <p className={styles.text}>
        <Link to={todayAddress}>{t('training.toToday')}</Link>
      </p>
      <PageHeading>{t('trainings.heading')}</PageHeading>
      {listed.status === 'loading' && <p className={styles.text}>{t('trainings.loading')}</p>}
      {listed.status === 'failed' && (
        <LoadFailed
          code={listed.code}
          retryLabel={t('trainings.retry')}
          onRetry={() => void load()}
        />
      )}
      {listed.status === 'loaded' && (
        <Panel>
          {listed.value.trainings.length === 0 ? (
            <p className={styles.text}>{t('trainings.none')}</p>
          ) : (
            <ul className={listStyles.list}>
              {listed.value.trainings.map((training) => (
                <li key={training.id} className={listStyles.item}>
                  <ListedTraining training={training} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </div>
  );
}

function ListedTraining({ training }: { training: TrainingSummary }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { id, workoutName, loggedOn, loggedAt, editedAt } = training;

  return (
    <Link className={styles.item} to={storedTrainingAddress(id)}>
      <span className={styles.grow}>
        <span className={styles.name}>{workoutName}</span>{' '}
        <span className={styles.sub}>
          {t('trainings.when', {
            day: dayOf(loggedOn, language),
            time: timeOf(loggedAt, language),
          })}
        </span>
      </span>
      {editedAt !== null && (
        <>
          {' '}
          <span className={styles.mark}>{t('trainings.edited')}</span>
        </>
      )}
    </Link>
  );
}
