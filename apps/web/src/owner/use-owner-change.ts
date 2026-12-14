import { createElement, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiErrorCodeOf } from '../api/api-client.ts';
import { useChange } from '../session/use-change.ts';
import { ReconfirmDialog } from './reconfirm-dialog.tsx';

/** How the dialog asking for a code ended. */
type Answered = 'confirmed' | 'closed' | 'session_over';

interface OwnerChange<Action extends string> {
  /** As `useChange`'s: the code of the last try that failed. */
  failure: ReturnType<typeof useChange<Action>>['failure'];
  /** As `useChange`'s: the action last refused as `conflict`. */
  conflict: Action | null;
  /** Sends the owner's change `request` for `action`, asking for a code first when the server wants one. */
  run: (action: Action, request: () => Promise<void>) => Promise<void>;
  /** The dialog asking for a code, while it is open; the page shows it wherever it likes. */
  dialog: ReactNode;
}

/**
 * An owner's change, made through `useChange`. When the server answers that it wants a fresh code,
 * the same request waits for the dialog to give one, and is then sent once more; what that second
 * sending is answered is handled as the first's would be, and no other change starts meanwhile. A
 * dialog closed without a code ends the request with nothing changed and nothing to say, and so
 * does a code accepted only after the page has gone; a session the fifth wrong code ended is
 * handed to the session, as any `not_signed_in`.
 */
export function useOwnerChange<Action extends string>(
  reload: () => Promise<void>,
): OwnerChange<Action> {
  const { failure, conflict, run: runChange } = useChange<Action>(reload);
  const [asking, setAsking] = useState<((answered: Answered) => void) | null>(null);
  // Whether the page that asked is still there when the dialog's answer comes.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const askForCode = useCallback(
    () =>
      new Promise<Answered>((resolve) => {
        setAsking(() => (answered: Answered) => {
          setAsking(null);
          resolve(answered);
        });
      }),
    [],
  );

  const run = useCallback(
    (action: Action, request: () => Promise<void>) =>
      runChange(action, async () => {
        try {
          await request();
          return;
        } catch (error) {
          if (apiErrorCodeOf(error) !== 'second_step_required') {
            throw error;
          }
        }
        const answered = await askForCode();
        if (answered === 'session_over') {
          throw new ApiError('not_signed_in');
        }
        // A code accepted after the page has gone changes nothing more: nobody is there to see it.
        if (answered === 'confirmed' && mounted.current) {
          await request();
        }
      }),
    [runChange, askForCode],
  );

  const dialog =
    asking === null
      ? null
      : createElement(ReconfirmDialog, {
          onConfirmed: () => asking('confirmed'),
          onCancel: () => asking('closed'),
          onSessionOver: () => asking('session_over'),
        });

  return { failure, conflict, run, dialog };
}
