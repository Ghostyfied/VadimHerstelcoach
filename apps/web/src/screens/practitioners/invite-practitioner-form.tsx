import {
  type Language,
  languages,
  type PractitionerInviteRequest,
  practitionerInviteResponseSchema,
  type RoleLabel,
  roleLabels,
} from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useOwnerChange } from '../../owner/use-owner-change.ts';
import { useMe } from '../../session/session-provider.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { TextField } from '../../ui/text-field.tsx';
import styles from './invite-practitioner-form.module.css';

interface InvitePractitionerFormProps {
  /** Loads the list of practitioners again. */
  reload: () => Promise<void>;
  onCancel: () => void;
  /** The practitioner was invited; whether the invitation's email was sent. */
  onInvited: (invited: { id: string; name: string }, emailSent: boolean) => void;
}

/**
 * A new practitioner: their name, email address, role label and the language of their account,
 * the owner's own language chosen to start with and no role label until the owner picks one. The
 * server invites them, or invites again a practitioner whose invitation to that address was
 * withdrawn. A refusal keeps what was typed and chosen.
 */
export function InvitePractitionerForm({
  reload,
  onCancel,
  onInvited,
}: InvitePractitionerFormProps) {
  const { t } = useTranslation();
  const me = useMe();
  const heading = useId();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roleLabel, setRoleLabel] = useState<RoleLabel | null>(null);
  const [language, setLanguage] = useState<Language>(me.language);
  const [roleMissing, setRoleMissing] = useState(false);
  const { failure, run, dialog } = useOwnerChange<'invite'>(reload);

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRoleMissing(roleLabel === null);
    if (roleLabel === null) {
      return;
    }
    const body: PractitionerInviteRequest = { name, email, roleLabel, language };
    void run('invite', async () => {
      const { id, emailSent } = await apiRequest(
        practitionerInviteResponseSchema,
        '/practitioners',
        {
          method: 'POST',
          body,
        },
      );
      onInvited({ id, name }, emailSent);
      await reload();
    });
  }

  return (
    <div className={formStyles.narrow}>
      <Panel>
        <form className={formStyles.form} aria-labelledby={heading} noValidate onSubmit={invite}>
          <h2 id={heading} className={headingStyles.heading}>
            {t('invitePractitioner.heading')}
          </h2>
          <p className={styles.text}>{t('invitePractitioner.help')}</p>
          {/* Someone else's name and address: nothing of the owner's own is filled in. */}
          <TextField
            label={t('invitePractitioner.name')}
            type="text"
            autoComplete="off"
            value={name}
            onChange={setName}
          />
          <TextField
            label={t('invitePractitioner.email')}
            type="email"
            autoComplete="off"
            value={email}
            onChange={setEmail}
          />
          <fieldset className={formStyles.choices}>
            <legend className={formStyles.legend}>{t('invitePractitioner.roleLabel')}</legend>
            {roleLabels.map((choice) => (
              <label key={choice} className={formStyles.choice}>
                <input
                  type="radio"
                  name="roleLabel"
                  value={choice}
                  checked={roleLabel === choice}
                  onChange={() => setRoleLabel(choice)}
                />
                {t(`roleLabels.${choice}`)}
              </label>
            ))}
          </fieldset>
          {roleMissing && <Notice>{t('invitePractitioner.chooseRole')}</Notice>}
          <fieldset className={formStyles.choices}>
            <legend className={formStyles.legend}>{t('invitePractitioner.language')}</legend>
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
              {t('invitePractitioner.submit')}
            </Button>
            <Button variant="secondary" onClick={onCancel}>
              {t('invitePractitioner.cancel')}
            </Button>
          </div>
        </form>
      </Panel>
      {dialog}
    </div>
  );
}
