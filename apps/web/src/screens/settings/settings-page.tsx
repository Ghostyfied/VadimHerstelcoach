import {
  type Language,
  type LanguageChangeRequest,
  languages,
  type PasswordChangeRequest,
} from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { addressFor } from '../../session/guards.tsx';
import { useMe, useSession } from '../../session/session-provider.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { NewPasswordField, useNewPassword } from '../../ui/new-password-field.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { TextField } from '../../ui/text-field.tsx';
import styles from './settings-page.module.css';

/**
 * The signed-in person's own settings: the language of their account and their password. Each is
 * a form of its own. A session that is over when either is saved sends the person to sign in.
 */
export function SettingsPage() {
  const { t } = useTranslation();

  return (
    <div className={`${styles.page} ${formStyles.narrow}`}>
      <PageHeading>{t('settings.heading')}</PageHeading>
      <LanguageForm />
      <PasswordForm />
      <p className={styles.text}>
        <Link to={addressFor('full')}>{t('settings.toHome')}</Link>
      </p>
    </div>
  );
}

/**
 * The account's language, saved with the server; the session is then asked for again, and every
 * text follows the account's new language. The browser's own stored choice is left as it is.
 */
function LanguageForm() {
  const { t } = useTranslation();
  const me = useMe();
  const { refresh } = useSession();
  const heading = useId();
  const [chosen, setChosen] = useState<Language>(me.language);
  const [saved, setSaved] = useState(false);
  const { failure, submit } = useSubmit();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: LanguageChangeRequest = { language: chosen };
    void submit(async () => {
      setSaved(false);
      await apiRequest(null, '/me/language', { method: 'PUT', body });
      await refresh();
      setSaved(true);
    });
  }

  return (
    <Panel>
      <form className={formStyles.form} aria-labelledby={heading} noValidate onSubmit={save}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('settings.language')}
        </h2>
        <div className={formStyles.choices}>
          {languages.map((language) => (
            <label key={language} className={formStyles.choice}>
              <input
                type="radio"
                name="language"
                value={language}
                checked={chosen === language}
                onChange={() => setChosen(language)}
              />
              {t(`languages.${language}`)}
            </label>
          ))}
        </div>
        {failure !== null && <ErrorNotice code={failure} />}
        {saved && (
          <p className={styles.text} role="status">
            {t('settings.languageSaved')}
          </p>
        )}
        <div className={formStyles.actions}>
          <Button variant="primary" type="submit">
            {t('settings.languageSubmit')}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/**
 * A new password, given the current one. The new one's length is checked here first, counted as
 * the server counts it. A change keeps this session and ends every other one; both fields are then
 * emptied. A refusal keeps what was typed, and nothing is sent again but on a press: every wrong
 * current password is counted on the session, and the fifth ends it.
 */
function PasswordForm() {
  const { t } = useTranslation();
  const heading = useId();
  const [current, setCurrent] = useState('');
  const next = useNewPassword();
  const [changed, setChanged] = useState(false);
  const { failure, submit } = useSubmit();

  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChanged(false);
    if (!next.hasRightLength()) {
      return;
    }
    const body: PasswordChangeRequest = { current, next: next.value };
    void submit(async () => {
      await apiRequest(null, '/me/password', { method: 'POST', body });
      setCurrent('');
      next.setValue('');
      setChanged(true);
    });
  }

  return (
    <Panel>
      <form className={formStyles.form} aria-labelledby={heading} noValidate onSubmit={change}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('settings.password')}
        </h2>
        <TextField
          label={t('settings.currentPassword')}
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={setCurrent}
        />
        <NewPasswordField label={t('settings.newPassword')} password={next} />
        {next.wrongLength ? null : failure === 'too_many_attempts' ? (
          // Nothing was changed or counted: another change of the account was running, or the
          // server was busy.
          <Notice>{t('settings.passwordNotChecked')}</Notice>
        ) : (
          failure !== null && <ErrorNotice code={failure} />
        )}
        {changed && (
          <p className={styles.text} role="status">
            {t('settings.passwordChanged')}
          </p>
        )}
        <div className={formStyles.actions}>
          <Button variant="primary" type="submit">
            {t('settings.passwordSubmit')}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
