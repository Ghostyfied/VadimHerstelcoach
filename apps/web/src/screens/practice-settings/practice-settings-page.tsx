import {
  MAX_INACTIVITY_DAYS,
  type PracticeSettings,
  practiceSettingsSchema,
} from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useOwnerChange } from '../../owner/use-owner-change.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import styles from './practice-settings-page.module.css';

/** The whole number `text` holds, written in digits only, else `null`. */
function wholeNumberIn(text: string): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

/** The settings as `text` sends them: a whole number the shared schema takes, else `null`. */
function settingsIn(text: string): PracticeSettings | null {
  const parsed = practiceSettingsSchema.safeParse({ inactivityDays: wholeNumberIn(text) });
  return parsed.success ? parsed.data : null;
}

/**
 * The owner's settings of the practice: after how many days without a logged training a client is
 * signalled, for every client without a number of their own.
 */
export function PracticeSettingsPage() {
  const { t } = useTranslation();
  const { state: settings, load } = useLoaded(() =>
    apiRequest(practiceSettingsSchema, '/practice-settings'),
  );

  return (
    <div className={`${styles.page} ${formStyles.narrow}`}>
      <PageHeading>{t('practiceSettings.heading')}</PageHeading>
      {settings.status === 'loading' && (
        <p className={styles.text}>{t('practiceSettings.loading')}</p>
      )}
      {settings.status === 'failed' && (
        <LoadFailed
          code={settings.code}
          retryLabel={t('practiceSettings.retry')}
          onRetry={() => void load()}
        />
      )}
      {settings.status === 'loaded' && (
        <InactivityDaysForm held={settings.value.inactivityDays} reload={load} />
      )}
    </div>
  );
}

/**
 * The practice's inactivity days, `held` to start with. A number outside 1 to 90 is marked and not
 * sent; the change asks for a fresh code when the server wants one. What was typed stays after a
 * refusal.
 */
function InactivityDaysForm({ held, reload }: { held: number; reload: () => Promise<void> }) {
  const { t } = useTranslation();
  const heading = useId();
  const field = useId();
  const [text, setText] = useState(String(held));
  const [wrong, setWrong] = useState(false);
  const [saved, setSaved] = useState(false);
  const { failure, run, dialog } = useOwnerChange<'save'>(reload);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const body = settingsIn(text);
    setWrong(body === null);
    if (body === null) {
      return;
    }
    void run('save', async () => {
      await apiRequest(null, '/practice-settings', { method: 'PUT', body });
      setSaved(true);
    });
  }

  function change(typed: string) {
    setText(typed);
    setSaved(false);
  }

  return (
    <Panel>
      <form className={formStyles.form} aria-labelledby={heading} noValidate onSubmit={save}>
        <h2 id={heading} className={styles.heading}>
          {t('practiceSettings.inactivity')}
        </h2>
        <p className={styles.help}>{t('practiceSettings.inactivityHelp')}</p>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={field}>
            {t('practiceSettings.inactivityDays')}
          </label>
          <span className={styles.entry}>
            <input
              id={field}
              className={wrong ? `${styles.input} ${styles.wrong}` : styles.input}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={wrong || undefined}
              value={text}
              onChange={(event) => change(event.target.value)}
            />
            <span className={styles.unit}>
              {t('practiceSettings.daysUnit', { count: wholeNumberIn(text) ?? held })}
            </span>
          </span>
        </div>
        {wrong && <Notice>{t('practiceSettings.wrongDays', { max: MAX_INACTIVITY_DAYS })}</Notice>}
        {!wrong && failure !== null && <ErrorNotice code={failure} />}
        {saved && (
          <p className={styles.text} role="status">
            {t('practiceSettings.saved')}
          </p>
        )}
        <div className={formStyles.actions}>
          <Button variant="primary" type="submit">
            {t('practiceSettings.save')}
          </Button>
        </div>
      </form>
      {dialog}
    </Panel>
  );
}
