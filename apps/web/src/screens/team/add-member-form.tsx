import {
  type ActivePractitionerListResponse,
  activePractitionerListResponseSchema,
  type TeamMember,
} from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type ApiErrorCode, apiRequest } from '../../api/api-client.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { LoadFailed } from '../../ui/load-failed.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import styles from './add-member-form.module.css';

export type ActivePractitioner = ActivePractitionerListResponse['practitioners'][number];

interface AddMemberFormProps {
  /** The team as shown: its members are no choice. */
  team: readonly TeamMember[];
  /** Adds the chosen practitioner; the caller sends the change and closes the form when it is made. */
  onAdd: (practitioner: ActivePractitioner) => void;
  onCancel: () => void;
  /** Whether the last addition sent from this form was refused as `conflict`. */
  conflict: boolean;
  /** The code of the last addition sent from this form that failed otherwise. */
  failure: ApiErrorCode | null;
}

/**
 * The choice of an active practitioner of the organisation who is not on the team yet, loaded as
 * the form opens, and handed to `onAdd` on its button. What was chosen stays while the form is
 * open, also when an addition fails.
 */
export function AddMemberForm({ team, onAdd, onCancel, conflict, failure }: AddMemberFormProps) {
  const { t } = useTranslation();
  const heading = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [unchosen, setUnchosen] = useState(false);
  const { state: practitioners, load } = useLoaded(() =>
    apiRequest(activePractitionerListResponseSchema, '/active-practitioners'),
  );
  const candidates =
    practitioners.status === 'loaded'
      ? practitioners.value.practitioners.filter(
          (practitioner) => !team.some((member) => member.id === practitioner.id),
        )
      : [];
  // One chosen a moment ago who has since joined the team is no longer a choice.
  const choice = candidates.find(({ id }) => id === chosen);

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUnchosen(choice === undefined);
    if (choice !== undefined) {
      onAdd(choice);
    }
  }

  return (
    <form
      className={`${formStyles.form} ${formStyles.narrow} ${styles.adding}`}
      aria-labelledby={heading}
      noValidate
      onSubmit={add}
    >
      <h3 id={heading} className={headingStyles.heading}>
        {t('addMember.heading')}
      </h3>
      {practitioners.status === 'loading' && (
        <p className={styles.text}>{t('addMember.loading')}</p>
      )}
      {practitioners.status === 'failed' && (
        <LoadFailed
          code={practitioners.code}
          retryLabel={t('addMember.retry')}
          onRetry={() => void load()}
        />
      )}
      {practitioners.status === 'loaded' && candidates.length === 0 && (
        <p className={styles.text}>{t('addMember.noneToAdd')}</p>
      )}
      {candidates.length > 0 && (
        <fieldset className={formStyles.choices}>
          <legend className={formStyles.legend}>{t('addMember.choose')}</legend>
          {candidates.map((practitioner) => (
            <label key={practitioner.id} className={`${formStyles.choice} ${styles.candidate}`}>
              <input
                type="radio"
                name="practitioner"
                value={practitioner.id}
                checked={choice?.id === practitioner.id}
                onChange={() => setChosen(practitioner.id)}
              />
              {/* The space keeps the name and the role label apart in the radio's spoken name. */}
              <span className={styles.candidateText}>
                <span>{practitioner.name}</span>{' '}
                <span>{t(`roleLabels.${practitioner.roleLabel}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {unchosen && <Notice>{t('addMember.chooseFirst')}</Notice>}
      {conflict && <Notice>{t('addMember.conflict')}</Notice>}
      {failure !== null && <ErrorNotice code={failure} />}
      <div className={formStyles.actions}>
        {candidates.length > 0 && (
          <Button variant="primary" type="submit">
            {t('addMember.submit')}
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel}>
          {t('addMember.cancel')}
        </Button>
      </div>
    </form>
  );
}
