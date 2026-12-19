import {
  clientInvitationResendResponseSchema,
  clientOverviewSchema,
  clientSummaryResponseSchema,
  type InvitationResendRequest,
} from '@herstelcoach/shared';
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useChange } from '../../session/use-change.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button, LinkButton } from '../../ui/button.tsx';
import { EmailNotSent } from '../../ui/email-not-sent.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { TextField } from '../../ui/text-field.tsx';
import { FeedPanel, useFeed } from '../client-overview/feed-panel.tsx';
import { InactivityDaysPanel } from '../client-overview/inactivity-days-panel.tsx';
import { OverviewPanel } from '../client-overview/overview-panel.tsx';
import { TrajectoryPanel } from '../client-overview/trajectory-panel.tsx';
import { schemaAddress } from '../schema-editor/schema-editor-page.tsx';
import styles from './client-summary-page.module.css';
import { TeamPanel } from './team-panel.tsx';

/** What the form for a new client hands the summary it opens: whether the invitation's email was sent. */
export interface Created {
  created: { emailSent: boolean };
}

function createdIn(state: unknown): Created['created'] | null {
  const created = (state as Partial<Created> | null)?.created;
  return typeof created?.emailSent === 'boolean' ? created : null;
}

/** The address of a client's summary. */
export function summaryAddress(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}`;
}

/**
 * A client's summary, for a practitioner on the client's team: the client's name and state, the
 * way to the client's schema, an open invitation to send again or to a corrected address, the
 * client's open items, signals, trajectory, inactivity days and activity, and the treatment team
 * with its changes. A practitioner who does not reach the client is shown the not-found text and
 * nothing of the client.
 */
export function ClientSummaryPage() {
  const { clientId = '' } = useParams();
  // Another client's summary is another page, with nothing held from this one.
  return <Summary key={clientId} clientId={clientId} />;
}

function Summary({ clientId }: { clientId: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [created] = useState(() => createdIn(location.state));
  const { state: summary, load } = useLoaded(() =>
    apiRequest(clientSummaryResponseSchema, `/clients/${encodeURIComponent(clientId)}`),
  );

  // What the form for a new client said is said once: a reload of the page does not say it again.
  useEffect(() => {
    if (location.state !== null) {
      void navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  return (
    <div className={styles.page}>
      <PageHeading>
        {summary.status === 'loaded' ? summary.value.name : t('clientSummary.heading')}
      </PageHeading>
      {summary.status === 'loading' && <p className={styles.text}>{t('clientSummary.loading')}</p>}
      {summary.status === 'failed' && summary.code === 'not_found' && (
        <>
          <ErrorNotice code="not_found" />
          <p className={styles.text}>
            <Link to="/clients">{t('clientSummary.toClients')}</Link>
          </p>
        </>
      )}
      {summary.status === 'failed' && summary.code !== 'not_found' && (
        <LoadFailed
          code={summary.code}
          retryLabel={t('clientSummary.retry')}
          onRetry={() => void load()}
        />
      )}
      {summary.status === 'loaded' && (
        <>
          <Panel>
            <div className={styles.section}>
              <p className={styles.text}>
                {t('clientSummary.state', { state: t(`accountStates.${summary.value.state}`) })}
              </p>
              <div>
                <LinkButton variant="secondary" to={schemaAddress(clientId)}>
                  {t('clientSummary.schema')}
                </LinkButton>
              </div>
            </div>
          </Panel>
          <InvitationPanel
            clientId={clientId}
            invited={summary.value.state === 'invited'}
            created={created}
            reload={load}
          />
          <ClientRecord clientId={clientId} />
          <TeamPanel clientId={clientId} team={summary.value.team} reload={load} />
        </>
      )}
    </div>
  );
}

/**
 * The client's overview — open items and signals, trajectory and inactivity days — and their
 * activity: asked for once the summary is shown, and both asked for again after a change in any
 * of them, since a change shows in both. The trajectory and the inactivity days are shown from the
 * one overview once it is loaded; while it loads, or after its load failed, the open items' panel
 * says so.
 */
function ClientRecord({ clientId }: { clientId: string }) {
  const { state: overview, load: loadOverview } = useLoaded(() =>
    apiRequest(clientOverviewSchema, `/clients/${encodeURIComponent(clientId)}/overview`),
  );
  const feed = useFeed(clientId);
  const loadFeed = feed.load;
  const reload = useCallback(async () => {
    await Promise.all([loadOverview(), loadFeed()]);
  }, [loadOverview, loadFeed]);

  return (
    <>
      <OverviewPanel
        clientId={clientId}
        overview={overview}
        reload={reload}
        onRetry={() => void loadOverview()}
      />
      {overview.status === 'loaded' && (
        <>
          <TrajectoryPanel
            clientId={clientId}
            trajectory={overview.value.trajectory}
            next={overview.value.next}
            reload={reload}
          />
          <InactivityDaysPanel clientId={clientId} days={overview.value.days} reload={reload} />
        </>
      )}
      <FeedPanel clientId={clientId} feed={feed} />
    </>
  );
}

type InvitationAction = 'resend' | 'correct';

/** What the last invitation sent said: the client just created, an email sent, or none sent. */
type Outcome = 'created' | 'sent' | 'notSent' | null;

/**
 * An invited client's open invitation: sent again as it is, or to a corrected address. Shown
 * while the client is invited, and after a refusal for as long as it has that to say. What the
 * last invitation sent said stands at the top, above the buttons, where it is seen. A practitioner
 * who no longer reaches the client is answered `not_found`: the summary is then loaded again, and
 * shows that and nothing of the client.
 */
function InvitationPanel({
  clientId,
  invited,
  created,
  reload,
}: {
  clientId: string;
  invited: boolean;
  created: Created['created'] | null;
  reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const heading = useId();
  const [email, setEmail] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(
    created === null ? null : created.emailSent ? 'created' : 'notSent',
  );
  const { failure, conflict, run } = useChange<InvitationAction>(reload);

  function send(action: InvitationAction, body: InvitationResendRequest) {
    void run(action, async () => {
      setOutcome(null);
      const { emailSent } = await apiRequest(
        clientInvitationResendResponseSchema,
        `/clients/${encodeURIComponent(clientId)}/invitation`,
        { method: 'POST', body },
      );
      if (action === 'correct') {
        setEmail('');
      }
      setOutcome(emailSent ? 'sent' : 'notSent');
    });
  }

  function correct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send('correct', { correctedEmail: email });
  }

  if (!invited && conflict === null) {
    return null;
  }
  return (
    <Panel>
      <div className={styles.section}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('clientSummary.invitation')}
        </h2>
        {outcome === 'notSent' && <EmailNotSent onResend={() => send('resend', {})} />}
        {(outcome === 'created' || outcome === 'sent') && (
          <p className={styles.text} role="status">
            {t(outcome === 'created' ? 'clientSummary.created' : 'clientSummary.invitationSent')}
          </p>
        )}
        {invited && (
          <>
            <p className={styles.text}>{t('clientSummary.invitationOpen')}</p>
            <div>
              <Button variant="secondary" onClick={() => send('resend', {})}>
                {t('clientSummary.resend')}
              </Button>
            </div>
            <form
              className={`${formStyles.form} ${formStyles.narrow}`}
              aria-labelledby={heading}
              noValidate
              onSubmit={correct}
            >
              <TextField
                label={t('clientSummary.correctedEmail')}
                type="email"
                autoComplete="off"
                value={email}
                onChange={setEmail}
              />
              <div>
                <Button variant="secondary" type="submit">
                  {t('clientSummary.correct')}
                </Button>
              </div>
            </form>
          </>
        )}
        {conflict !== null && <Notice>{t(`clientSummary.conflict.${conflict}`)}</Notice>}
        {failure !== null && <ErrorNotice code={failure} />}
      </div>
    </Panel>
  );
}
