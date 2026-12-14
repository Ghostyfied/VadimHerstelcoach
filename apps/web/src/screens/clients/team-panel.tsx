import { activePractitionerListResponseSchema, type TeamMember } from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useMe } from '../../session/session-provider.tsx';
import { useChange } from '../../session/use-change.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import listStyles from '../../ui/separated-list.module.css';
import styles from './team-panel.module.css';

interface TeamPanelProps {
  clientId: string;
  team: TeamMember[];
  /** Loads the client's summary again. */
  reload: () => Promise<void>;
}

function membersPath(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}/team-members`;
}

/**
 * A client's treatment team on their summary: each member, and the changes a member of the team
 * makes — adding an active practitioner, and removing a member, themself included. The removal
 * that would leave the team with no active member is not offered. Leaving the team oneself is
 * asked about first, since only someone else can undo it. After a change the summary is loaded
 * again; a practitioner who has left the team no longer reaches the client, and goes to their
 * client list instead.
 */
export function TeamPanel({ clientId, team, reload }: TeamPanelProps) {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { failure, conflict, run } = useChange<'remove'>(reload);
  const activeMembers = team.filter((member) => member.active).length;

  function remove(member: TeamMember) {
    setLeaving(false);
    void run('remove', async () => {
      await apiRequest(null, `${membersPath(clientId)}/${encodeURIComponent(member.id)}`, {
        method: 'DELETE',
      });
      if (member.id === me.id) {
        await navigate('/clients');
      } else {
        await reload();
      }
    });
  }

  return (
    <Panel>
      <div className={styles.panel}>
        <h2 className={headingStyles.heading}>{t('teamPanel.heading')}</h2>
        <ul className={listStyles.list}>
          {team.map((member) => {
            const own = member.id === me.id;
            return (
              <li key={member.id} className={`${listStyles.item} ${styles.member}`}>
                <div className={styles.who}>
                  <span className={styles.name}>
                    <strong>{member.name}</strong>
                    {own && <span>{t('teamPanel.you')}</span>}
                  </span>
                  <span>{t(`roleLabels.${member.roleLabel}`)}</span>
                  {!member.active && <span>{t('teamPanel.inactive')}</span>}
                </div>
                {!(member.active && activeMembers === 1) &&
                  (own && leaving ? (
                    <div className={styles.leaving}>
                      <p className={styles.text}>{t('teamPanel.leaveQuestion')}</p>
                      <div className={formStyles.actions}>
                        <Button variant="secondary" onClick={() => remove(member)}>
                          {t('teamPanel.leaveConfirm')}
                        </Button>
                        <Button variant="secondary" onClick={() => setLeaving(false)}>
                          {t('teamPanel.leaveCancel')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <Button
                        variant="secondary"
                        onClick={() => (own ? setLeaving(true) : remove(member))}
                      >
                        {t(own ? 'teamPanel.leave' : 'teamPanel.remove')}
                      </Button>
                    </div>
                  ))}
              </li>
            );
          })}
        </ul>
        {conflict !== null && <Notice>{t('teamPanel.conflict.remove')}</Notice>}
        {failure !== null && <ErrorNotice code={failure} />}
        {adding ? (
          <AddMemberForm
            clientId={clientId}
            team={team}
            reload={reload}
            onDone={() => setAdding(false)}
          />
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setAdding(true)}>
              {t('teamPanel.add')}
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

/**
 * The choice of an active practitioner of the organisation who is not on the team yet, loaded as
 * the form opens, and added on its button. A failed addition keeps what was chosen.
 */
function AddMemberForm({
  clientId,
  team,
  reload,
  onDone,
}: {
  clientId: string;
  team: TeamMember[];
  reload: () => Promise<void>;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const heading = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [unchosen, setUnchosen] = useState(false);
  const { state: practitioners, load } = useLoaded(() =>
    apiRequest(activePractitionerListResponseSchema, '/active-practitioners'),
  );
  const { failure, conflict, run } = useChange<'add'>(reload);
  const candidates =
    practitioners.status === 'loaded'
      ? practitioners.value.practitioners.filter(
          (practitioner) => !team.some((member) => member.id === practitioner.id),
        )
      : [];
  // One chosen a moment ago who has since joined the team is no longer a choice.
  const choice = candidates.some(({ id }) => id === chosen) ? chosen : null;

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUnchosen(choice === null);
    if (choice === null) {
      return;
    }
    void run('add', async () => {
      await apiRequest(null, membersPath(clientId), {
        method: 'POST',
        body: { practitionerId: choice },
      });
      onDone();
      await reload();
    });
  }

  return (
    <form
      className={`${formStyles.form} ${styles.adding}`}
      aria-labelledby={heading}
      noValidate
      onSubmit={add}
    >
      <h3 id={heading} className={headingStyles.heading}>
        {t('teamPanel.add')}
      </h3>
      {practitioners.status === 'loading' && (
        <p className={styles.text}>{t('teamPanel.loading')}</p>
      )}
      {practitioners.status === 'failed' && (
        <LoadFailed
          code={practitioners.code}
          retryLabel={t('teamPanel.retry')}
          onRetry={() => void load()}
        />
      )}
      {practitioners.status === 'loaded' && candidates.length === 0 && (
        <p className={styles.text}>{t('teamPanel.noneToAdd')}</p>
      )}
      {candidates.length > 0 && (
        <fieldset className={formStyles.choices}>
          <legend className={formStyles.legend}>{t('teamPanel.choose')}</legend>
          {candidates.map((practitioner) => (
            <label key={practitioner.id} className={`${formStyles.choice} ${styles.candidate}`}>
              <input
                type="radio"
                name="practitioner"
                value={practitioner.id}
                checked={choice === practitioner.id}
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
      {unchosen && <Notice>{t('teamPanel.chooseFirst')}</Notice>}
      {conflict !== null && <Notice>{t('teamPanel.conflict.add')}</Notice>}
      {failure !== null && <ErrorNotice code={failure} />}
      <div className={formStyles.actions}>
        {candidates.length > 0 && (
          <Button variant="primary" type="submit">
            {t('teamPanel.addSubmit')}
          </Button>
        )}
        <Button variant="secondary" onClick={onDone}>
          {t('teamPanel.cancel')}
        </Button>
      </div>
    </form>
  );
}
