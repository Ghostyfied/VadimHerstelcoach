import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { Button } from '../ui/button.tsx';
import { ErrorNotice } from '../ui/error-notice.tsx';
import { type SessionState, useSession } from './session-provider.tsx';

/** A state of the session in which a person has a place to be. */
export type SettledStatus = Exclude<SessionState['status'], 'checking' | 'failed'>;

const addresses: Readonly<Record<SettledStatus, string>> = {
  'signed-out': '/sign-in',
  'second-step': '/sign-in/code',
  setup: '/setup',
  full: '/',
};

/** Where a person whose session is in `status` belongs. */
export function addressFor(status: SettledStatus): string {
  return addresses[status];
}

/**
 * A layout route that shows its pages only to a person whose session is in `status`, and sends
 * anyone else to where they belong. It only sends: the server refuses regardless.
 */
export function RequireSession({ status }: { status: SettledStatus }) {
  const { t } = useTranslation();
  const { state, refresh } = useSession();

  if (state.status === 'checking') {
    return <p>{t('session.checking')}</p>;
  }
  if (state.status === 'failed') {
    return (
      <>
        <ErrorNotice code={state.code} />
        <p>
          <Button variant="secondary" onClick={() => void refresh()}>
            {t('session.retry')}
          </Button>
        </p>
      </>
    );
  }
  if (state.status !== status) {
    return <Navigate to={addressFor(state.status)} replace />;
  }
  return <Outlet />;
}
