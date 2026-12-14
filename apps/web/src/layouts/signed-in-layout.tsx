import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../api/api-client.ts';
import { isFor } from '../session/guards.tsx';
import { useSession } from '../session/session-provider.tsx';
import { Button } from '../ui/button.tsx';
import { ErrorNotice } from '../ui/error-notice.tsx';
import { NavigationRail } from '../ui/navigation-rail.tsx';
import { TopBar } from '../ui/top-bar.tsx';
import styles from './signed-in-layout.module.css';

/**
 * The frame of the signed-in screens: the top bar with the person's name, settings and sign-out,
 * and for a practitioner the navigation rail beside the page, whose column is then the wide one
 * of a screen at a desk; a client's keeps the narrow one of a phone. The language is the
 * account's, so there is no language switch here.
 */
export function SignedInLayout() {
  const { t } = useTranslation();
  const { state, refresh } = useSession();
  const [failure, setFailure] = useState<ApiErrorCode | null>(null);

  async function signOut() {
    setFailure(null);
    try {
      await apiRequest(null, '/auth/sign-out', { method: 'POST' });
    } catch (error) {
      const code = apiErrorCodeOf(error);
      // A session that is already over needs no sign-out; anything else leaves the person signed in.
      if (code !== 'not_signed_in') {
        setFailure(code);
        return;
      }
    }
    await refresh();
  }

  const practitioner = state.status === 'full' && isFor('practitioner', state.me);

  return (
    <div className={styles.frame}>
      <TopBar title={t('app.title')}>
        {state.status === 'full' && (
          <div className={styles.actions}>
            <span className={styles.name}>{state.me.name}</span>
            <Link className={styles.link} to="/settings">
              {t('signedIn.settings')}
            </Link>
            <Button variant="secondary" onClick={() => void signOut()}>
              {t('signedIn.signOut')}
            </Button>
          </div>
        )}
      </TopBar>
      <div className={styles.body}>
        {practitioner && <NavigationRail isOwner={isFor('owner', state.me)} />}
        <main className={practitioner ? `${styles.content} ${styles.wide}` : styles.content}>
          {failure !== null && <ErrorNotice code={failure} />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
