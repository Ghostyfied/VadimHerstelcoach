import {
  type InvitationResendRequest,
  type PractitionerListResponse,
  practitionerInvitationResendResponseSchema,
  practitionerListResponseSchema,
} from '@herstelcoach/shared';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useOwnerChange } from '../../owner/use-owner-change.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { EmailNotSent } from '../../ui/email-not-sent.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import listStyles from '../../ui/separated-list.module.css';
import { TextField } from '../../ui/text-field.tsx';
import { InvitePractitionerForm } from './invite-practitioner-form.tsx';
import styles from './practitioners-page.module.css';

type Practitioner = PractitionerListResponse['practitioners'][number];

/** What the owner can do to a practitioner, each only from the state it starts from. */
type Action = 'resend' | 'correct' | 'withdraw' | 'deactivate' | 'reactivate' | 'resetSecondStep';

/** The actions a practitioner cannot undo themself, nor the owner with the same press: asked first. */
type Asked = 'withdraw' | 'deactivate' | 'resetSecondStep';

/** Who an action was last sent for, to say its outcome or its conflict by their name. */
interface Target {
  id: string;
  name: string;
}

/** The action last sent, and for whom. */
type Sent = Target & { action: Action };

/** What the last action said: done, or done with an invitation whose email was not sent. */
type Outcome = { action: Action | 'invite'; target: Target; emailSent: boolean };

const offered: Readonly<Record<Practitioner['state'], readonly Action[]>> = {
  invited: ['resend', 'correct', 'withdraw'],
  active: ['deactivate', 'resetSecondStep'],
  deactivated: ['reactivate'],
  withdrawn: [],
};

const paths: Readonly<Record<Exclude<Action, 'resend' | 'correct'>, string>> = {
  withdraw: 'withdraw',
  deactivate: 'deactivate',
  reactivate: 'reactivate',
  resetSecondStep: 'second-step/reset',
};

function isAsked(action: Action): action is Asked {
  return action === 'withdraw' || action === 'deactivate' || action === 'resetSecondStep';
}

function practitionerPath(id: string): string {
  return `/practitioners/${encodeURIComponent(id)}`;
}

/**
 * The owner's page about the organisation's practitioners: each one's name, role label, email
 * address and state, the owner marked, and what the owner can do to each in the state shown —
 * none to their own account. Inviting a practitioner opens a form on the page. Every change asks
 * for a fresh code first when the server wants one. What the last change did stands at the top of
 * the list; a change refused because the state changed meanwhile says so, and the list is loaded
 * again.
 */
