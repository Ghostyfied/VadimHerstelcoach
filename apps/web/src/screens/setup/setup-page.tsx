import {
  type CodeRequest,
  setupConfirmResponseSchema,
  setupStartResponseSchema,
} from '@herstelcoach/shared';
import { toCanvas } from 'qrcode';
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { useSession } from '../../session/session-provider.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { TextField } from '../../ui/text-field.tsx';
import { groupsOfFour } from './groups-of-four.ts';
import styles from './setup-page.module.css';

/** Where the setup is: asking for a key, the key to scan, or the recovery codes once confirmed. */
type Step =
  | { step: 'starting' }
  | { step: 'start-failed'; code: ApiErrorCode }
  | { step: 'scan'; uri: string; key: string }
  | { step: 'codes'; codes: string[] };

/**
 * The second step's setup, for a person holding a setup session. It asks for a key once as it
 * opens — each request puts a new secret in place of the one before, so a reload gives a new key
 * to scan — and shows it as a code to scan and as text in groups of four. A confirmed code turns
 * the session into a full one, whose recovery codes are shown once; the session is asked for again
 * only when the person has saved them, and the guard then sends them on. A request answered
 * `not_signed_in` means the setup session is over: the session is asked for again, and the guard
 * sends the person to sign in. "Cancel" signs out, so that nobody is held here.
 */
export function SetupPage() {
  const { t } = useTranslation();
  const { refresh } = useSession();
  const [step, setStep] = useState<Step>({ step: 'starting' });
  const [code, setCode] = useState('');
  const [failure, setFailure] = useState<ApiErrorCode | null>(null);
  const [sending, setSending] = useState(false);
  const started = useRef(false);
  const keyCaptionId = useId();

  const start = useCallback(async () => {
    setStep({ step: 'starting' });
    try {
      const { uri, key } = await apiRequest(setupStartResponseSchema, '/auth/setup/start', {
        method: 'POST',
      });
      setStep({ step: 'scan', uri, key });
    } catch (error) {
      const failed = apiErrorCodeOf(error);
      if (failed === 'not_signed_in') {
        await refresh();
      } else {
        setStep({ step: 'start-failed', code: failed });
      }
    }
  }, [refresh]);

  // Once, also where React runs an effect twice: a second key would replace the first.
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      void start();
    }
  }, [start]);

  async function send(request: () => Promise<void>) {
    if (sending) {
      return;
    }
    setSending(true);
    setFailure(null);
    try {
      await request();
    } catch (error) {
      const failed = apiErrorCodeOf(error);
      if (failed === 'not_signed_in') {
        await refresh();
      } else {
        setFailure(failed);
      }
    } finally {
      setSending(false);
    }
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: CodeRequest = { code };
    void send(async () => {
      const { recoveryCodes } = await apiRequest(
        setupConfirmResponseSchema,
        '/auth/setup/confirm',
        { method: 'POST', body },
      );
      setCode('');
      setStep({ step: 'codes', codes: recoveryCodes });
    });
  }

  function cancel() {
    void send(async () => {
      await apiRequest(null, '/auth/sign-out', { method: 'POST' });
      await refresh();
    });
  }

  const cancelButton = (
    <Button variant="secondary" onClick={cancel}>
      {t('setup.cancel')}
    </Button>
  );

  return (
    <div className={styles.page}>
      <PageHeading>{t('setup.heading')}</PageHeading>
      <Panel>
        {step.step === 'starting' && (
          <div className={styles.content}>
            <p className={styles.text}>{t('setup.starting')}</p>
            {failure !== null && <ErrorNotice code={failure} />}
            <div className={styles.actions}>{cancelButton}</div>
          </div>
        )}
        {step.step === 'start-failed' && (
          <div className={styles.content}>
            <ErrorNotice code={step.code} />
            {failure !== null && <ErrorNotice code={failure} />}
            <div className={styles.actions}>
              <Button variant="primary" onClick={() => void start()}>
                {t('setup.retry')}
              </Button>
              {cancelButton}
            </div>
          </div>
        )}
        {step.step === 'scan' && (
          <form className={styles.content} noValidate onSubmit={confirm}>
            <p className={styles.text}>{t('setup.scanHelp')}</p>
            <ScanCode uri={step.uri} />
            <figure className={styles.figure} aria-labelledby={keyCaptionId}>
              <figcaption id={keyCaptionId} className={styles.caption}>
                {t('setup.key')}
              </figcaption>
              <code className={styles.secret}>{groupsOfFour(step.key)}</code>
            </figure>
            <TextField
              label={t('setup.code')}
              type="text"
              autoComplete="one-time-code"
              value={code}
              onChange={setCode}
            />
            {failure !== null && <ErrorNotice code={failure} />}
            <div className={styles.actions}>
              <Button variant="primary" type="submit">
                {t('setup.submit')}
              </Button>
              {cancelButton}
            </div>
          </form>
        )}
        {step.step === 'codes' && (
          <RecoveryCodes codes={step.codes} onSaved={() => void refresh()} />
        )}
      </Panel>
    </div>
  );
}

/** The address an authenticator app scans, drawn on a canvas; the key stays to type in if it cannot be. */
function ScanCode({ uri }: { uri: string }) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (canvas.current === null) {
      return;
    }
    toCanvas(canvas.current, uri, { width: 200 }).catch(() => {
      setFailed(true);
    });
  }, [uri]);

  return failed ? (
    <p className={styles.text}>{t('setup.scanFailed')}</p>
  ) : (
    <canvas ref={canvas} className={styles.scan} role="img" aria-label={t('setup.scanLabel')} />
  );
}

/** The ten recovery codes, each in groups of four, shown once with a button to go on. */
function RecoveryCodes({ codes, onSaved }: { codes: string[]; onSaved: () => void }) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <div className={styles.content}>
      <h2 id={headingId} className={styles.subheading}>
        {t('setup.codesHeading')}
      </h2>
      <p className={styles.text}>{t('setup.codesHelp')}</p>
      <ul className={styles.codes} aria-labelledby={headingId}>
        {codes.map((recoveryCode) => (
          <li key={recoveryCode} className={styles.secret}>
            {groupsOfFour(recoveryCode)}
          </li>
        ))}
      </ul>
      <div className={styles.actions}>
        <Button variant="primary" onClick={onSaved}>
          {t('setup.saved')}
        </Button>
      </div>
    </div>
  );
}
