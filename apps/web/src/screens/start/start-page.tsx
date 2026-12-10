import { type ErrorCode, healthResponseSchema } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { useLoaderData, useRevalidator } from 'react-router';
import { ApiError, apiRequest } from '../../api/api-client.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';

type HealthCheck =
  | { result: 'reachable' }
  | { result: 'notReachable' }
  | { result: 'error'; code: ErrorCode };

/** Asks for the health check; a failed check is one of the results, never a thrown error. */
export async function startPageLoader(): Promise<HealthCheck> {
  try {
    const health = await apiRequest(healthResponseSchema, '/health', { schemaStatuses: [503] });
    return { result: health.database === 'reachable' ? 'reachable' : 'notReachable' };
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error;
    }
    return error.code === 'unreachable'
      ? { result: 'notReachable' }
      : { result: 'error', code: error.code };
  }
}

export function StartPage() {
  const { t } = useTranslation();
  const check = useLoaderData<typeof startPageLoader>();
  const { revalidate } = useRevalidator();

  return (
    <>
      <PageHeading>{t('start.heading')}</PageHeading>
      <Panel>
        {check.result === 'error' ? (
          <ErrorNotice code={check.code} />
        ) : (
          <p>{t(check.result === 'reachable' ? 'start.reachable' : 'start.notReachable')}</p>
        )}
        <Button variant="primary" onClick={() => void revalidate()}>
          {t('start.checkAgain')}
        </Button>
      </Panel>
    </>
  );
}

/** Shown, inside the layout, while the first check is awaited. */
export function StartPageChecking() {
  const { t } = useTranslation();

  return (
    <>
      <PageHeading>{t('start.heading')}</PageHeading>
      <Panel>
        <p>{t('start.checking')}</p>
      </Panel>
    </>
  );
}
