import {
  type ClientCreateRequest,
  clientCreateResponseSchema,
  type Language,
  languages,
} from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useMe } from '../../session/session-provider.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { TextField } from '../../ui/text-field.tsx';
import { type Created, summaryAddress } from './client-summary-page.tsx';
import styles from './create-client-form.module.css';

/**
 * A new client: their name, email address and the language of their account, the practitioner's
 * own language chosen to start with. The server invites the client and makes the practitioner the
 * first member of their team; the new client's summary then says whether the email was sent. A
 * refusal keeps what was typed and chosen.
 */
export function CreateClientForm({ onCancel }: { onCancel: () => void }) {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const heading = useId();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [language, setLanguage] = useState<Language>(me.language);
  const { failure, submit } = useSubmit();

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: ClientCreateRequest = { name, email, language };
    void submit(async () => {
      const { id, emailSent } = await apiRequest(clientCreateResponseSchema, '/clients', {
        method: 'POST',
        body,
      });
      const state: Created = { created: { emailSent } };
      await navigate(summaryAddress(id), { state });
    });
  }

  return (
    <div className={formStyles.narrow}>
      <Panel>
        <form className={formStyles.form} aria-labelledby={heading} noValidate onSubmit={create}>
          <h2 id={heading} className={headingStyles.heading}>
            {t('createClient.heading')}
          </h2>
          <p className={styles.text}>{t('createClient.help')}</p>
          {/* Someone else's name and address: nothing of the practitioner's own is filled in. */}
          <TextField
            label={t('createClient.name')}
            type="text"
            autoComplete="off"
            value={name}
            onChange={setName}
          />
          <TextField
            label={t('createClient.email')}
            type="email"
            autoComplete="off"
            value={email}
            onChange={setEmail}
          />
          <fieldset className={formStyles.choices}>
            <legend className={formStyles.legend}>{t('createClient.language')}</legend>
            {languages.map((choice) => (
              <label key={choice} className={formStyles.choice}>
                <input
                  type="radio"
                  name="language"
                  value={choice}
                  checked={language === choice}
                  onChange={() => setLanguage(choice)}
                />
                {t(`languages.${choice}`)}
              </label>
            ))}
          </fieldset>
          {failure !== null && <ErrorNotice code={failure} />}
          <div className={formStyles.actions}>
            <Button variant="primary" type="submit">
              {t('createClient.submit')}
            </Button>
            <Button variant="secondary" onClick={onCancel}>
              {t('createClient.cancel')}
            </Button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
