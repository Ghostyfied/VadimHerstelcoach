import { type TeamOverviewResponse, teamOverviewResponseSchema } from '@herstelcoach/shared';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type ApiErrorCode, apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { useOwnerChange } from '../../owner/use-owner-change.ts';
import { useMe } from '../../session/session-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import listStyles from '../../ui/separated-list.module.css';
import { type ActivePractitioner, AddMemberForm } from '../team/add-member-form.tsx';
import { TeamMemberRow } from '../team/team-member-row.tsx';
import styles from './team-overview-page.module.css';

type Client = TeamOverviewResponse['clients'][number];

/** What the owner can do to a client's team from the overview. */
type Action = 'add' | 'remove';

/** A change sent: what, to whose team, and the name of the practitioner added or removed. */
interface Sent {
  clientId: string;
  action: Action;
  name: string;
}

/** What a client's block is told of the last change sent to its team. */
interface Told {
  /** That change, made. */
  done: Sent | null;
  /** That change, refused as `conflict`. */
  conflict: Action | null;
  /** That change, failed with this code. */
  failure: { action: Action; code: ApiErrorCode } | null;
}

function membersPath(clientId: string): string {
  return `/team-overview/${encodeURIComponent(clientId)}/members`;
}

/**
 * The owner's overview of every client's treatment team: each client's name and the members of
 * their team, a client with no active member marked, and how many such clients there are. The
 * owner adds any active practitioner, themself included, to any client's team, and removes any
 * member, the last one included, with one press: they add them again to undo it. Every change asks
 * for a fresh code first when the server wants one; what it did, or why it was refused, is said in
 * the block of the client it was for, and the overview is loaded again.
 */
export function TeamOverviewPage() {
  const { t } = useTranslation();
  const { state: overview, load } = useLoaded(() =>
    apiRequest(teamOverviewResponseSchema, '/team-overview'),
  );
  const { failure, conflict, run, dialog } = useOwnerChange<Action>(load);
  const [sent, setSent] = useState<Sent | null>(null);
  const [done, setDone] = useState<Sent | null>(null);

  function change(sending: Sent, request: () => Promise<void>, made?: () => void) {
    void run(sending.action, async () => {
      setSent(sending);
      try {
        await request();
      } catch (error) {
        // A code asked for is no failure yet: what the last change did stays until this one ends.
        if (apiErrorCodeOf(error) !== 'second_step_required') {
          setDone(null);
        }
        throw error;
      }
      made?.();
      setDone(sending);
      await load();
    });
  }

  function toldTo(clientId: string): Told {
    return {
      done: done?.clientId === clientId ? done : null,
      conflict: sent?.clientId === clientId ? conflict : null,
      failure:
        sent?.clientId === clientId && failure !== null
          ? { action: sent.action, code: failure }
          : null,
    };
  }

  const unattended =
    overview.status === 'loaded'
      ? overview.value.clients.filter((client) => client.noActiveMember).length
      : 0;

  return (
    <div className={styles.page}>
      <PageHeading>{t('teamOverview.heading')}</PageHeading>
      <p className={styles.text}>{t('teamOverview.intro')}</p>
      {overview.status === 'loaded' && overview.value.clients.length > 0 && (
        <p className={unattended > 0 ? styles.attention : styles.text}>
          {unattended > 0
            ? t('teamOverview.unattended', { number: unattended })
            : t('teamOverview.allAttended')}
        </p>
      )}
      {overview.status === 'loading' && (
        <Panel>
          <p className={styles.text}>{t('teamOverview.loading')}</p>
        </Panel>
      )}
      {overview.status === 'failed' && (
        <Panel>
          <LoadFailed
            code={overview.code}
            retryLabel={t('teamOverview.retry')}
            onRetry={() => void load()}
          />
        </Panel>
      )}
      {overview.status === 'loaded' && overview.value.clients.length === 0 && (
        <Panel>
          <p className={styles.text}>{t('teamOverview.empty')}</p>
        </Panel>
      )}
      {overview.status === 'loaded' && overview.value.clients.length > 0 && (
        <ul className={styles.clients}>
          {overview.value.clients.map((client) => (
            <li key={client.id}>
              <ClientTeam
                client={client}
                told={toldTo(client.id)}
                onAdd={(practitioner, made) =>
                  change(
                    { clientId: client.id, action: 'add', name: practitioner.name },
                    () =>
                      apiRequest(null, membersPath(client.id), {
                        method: 'POST',
                        body: { practitionerId: practitioner.id },
                      }),
                    made,
                  )
                }
                onRemove={(member) =>
                  change({ clientId: client.id, action: 'remove', name: member.name }, () =>
                    apiRequest(null, `${membersPath(client.id)}/${encodeURIComponent(member.id)}`, {
                      method: 'DELETE',
                    }),
                  )
                }
                onOpenAdding={() =>
                  // A refused addition of an earlier form is not this new form's to say.
                  setSent((held) =>
                    held?.clientId === client.id && held.action === 'add' ? null : held,
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </div>
  );
}

/**
 * One client's block: the name, the mark when nobody on the team is active, what the last change
 * to this team did or why it failed, the members, each with the button that removes them, and the
 * form that adds one. The form's choice is the block's own, so another block's form leaves it be.
 */
function ClientTeam({
  client,
  told,
  onAdd,
  onRemove,
  onOpenAdding,
}: {
  client: Client;
  told: Told;
  /** Adds `practitioner`; `made` closes the form once the addition is made. */
  onAdd: (practitioner: ActivePractitioner, made: () => void) => void;
  onRemove: (member: Client['team'][number]) => void;
  onOpenAdding: () => void;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const heading = useId();
  const [adding, setAdding] = useState(false);

  return (
    <Panel>
      <section
        aria-labelledby={heading}
        className={`${styles.block} ${client.noActiveMember ? styles.marked : ''}`}
      >
        <div className={styles.top}>
          <h2 id={heading} className={`${headingStyles.heading} ${styles.name}`}>
            {client.name}
          </h2>
          {client.noActiveMember && (
            <span className={styles.mark}>{t('teamOverview.noActiveMember')}</span>
          )}
        </div>
        {told.done !== null && (
          <p className={styles.text} role="status">
            {t(`teamOverview.done.${told.done.action}`, { name: told.done.name })}
          </p>
        )}
        {told.failure?.action === 'remove' && <ErrorNotice code={told.failure.code} />}
        {client.team.length === 0 ? (
          <p className={styles.text}>{t('teamOverview.emptyTeam')}</p>
        ) : (
          <ul className={listStyles.list}>
            {client.team.map((member) => (
              <TeamMemberRow key={member.id} member={member} own={member.id === me.id}>
                <div>
                  <Button variant="secondary" onClick={() => onRemove(member)}>
                    {t('teamOverview.remove')}
                  </Button>
                </div>
              </TeamMemberRow>
            ))}
          </ul>
        )}
        {adding ? (
          <AddMemberForm
            team={client.team}
            onAdd={(practitioner) => onAdd(practitioner, () => setAdding(false))}
            onCancel={() => setAdding(false)}
            conflict={told.conflict === 'add'}
            failure={told.failure?.action === 'add' ? told.failure.code : null}
          />
        ) : (
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenAdding();
                setAdding(true);
              }}
            >
              {t('teamOverview.add')}
            </Button>
          </div>
        )}
      </section>
    </Panel>
  );
}
