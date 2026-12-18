import type { MeResponse } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { ClientHomePage } from '../screens/client-home/client-home-page.tsx';
import { Button } from '../ui/button.tsx';
import { ErrorNotice } from '../ui/error-notice.tsx';
import { type SessionState, useMe, useSession } from './session-provider.tsx';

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

/** Whom a page under a full session is for: a client, every practitioner, or the owner alone. */
export type Audience = 'client' | 'practitioner' | 'owner';

/** Whether a page for `audience` is shown to `me`. */
export function isFor(audience: Audience, me: MeResponse): boolean {
  if (audience === 'client') {
    return me.role === 'client';
  }
  return me.role === 'practitioner' && (audience === 'practitioner' || me.isOwner);
}

/**
 * A layout route inside the guard for a full session that shows its pages only to `audience`, and
 * sends anyone else to their start page. It only chooses what to show: the server refuses regardless.
 */
export function RequireRole({ audience }: { audience: Audience }) {
  const me = useMe();
  return isFor(audience, me) ? <Outlet /> : <Navigate to={addressFor('full')} replace />;
}

/** The start page of a full session: a client sees their home screen, a practitioner is sent on to the client list. */
export function StartPage() {
  const me = useMe();
  return isFor('client', me) ? <ClientHomePage /> : <Navigate to="/clients" replace />;
}
