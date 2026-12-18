import { trainingViewSchema } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { summaryAddress } from '../clients/client-summary-page.tsx';
import { Stored } from '../trainings/stored-training-page.tsx';
import styles from '../trainings/trainings.module.css';

/** The address of the team's page of a client's training, as the router has it. */
export function teamTrainingAddress(clientId: string, trainingId: string): string {
  return `/clients/${encodeURIComponent(clientId)}/trainings/${encodeURIComponent(trainingId)}`;
}

/**
 * A client's training as stored, for a practitioner on the client's team, read-only. A training
 * the practitioner does not reach is shown as the not-found text and nothing of it.
 */
export function TeamTrainingPage() {
  const { clientId = '', trainingId = '' } = useParams();
  // Another training is another page, with nothing held from this one.
  return <Opened key={`${clientId}/${trainingId}`} clientId={clientId} trainingId={trainingId} />;
}

function Opened({ clientId, trainingId }: { clientId: string; trainingId: string }) {
  const { t } = useTranslation();
  const { state: training, load } = useLoaded(() =>
    apiRequest(
      trainingViewSchema,
      `/clients/${encodeURIComponent(clientId)}/trainings/${encodeURIComponent(trainingId)}`,
    ),
  );

  return (
    <div className={styles.page}>
      <p className={styles.text}>
        <Link to={summaryAddress(clientId)}>{t('teamTraining.toClient')}</Link>
      </p>
      {training.status !== 'loaded' && <PageHeading>{t('teamTraining.heading')}</PageHeading>}
      {training.status === 'loading' && <p className={styles.text}>{t('teamTraining.loading')}</p>}
      {training.status === 'failed' && training.code === 'not_found' && (
        <ErrorNotice code="not_found" />
      )}
      {training.status === 'failed' && training.code !== 'not_found' && (
        <LoadFailed
          code={training.code}
          retryLabel={t('teamTraining.retry')}
          onRetry={() => void load()}
        />
      )}
      {training.status === 'loaded' && <Stored training={training.value} />}
    </div>
  );
}
