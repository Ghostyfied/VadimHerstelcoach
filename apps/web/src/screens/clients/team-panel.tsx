import { activePractitionerListResponseSchema, type TeamMember } from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useMe } from '../../session/session-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { Panel } from '../../ui/panel.tsx';
import styles from './team-panel.module.css';
import { useChange } from './use-change.ts';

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
 * that would leave the team with no active member is not offered. After a change the summary is
 * loaded again; a practitioner who has left the team no longer reaches the client, and goes to
 * their client list instead.
 */
export function TeamPanel({ clientId, team, reload }: TeamPanelProps) {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const { failure, conflict, run } = useChange<'remove'>(reload, { notFoundReloads: true });
  const activeMembers = team.filter((member) => member.active).length;

  function remove(member: TeamMember) {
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
        <h2 className={styles.heading}>{t('teamPanel.heading')}</h2>
        {team.length === 0 ? (
          <p className={styles.text}>{t('teamPanel.empty')}</p>
        ) : (
          <ul className={styles.list}>
            {team.map((member) => (
              <li key={member.id} className={styles.member}>
                <div className={styles.who}>
                  <span className={styles.name}>
                    <strong>{member.name}</strong>
                    {member.id === me.id && <span>{t('teamPanel.you')}</span>}
                  </span>
                  <span>{t(`roleLabels.${member.roleLabel}`)}</span>
                  {!member.active && <span>{t('teamPanel.inactive')}</span>}
                </div>
                {!(member.active && activeMembers === 1) && (
                  <div>
                    <Button variant="secondary" onClick={() => remove(member)}>
                      {t(member.id === me.id ? 'teamPanel.leave' : 'teamPanel.remove')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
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
  const { failure, conflict, run } = useChange<'add'>(reload, { notFoundReloads: true });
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
    <form className={styles.form} aria-labelledby={heading} noValidate onSubmit={add}>
      <h3 id={heading} className={styles.heading}>
        {t('teamPanel.add')}
      </h3>
      {practitioners.status === 'loading' && (
        <p className={styles.text}>{t('teamPanel.loading')}</p>
      )}
      {practitioners.status === 'failed' && (
        <>
          <ErrorNotice code={practitioners.code} />
          <div>
            <Button variant="secondary" onClick={() => void load()}>
              {t('teamPanel.retry')}
            </Button>
          </div>
        </>
      )}
      {practitioners.status === 'loaded' && candidates.length === 0 && (
        <p className={styles.text}>{t('teamPanel.noneToAdd')}</p>
      )}
      {candidates.length > 0 && (
        <fieldset className={styles.choices}>
          <legend className={styles.legend}>{t('teamPanel.choose')}</legend>
          {candidates.map((practitioner) => (
            <label key={practitioner.id} className={styles.choice}>
              <input
                type="radio"
                name="practitioner"
                value={practitioner.id}
                checked={choice === practitioner.id}
                onChange={() => setChosen(practitioner.id)}
              />
              {/* The space keeps the name and the role label apart in the radio's spoken name. */}
              <span className={styles.name}>{practitioner.name}</span>{' '}
              <span>{t(`roleLabels.${practitioner.roleLabel}`)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {unchosen && <Notice>{t('teamPanel.chooseFirst')}</Notice>}
      {conflict !== null && <Notice>{t('teamPanel.conflict.add')}</Notice>}
      {failure !== null && <ErrorNotice code={failure} />}
      <div className={styles.actions}>
        {candidates.length > 0 && (
          <Button variant="secondary" type="submit">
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
