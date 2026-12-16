import { useCallback, useRef, useState } from 'react';
import { type ApiErrorCode, apiErrorCodeOf } from '../api/api-client.ts';
import { useSession } from './session-provider.tsx';

interface Submit {
  /** The code of the last try that failed; empty again as the next try starts. */
  failure: ApiErrorCode | null;
  /** Runs `request`, unless one is still awaited: a second press sends nothing. */
  submit: (request: () => Promise<void>) => Promise<void>;
}

/**
 * What a form needs to send what a person asks for with a button. One request at a time; a
 * failure is held by its code, for the form to show. A request answered `not_signed_in` is no
 * failure of the form: the session is over, so the session is asked for again and the guards send
 * the person on.
 */
export function useSubmit(): Submit {
  const { refresh } = useSession();
  const [failure, setFailure] = useState<ApiErrorCode | null>(null);
  // Not shown anywhere, so not state: it only keeps a second press from sending.
  const sending = useRef(false);

  const submit = useCallback(
    async (request: () => Promise<void>) => {
      if (sending.current) {
        return;
      }
      sending.current = true;
      setFailure(null);
      try {
        await request();
      } catch (error) {
        const code = apiErrorCodeOf(error);
        if (code === 'not_signed_in') {
          await refresh();
        } else {
          setFailure(code);
        }
      } finally {
        sending.current = false;
      }
    },
    [refresh],
  );

  return { failure, submit };
}
