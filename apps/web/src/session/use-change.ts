import { useCallback, useState } from 'react';
import { apiErrorCodeOf } from '../api/api-client.ts';
import { useSubmit } from './use-submit.ts';

interface Change<Action extends string> {
  /** The code of the last try that failed, when the screen has no words of its own for it. */
  failure: ReturnType<typeof useSubmit>['failure'];
  /** The action last refused as `conflict`; empty again as the next try starts. */
  conflict: Action | null;
  /** Sends `request` for `action`, one at a time, as `useSubmit` does. */
  run: (action: Action, request: () => Promise<void>) => Promise<void>;
}

/**
 * A change sent from a screen that shows what the server holds. The screen offers only what the
 * state it shows allows, so a `conflict` means that state changed since it was loaded: the action
 * is held, for the screen to say in its own words, and `reload` loads the state again. A
 * `not_found` loads it again too, with nothing to say: the reload shows what is there now, or
 * that the person no longer reaches it. Every other failure is held by its code.
 */
export function useChange<Action extends string>(reload: () => Promise<void>): Change<Action> {
  const { failure, submit } = useSubmit();
  const [conflict, setConflict] = useState<Action | null>(null);

  const run = useCallback(
    (action: Action, request: () => Promise<void>) =>
      submit(async () => {
        setConflict(null);
        try {
          await request();
        } catch (error) {
          const code = apiErrorCodeOf(error);
          if (code === 'conflict') {
            setConflict(action);
            await reload();
          } else if (code === 'not_found') {
            await reload();
          } else {
            throw error;
          }
        }
      }),
    [submit, reload],
  );

  return { failure, conflict, run };
}
