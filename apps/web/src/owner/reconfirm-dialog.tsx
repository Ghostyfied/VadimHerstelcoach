import type { CodeRequest } from '@herstelcoach/shared';
import {
  type FormEvent,
  type KeyboardEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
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
  /** Closed without a code, by its button or by Escape. */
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
 * and the owner may type another.
 */
export function ReconfirmDialog({ onConfirmed, onCancel, onSessionOver }: ReconfirmDialogProps) {
  const { t } = useTranslation();
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const [code, setCode] = useState('');
  const [notACode, setNotACode] = useState(false);
  const [failure, setFailure] = useState<ApiErrorCode | null>(null);
  // Not shown anywhere, so not state: they only keep a second press or a second close from acting.
  const sending = useRef(false);
  const closed = useRef(false);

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
    if (!closed.current) {
      closed.current = true;
      onCancel();
    }
  }

  // The browser closes a modal dialog on Escape by itself; the page removes it instead.
  function onBrowserCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    cancel();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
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
      closed.current = true;
      onConfirmed();
    } catch (error) {
      const refused = apiErrorCodeOf(error);
      if (refused === 'not_signed_in') {
        closed.current = true;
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
      className={styles.dialog}
      aria-labelledby={heading}
      onCancel={onBrowserCancel}
      onKeyDown={onKeyDown}
    >
      <form className={formStyles.form} noValidate onSubmit={(event) => void confirm(event)}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('reconfirm.heading')}
        </h2>
        <p className={styles.text}>{t('reconfirm.help')}</p>
        <p className={styles.text}>{t('reconfirm.noRecoveryCode')}</p>
        <div ref={field}>
          <TextField
            label={t('reconfirm.code')}
            type="text"
            autoComplete="one-time-code"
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
      </form>
    </dialog>
  );
}
