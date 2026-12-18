import {
  type ClientOverview,
  endDateForWeeks,
  type Language,
  type TrajectoryChange,
  type TrajectoryEnd,
  type TrajectoryInput,
  type TrajectoryView,
  trajectoryStartResponseSchema,
} from '@herstelcoach/shared';
import { type ReactNode, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { useChange } from '../../session/use-change.ts';
import { AskFirst } from '../../ui/ask-first.tsx';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { dayWithYearOf, momentOf } from '../client-home/when.ts';
import { TrajectoryForm } from './trajectory-form.tsx';
import styles from './trajectory-panel.module.css';

type Translate = ReturnType<typeof useTranslation>['t'];

/**
 * What is open in the panel: the form for a new trajectory, the form for new dates of one shown,
 * or the question before ending the current one or removing the next.
 */
type Mode = { kind: 'start' } | { kind: 'change' | 'end' | 'remove'; shown: TrajectoryView };

type Action = Mode['kind'];

/** The question asked before an end is sent. */
interface Asking {
  kind: 'end' | 'remove';
  shown: TrajectoryView;
}

interface TrajectoryPanelProps {
  clientId: string;
  trajectory: ClientOverview['trajectory'];
  next: ClientOverview['next'];
  /** Loads the overview again, with everything else on the page that a change shows in. */
  reload: () => Promise<void>;
}

function trajectoriesPath(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}/trajectories`;
}

/** The end date `input` names, or the one its weeks give. */
function endDateOf(input: TrajectoryInput): string {
  return 'endDate' in input ? input.endDate : endDateForWeeks(input.startDate, input.weeks);
}

/**
 * A client's trajectory on their page, for their team: the current one's dates and state, a waiting
 * next one's, and the actions each allows — starting one, setting up the next while a current one
 * is open, changing dates, and ending the current or removing the next, both asked about first. A
 * change or an end names the slot the panel showed, so a `conflict` means the trajectories changed
 * since they were loaded: it is said, and the page is loaded again.
 */
export function TrajectoryPanel({ clientId, trajectory, next, reload }: TrajectoryPanelProps) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const heading = useId();
  const [mode, setMode] = useState<Mode | null>(null);
  const [conflict, setConflict] = useState<Action | null>(null);
  const open = trajectory !== null && trajectory.ended === null;
  const path = trajectoriesPath(clientId);

  /** What follows a `conflict` or a `not_found` on `action`: it is said, and the page reloaded. */
  function changedSince(action: Action) {
    return async () => {
      setConflict(action);
      setMode(null);
      await reload();
    };
  }

  // The end or the removal last sent, which a refusal of it names.
  const lastEnd = useRef<Asking['kind']>('end');
  const ending = useChange<Asking['kind']>(() => changedSince(lastEnd.current)());

  function show(chosen: Mode | null) {
    setConflict(null);
    setMode(chosen);
  }

  async function saved() {
    setMode(null);
    await reload();
  }

  async function sendStart(input: TrajectoryInput) {
    await apiRequest(trajectoryStartResponseSchema, path, { method: 'POST', body: input });
    await saved();
  }

  async function sendChange(shown: TrajectoryView, input: TrajectoryInput) {
    const body: TrajectoryChange = {
      expectedSlot: shown.slot,
      startDate: input.startDate,
      endDate: endDateOf(input),
    };
    await apiRequest(null, `${path}/${encodeURIComponent(shown.id)}`, { method: 'PUT', body });
    await saved();
  }

  function end({ kind, shown }: Asking) {
    setMode(null);
    lastEnd.current = kind;
    const body: TrajectoryEnd = { expectedSlot: shown.slot };
    void ending.run(kind, async () => {
      await apiRequest(null, `${path}/${encodeURIComponent(shown.id)}/end`, {
        method: 'POST',
        body,
      });
      await reload();
    });
  }

  /** The actions for `shown`: its form or its question when open, else their buttons. */
  function actionsOf(shown: TrajectoryView, kind: Asking['kind']) {
    if (mode !== null && mode.kind !== 'start' && mode.shown.id === shown.id) {
      if (mode.kind === 'change') {
        return (
          <TrajectoryForm
            heading={t('trajectory.change')}
            held={shown}
            startFixed={shown.state === 'running'}
            send={(input) => sendChange(shown, input)}
            stale={changedSince('change')}
            onCancel={() => show(null)}
          />
        );
      }
      const asking: Asking = { kind: mode.kind, shown: mode.shown };
      return (
        <AskFirst
          question={questionOf(asking, next, t, language)}
          confirmLabel={t(kind === 'end' ? 'trajectory.endConfirm' : 'trajectory.removeConfirm')}
          cancelLabel={t(kind === 'end' ? 'trajectory.endCancel' : 'trajectory.removeCancel')}
          onConfirm={() => end(asking)}
          onCancel={() => show(null)}
        />
      );
    }
    return (
      <div className={formStyles.actions}>
        <Button variant="secondary" onClick={() => show({ kind: 'change', shown })}>
          {t('trajectory.change')}
        </Button>
        <Button variant="secondary" onClick={() => show({ kind, shown })}>
          {t(kind === 'end' ? 'trajectory.end' : 'trajectory.remove')}
        </Button>
      </div>
    );
  }

  return (
    <Panel>
      <section aria-labelledby={heading} className={styles.panel}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('trajectory.heading')}
        </h2>
        {trajectory === null ? (
          <p className={styles.text}>{t('trajectory.none')}</p>
        ) : (
          <div className={styles.block}>
            <Dates shown={trajectory} />
            <p className={styles.state}>{stateOf(trajectory, t, language)}</p>
            {open && actionsOf(trajectory, 'end')}
          </div>
        )}
        {next !== null && <NextTrajectory shown={next}>{actionsOf(next, 'remove')}</NextTrajectory>}
        {conflict !== null && <Notice>{t(`trajectory.conflict.${conflict}`)}</Notice>}
        {ending.failure !== null && <ErrorNotice code={ending.failure} />}
        {next === null &&
          (mode?.kind === 'start' ? (
            <TrajectoryForm
              heading={t(open ? 'trajectory.startNext' : 'trajectory.start')}
              held={null}
              startFixed={false}
              send={sendStart}
              stale={changedSince('start')}
              onCancel={() => show(null)}
            />
          ) : (
            <div>
              <Button variant="secondary" onClick={() => show({ kind: 'start' })}>
                {t(open ? 'trajectory.startNext' : 'trajectory.start')}
              </Button>
            </div>
          ))}
      </section>
    </Panel>
  );
}

function questionOf(
  { kind }: Asking,
  next: TrajectoryView | null,
  t: Translate,
  language: Language,
): string {
  if (kind === 'remove') {
    return t('trajectory.removeQuestion');
  }
  return next === null
    ? t('trajectory.endQuestion')
    : t('trajectory.endQuestionNext', { date: dayWithYearOf(next.startDate, language) });
}

/** The current trajectory's state: planned with its first day, its week, or who ended it when. */
function stateOf(shown: TrajectoryView, t: Translate, language: Language): string {
  if (shown.ended !== null) {
    return t('trajectory.ended', {
      name: shown.ended.by.name,
      when: momentOf(shown.ended.at, language),
    });
  }
  if (shown.week !== null) {
    return t('trajectory.running', { number: shown.week.number, of: shown.week.of });
  }
  return t('trajectory.planned', { date: dayWithYearOf(shown.startDate, language) });
}

function Dates({ shown }: { shown: TrajectoryView }) {
  const { t } = useTranslation();
  const { language } = useLanguage();

  return (
    <p className={styles.text}>
      {t('trajectory.dates', {
        start: dayWithYearOf(shown.startDate, language),
        end: dayWithYearOf(shown.endDate, language),
      })}
    </p>
  );
}

/** The next trajectory, which waits for the current one to be ended, with its actions. */
function NextTrajectory({ shown, children }: { shown: TrajectoryView; children: ReactNode }) {
  const { t } = useTranslation();
  const heading = useId();

  return (
    <section aria-labelledby={heading} className={`${styles.block} ${styles.next}`}>
      <h3 id={heading} className={headingStyles.heading}>
        {t('trajectory.next')}
      </h3>
      <Dates shown={shown} />
      <p className={styles.note}>{t('trajectory.nextWaits')}</p>
      {children}
    </section>
  );
}
