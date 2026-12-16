import type { TeamMember } from '@herstelcoach/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useMe } from '../../session/session-provider.tsx';
import { useChange } from '../../session/use-change.ts';
import { AskFirst } from '../../ui/ask-first.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import listStyles from '../../ui/separated-list.module.css';
import { type ActivePractitioner, AddMemberForm } from '../team/add-member-form.tsx';
import { TeamMemberRow } from '../team/team-member-row.tsx';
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
              <TeamMemberRow key={member.id} member={member} own={own}>
                {!(member.active && activeMembers === 1) &&
                  (own && leaving ? (
                    <AskFirst
                      question={t('teamPanel.leaveQuestion')}
                      confirmLabel={t('teamPanel.leaveConfirm')}
                      cancelLabel={t('teamPanel.leaveCancel')}
                      onConfirm={() => remove(member)}
                      onCancel={() => setLeaving(false)}
                    />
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
              </TeamMemberRow>
            );
          })}
        </ul>
        {conflict !== null && <Notice>{t('teamPanel.conflict.remove')}</Notice>}
        {failure !== null && <ErrorNotice code={failure} />}
        {adding ? (
          <AddToTeam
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
 * The form that adds a member, sending the addition as the team's member who chose it: a failed
 * addition keeps what was chosen.
 */
function AddToTeam({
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
  const { failure, conflict, run } = useChange<'add'>(reload);

  function add(practitioner: ActivePractitioner) {
    void run('add', async () => {
      await apiRequest(null, membersPath(clientId), {
        method: 'POST',
        body: { practitionerId: practitioner.id },
      });
      onDone();
      await reload();
    });
  }

  return (
    <AddMemberForm
      team={team}
      onAdd={add}
      onCancel={onDone}
      conflict={conflict !== null}
      failure={failure}
    />
  );
}