export function PractitionersPage() {
  const { t } = useTranslation();
  const { state: list, load } = useLoaded(() =>
    apiRequest(practitionerListResponseSchema, '/practitioners'),
  );
  const { failure, conflict, run, dialog } = useOwnerChange<Action>(load);
  const [inviting, setInviting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [asking, setAsking] = useState<{ id: string; action: Asked } | null>(null);
  const [correcting, setCorrecting] = useState<string | null>(null);

  function act(action: Action, practitioner: Target, body?: InvitationResendRequest) {
    const { id, name } = practitioner;
    void run(action, async () => {
      setSent({ id, name, action });
      setOutcome(null);
      let emailSent = true;
      if (action === 'resend' || action === 'correct') {
        ({ emailSent } = await apiRequest(
          practitionerInvitationResendResponseSchema,
          `${practitionerPath(id)}/invitation`,
          { method: 'POST', body: body ?? {} },
        ));
      } else {
        await apiRequest(null, `${practitionerPath(id)}/${paths[action]}`, { method: 'POST' });
      }
      setAsking(null);
      if (action === 'correct') {
        setCorrecting(null);
      }
      setOutcome({ action, target: { id, name }, emailSent });
      await load();
    });
  }

  function press(action: Action, practitioner: Practitioner) {
    if (isAsked(action)) {
      setAsking({ id: practitioner.id, action });
    } else if (action === 'correct') {
      setCorrecting(practitioner.id);
    } else {
      act(action, practitioner);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <PageHeading>{t('practitioners.heading')}</PageHeading>
        {!inviting && (
          <Button variant="primary" onClick={() => setInviting(true)}>
            {t('practitioners.invite')}
          </Button>
        )}
      </div>
      {inviting && (
        <InvitePractitionerForm
          reload={load}
          onCancel={() => setInviting(false)}
          onInvited={(invited, emailSent) => {
            setInviting(false);
            setOutcome({ action: 'invite', target: invited, emailSent });
          }}
        />
      )}
      <Panel>
        <div className={styles.panel}>
          {outcome !== null && !outcome.emailSent && (
            <EmailNotSent onResend={() => act('resend', outcome.target)} />
          )}
          {outcome?.emailSent && (
            <p className={styles.text} role="status">
              {t(`practitioners.done.${outcome.action}`, { name: outcome.target.name })}
            </p>
          )}
          {conflict !== null && sent !== null && (
            <Notice>{t(`practitioners.conflict.${conflict}`, { name: sent.name })}</Notice>
          )}
          {failure !== null && !(sent?.action === 'correct' && correcting === sent.id) && (
            <ErrorNotice code={failure} />
          )}
          {list.status === 'loading' && <p className={styles.text}>{t('practitioners.loading')}</p>}
          {list.status === 'failed' && (
            <LoadFailed
              code={list.code}
              retryLabel={t('practitioners.retry')}
              onRetry={() => void load()}
            />
          )}
          {list.status === 'loaded' && (
            <ul className={listStyles.list}>
              {list.value.practitioners.map((practitioner) => {
                const actions = practitioner.isOwner ? [] : offered[practitioner.state];
                // A question stays after a code was not given, until the state shown no longer allows it.
                const asked =
                  asking?.id === practitioner.id && actions.includes(asking.action)
                    ? asking.action
                    : null;
                return (
                  <li key={practitioner.id} className={`${listStyles.item} ${styles.row}`}>
                    <div className={styles.who}>
                      <span className={styles.name}>
                        <strong>{practitioner.name}</strong>
                        {practitioner.isOwner && <span>{t('practitioners.owner')}</span>}
                      </span>
                      <span>{t(`roleLabels.${practitioner.roleLabel}`)}</span>
                      <span className={styles.email}>{practitioner.email}</span>
                      <span>{t(`accountStates.${practitioner.state}`)}</span>
                    </div>
                    {actions.length > 0 && asked === null && (
                      <div className={formStyles.actions}>
                        {actions.map((action) => (
                          <Button
                            key={action}
                            variant="secondary"
                            onClick={() => press(action, practitioner)}
                          >
                            {t(`practitioners.${action}`)}
                          </Button>
                        ))}
                      </div>
                    )}
                    {asked !== null && (
                      <div className={styles.below}>
                        <p className={styles.text}>
                          {t(`practitioners.question.${asked}`, { name: practitioner.name })}
                        </p>
                        <div className={formStyles.actions}>
                          <Button variant="secondary" onClick={() => act(asked, practitioner)}>
                            {t(`practitioners.confirm.${asked}`)}
                          </Button>
                          <Button variant="secondary" onClick={() => setAsking(null)}>
                            {t('practitioners.cancel')}
                          </Button>
                        </div>
                      </div>
                    )}
                    {correcting === practitioner.id && practitioner.state === 'invited' && (
                      <CorrectAddress
                        failure={
                          sent?.action === 'correct' && sent.id === practitioner.id ? failure : null
                        }
                        onCorrect={(correctedEmail) =>
                          act('correct', practitioner, { correctedEmail })
                        }
                        onCancel={() => setCorrecting(null)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Panel>
      {dialog}
    </div>
  );
}

/**
 * The address of an open invitation, corrected: the invitation is then sent to it. What was typed
 * stays when the address cannot be used.
 */
function CorrectAddress({
  failure,
  onCorrect,
  onCancel,
}: {
  failure: ReturnType<typeof useOwnerChange>['failure'];
  onCorrect: (correctedEmail: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');

  function correct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onCorrect(email);
  }

  return (
    <form
      className={`${formStyles.form} ${styles.below}`}
      aria-label={t('practitioners.correct')}
      noValidate
      onSubmit={correct}
    >
      <TextField
        label={t('practitioners.correctedEmail')}
        type="email"
        autoComplete="off"
        value={email}
        onChange={setEmail}
      />
      {failure !== null && <ErrorNotice code={failure} />}
      <div className={formStyles.actions}>
        <Button variant="secondary" type="submit">
          {t('practitioners.correctSubmit')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('practitioners.cancel')}
        </Button>
      </div>
    </form>
  );
}
