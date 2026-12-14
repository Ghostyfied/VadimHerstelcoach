import type { CodeRequest } from '@herstelcoach/shared';
import { type FormEvent, type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../api/api-client.ts';
import { Button } from '../ui/button.tsx';
import { ErrorNotice, Notice } from '../ui/error-notice.tsx';
import formStyles from '../ui/form.module.css';
import headingStyles from '../ui/section-heading.module.css';
import { TextField } from '../ui/text-field.tsx';
import styles from './reconfirm-dialog.module.css';

export interface ReconfirmDialogProps {
  /** The server accepted the code: the session's second step is fresh again. */
  onConfirmed: () => void;
  /** Closed without a code, by its button or by Escape; never while a code is being checked. */
  onCancel: () => void;
  /** The session is over: the fifth wrong code ended it. */
  onSessionOver: () => void;
}

const sixDigits = /^\d{6}$/;

/**
 * Asks the owner for a fresh code from the authenticator app and gives it to the server, which
 * makes the session's second step fresh. A modal dialog: the focus moves to its field as it opens
 * and back to where it was when it is gone. Only six digits are sent, since anything else would
 * count as a wrong answer; a recovery code is not taken here. A wrong code is said in the dialog,
 * and the owner may type another. While a code is being checked the dialog stays: its answer is
 * the one thing that ends it then, and a request has a time limit, so an answer always comes. The owner meets it often, so it asks in one line and the field
 * comes at once; what explains a refused code stands below the buttons.
 */
export function ReconfirmDialog({ onConfirmed, onCancel, onSessionOver }: ReconfirmDialogProps) {
  const { t } = useTranslation();
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const [code, setCode] = useState('');
  const [notACode, setNotACode] = useState(false);
  const [failure, setFailure] = useState<ApiErrorCode | null>(null);
  // Not shown anywhere, so not state: it keeps a second press, and a close, from acting meanwhile.
  const sending = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    element?.showModal();
    field.current?.querySelector('input')?.focus();
    return () => {
      element?.close();
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus();
      }
    };
  }, []);

  function cancel() {
    if (!sending.current) {
      onCancel();
    }
  }

  // On Escape the browser asks a modal dialog before it closes it; the page removes it instead.
  function onBrowserCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    cancel();
  }

  // A browser may close a modal dialog without asking, on a second Escape for one. The dialog is
  // the page's to remove: closed under a code being checked it is shown again, and otherwise the
  // close is the owner's cancel. The close this component makes itself as it goes is neither: by
  // then React has taken the element from `dialog`. And a browser reports a close a turn late, so
  // one that arrives while the dialog is shown — closed and shown again meanwhile — is nobody's.
  function onBrowserClose() {
    const element = dialog.current;
    if (element === null || element.open) {
      return;
    }
    if (sending.current) {
      element.showModal();
    } else {
      onCancel();
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const digits = code.replace(/\s/g, '');
    setNotACode(!sixDigits.test(digits));
    if (!sixDigits.test(digits) || sending.current) {
      return;
    }
    sending.current = true;
    setFailure(null);
    const body: CodeRequest = { code: digits };
    try {
      await apiRequest(null, '/me/reconfirm', { method: 'POST', body });
      onConfirmed();
    } catch (error) {
      const refused = apiErrorCodeOf(error);
      if (refused === 'not_signed_in') {
        onSessionOver();
      } else {
        setFailure(refused);
      }
    } finally {
      sending.current = false;
    }
  }

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog} ${formStyles.narrow}`}
      aria-labelledby={heading}
      onCancel={onBrowserCancel}
      onClose={onBrowserClose}
    >
      <form className={formStyles.form} noValidate onSubmit={(event) => void confirm(event)}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('reconfirm.heading')}
        </h2>
        <p className={styles.text}>{t('reconfirm.ask')}</p>
        <div ref={field}>
          <TextField
            label={t('reconfirm.code')}
            type="text"
            autoComplete="one-time-code"
            inputMode="numeric"
            value={code}
            onChange={setCode}
          />
        </div>
        {notACode && <Notice>{t('reconfirm.notSixDigits')}</Notice>}
        {failure !== null && <ErrorNotice code={failure} />}
        <div className={formStyles.actions}>
          <Button variant="primary" type="submit">
            {t('reconfirm.submit')}
          </Button>
          <Button variant="secondary" onClick={cancel}>
            {t('reconfirm.cancel')}
          </Button>
        </div>
        <p className={styles.text}>{t('reconfirm.justUsed')}</p>
        <p className={styles.text}>{t('reconfirm.counted')}</p>
        <p className={styles.text}>{t('reconfirm.noRecoveryCode')}</p>
      </form>
    </dialog>
  );
}
