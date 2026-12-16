import { type MeResponse, meResponseSchema, sessionResponseSchema } from '@herstelcoach/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../api/api-client.ts';
import { LanguageProvider } from '../language/language-provider.tsx';

/**
 * What the server said of the browser's session: nothing yet, none, a pending session of one of
 * two kinds, a full one with the signed-in person, or a request that failed with `code`.
 */
export type SessionState =
  | { status: 'checking' }
  | { status: 'signed-out' }
  | { status: 'second-step' }
  | { status: 'setup' }
  | { status: 'full'; me: MeResponse }
  | { status: 'failed'; code: ApiErrorCode };

/** Whether the server said the browser holds a session, of whatever kind. */
export function holdsSession(state: SessionState): boolean {
  return state.status === 'full' || state.status === 'second-step' || state.status === 'setup';
}

interface SessionContextValue {
  state: SessionState;
  /** Asks the server again; what is held stays until the answer comes, a failure excepted. */
  refresh: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Asks for the session's kind, and for the person when it is full; `not_signed_in` is signed out. */
async function askServer(): Promise<SessionState> {
  try {
    const { kind } = await apiRequest(sessionResponseSchema, '/auth/session');
    if (kind !== 'full') {
      return { status: kind };
    }
    return { status: 'full', me: await apiRequest(meResponseSchema, '/me') };
  } catch (error) {
    const code = apiErrorCodeOf(error);
    return code === 'not_signed_in' ? { status: 'signed-out' } : { status: 'failed', code };
  }
}

/**
 * Holds what the server says of the browser's session. It asks on load and whenever a screen
 * calls `refresh` — after each sign-in step and after sign-out. It holds the language provider
 * too, which it gives the account's language while the session is full: every text then follows
 * the account, and the browser's own choice otherwise.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'checking' });
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    latest.current += 1;
    const asked = latest.current;
    setState((held) => (held.status === 'failed' ? { status: 'checking' } : held));
    const answer = await askServer();
    // Only the answer to the latest question is held; an earlier one may arrive after it.
    if (asked === latest.current) {
      setState(answer);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(() => ({ state, refresh }), [state, refresh]);

  return (
    <SessionContext value={value}>
      <LanguageProvider account={state.status === 'full' ? state.me.language : null}>
        {children}
      </LanguageProvider>
    </SessionContext>
  );
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (value === null) {
    throw new Error('useSession is called outside a SessionProvider');
  }
  return value;
}

/** The signed-in person, for a screen that a guard shows only under a full session. */
export function useMe(): MeResponse {
  const { state } = useSession();
  if (state.status !== 'full') {
    throw new Error('useMe is called outside a full session');
  }
  return state.me;
}
