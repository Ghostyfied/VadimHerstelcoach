import { type SyntheticEvent, useEffect, useRef } from 'react';

interface ModalDialogOptions {
  /** The person dismissed the dialog: by Escape, or by a close of the browser's own. */
  onDismiss: () => void;
  /** Whether it must stay shown for now, as while what it started is still under way. */
  held?: () => boolean;
  /** Puts the focus where the dialog starts, once it is shown. */
  focus?: () => void;
}

/**
 * A `<dialog>` shown as a modal one while its component is there: shown as it mounts, with the
 * focus moved into it, and closed as it goes, with the focus back where it was. The page removes
 * it, never the browser: on Escape the browser asks before it closes it, and the dialog is
 * dismissed instead. A browser may also close it without asking, on a second Escape for one: that
 * close is a dismissal too, or, while the dialog is held, it is shown again. The close the
 * component makes as it goes is neither, as React has taken the element from the ref by then;
 * and a browser reports a close a turn late, so one that arrives while it is shown is nobody's.
 * Spread what it returns on the `<dialog>`.
 */
export function useModalDialog({ onDismiss, held, focus }: ModalDialogOptions) {
  const dialog = useRef<HTMLDialogElement>(null);
  const latest = useRef({ onDismiss, held, focus });
  latest.current = { onDismiss, held, focus };

  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    element?.showModal();
    latest.current.focus?.();
    return () => {
      element?.close();
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus();
      }
    };
  }, []);

  function onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    if (!latest.current.held?.()) {
      latest.current.onDismiss();
    }
  }

  function onClose() {
    const element = dialog.current;
    if (element === null || element.open) {
      return;
    }
    if (latest.current.held?.()) {
      element.showModal();
    } else {
      latest.current.onDismiss();
    }
  }

  return { ref: dialog, onCancel, onClose };
}
