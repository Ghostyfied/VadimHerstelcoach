import { useCallback, useEffect, useRef, useState } from 'react';
import { type ApiErrorCode, apiErrorCodeOf } from '../api/api-client.ts';
import { useSession } from './session-provider.tsx';

/** What a page asked for as it opened: being loaded, answered, or what the request failed with. */
export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'loaded'; value: T }
  | { status: 'failed'; code: ApiErrorCode };

interface LoadOptions {
  /**
   * A question the person did not ask, such as a page checking on something by itself: when it
   * fails, what is shown stays as it is, and no failure is shown.
   */
  quiet?: boolean;
}

interface Loading<T> {
  state: Loaded<T>;
  /**
   * Asks again; a value already shown stays until the answer comes, a failure gives way to loading.
   * Resolves once the answer is handled, also when the request failed.
   */
  load: (options?: LoadOptions) => Promise<void>;
}

/**
 * What a page that loads its data as it opens needs: `request` is sent once as the page opens,
 * also where React runs an effect twice, and again on `load`. A request answered `not_signed_in`
 * is no failure of the page: the session is asked for again and the guards send the person on.
 * Only the answer to the latest request is held; an earlier one may arrive after it. A quiet load
 * that fails leaves the state as it was.
 */
export function useLoaded<T>(request: () => Promise<T>): Loading<T> {
  const { refresh } = useSession();
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' });
  const latestRequest = useRef(request);
  latestRequest.current = request;
  const asked = useRef(false);
  const latest = useRef(0);

  const load = useCallback(
    async ({ quiet = false }: LoadOptions = {}) => {
      latest.current += 1;
      const ask = latest.current;
      setState((held) => (held.status === 'failed' ? { status: 'loading' } : held));
      try {
        const value = await latestRequest.current();
        if (ask === latest.current) {
          setState({ status: 'loaded', value });
        }
      } catch (error) {
        const code = apiErrorCodeOf(error);
        if (code === 'not_signed_in') {
          await refresh();
        } else if (ask === latest.current && !quiet) {
          setState({ status: 'failed', code });
        }
      }
    },
    [refresh],
  );

  useEffect(() => {
    if (!asked.current) {
      asked.current = true;
      void load();
    }
  }, [load]);

  return { state, load };
}
