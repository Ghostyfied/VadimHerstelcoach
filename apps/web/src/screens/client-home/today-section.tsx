import {
  type ClientTrajectory,
  type TodayView,
  todayViewSchema,
  type UpdatesSeenInput,
} from '@herstelcoach/shared';
import { useCallback, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { useSubmit } from '../../session/use-submit.ts';
import { Button, LinkButton } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import listStyles from '../../ui/separated-list.module.css';
import styles from './today-section.module.css';
import { dayOf, dayWithYearOf, momentOf, timeOf } from './when.ts';

type Schema = NonNullable<TodayView['schema']>;
type Workout = Schema['workouts'][number];
type Update = TodayView['updates'][number];
type Week = Extract<ClientTrajectory, { state: 'running' }>['week'];
type NotRunning = Exclude<ClientTrajectory, { state: 'running' }>;

/** The address of the training of a workout. */
export function trainingAddress(workoutKey: string): string {
  return `/training/${encodeURIComponent(workoutKey)}`;
}

/** The address of the list of the client's trainings. */
export const trainingsAddress = '/trainings';

/**
 * The client's today, as the server answers it: what changed in the schema, with "got it"; while
 * the client's trajectory runs, today's workouts, each to start or, when logged today, to log
 * again; on a rest day the next training day; the trajectory's week; every workout to log another;
 * and the client's trainings. A client with no schema is told their team has not set it yet. While
 * the trajectory is not running nothing can be logged: one line says why, above the trainings.
 */
export function TodaySection() {
  const { t } = useTranslation();
  const { state: today, load } = useLoaded(() => apiRequest(todayViewSchema, '/me/today'));

  if (today.status === 'loading') {
    return (
      <Panel>
        <p className={styles.text}>{t('today.loading')}</p>
      </Panel>
    );
  }
  if (today.status === 'failed') {
    return (
      <Panel>
        <LoadFailed code={today.code} retryLabel={t('home.retry')} onRetry={() => void load()} />
      </Panel>
    );
  }
  const { schema, updates, nextTrainingDate, trajectory } = today.value;
  return (
    <>
      {updates.length > 0 && <Updates updates={updates} reload={load} />}
      {trajectory.state !== 'running' ? (
        <NotRunningCard trajectory={trajectory} hasTrainings={schema !== null} />
      ) : schema === null ? (
        <>
          <Panel>
            <p className={styles.text}>{t('today.noSchema')}</p>
          </Panel>
          <WeekCard week={trajectory.week} />
        </>
      ) : (
        <Workouts schema={schema} nextTrainingDate={nextTrainingDate} week={trajectory.week} />
      )}
    </>
  );
}

/** The newest of the times the list shows; the list is never empty. */
function newestOf(updates: readonly Update[]): string {
  return updates
    .map(({ savedAt }) => savedAt)
    .reduce((newest, savedAt) => (Date.parse(savedAt) > Date.parse(newest) ? savedAt : newest));
}

/**
 * The versions saved since the client last said "got it", each with who saved it and when. "Got it"
 * marks them seen up to the newest time shown, never the server's now, so a version saved after the
 * list was shown stays on it; today is then asked for again.
 */
function Updates({ updates, reload }: { updates: Update[]; reload: () => Promise<void> }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { failure, submit } = useSubmit();
  const headingId = useId();

  function markSeen() {
    const body: UpdatesSeenInput = { upTo: newestOf(updates) };
    void submit(async () => {
      await apiRequest(null, '/me/updates/seen', { method: 'POST', body });
      await reload();
    });
  }

  return (
    <Panel>
      <div className={styles.section}>
        <h2 id={headingId} className={headingStyles.heading}>
          {t('today.updates')}
        </h2>
        <ul aria-labelledby={headingId} className={listStyles.list}>
          {updates.map(({ savedAt, savedBy }) => (
            <li key={`${savedAt} ${savedBy.name}`} className={listStyles.item}>
              {t('today.updateBy', { name: savedBy.name, when: momentOf(savedAt, language) })}
            </li>
          ))}
        </ul>
        {failure !== null && <ErrorNotice code={failure} />}
        <div>
          <Button variant="secondary" onClick={markSeen}>
            {t('today.gotIt')}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/**
 * Today's workouts as cards, or the rest day's card when no workout is marked today; the
 * trajectory's week; then "log another workout", which shows every workout, and "my trainings".
 * The rest day's "log a training" opens the same list and moves to it.
 */
function Workouts({
  schema,
  nextTrainingDate,
  week,
}: {
  schema: Schema;
  nextTrainingDate: string | null;
  week: Week;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const shown = useRef<HTMLUListElement | null>(null);
  const focusOnShow = useRef(false);
  const todays = schema.workouts.filter((workout) => workout.today);

  // The list as it is shown and taken away; shown after "log a training", it takes the focus.
  const listRef = useCallback((node: HTMLUListElement | null) => {
    shown.current = node;
    if (node !== null && focusOnShow.current) {
      focusOnShow.current = false;
      node.focus();
    }
  }, []);

  function openList() {
    if (shown.current !== null) {
      shown.current.focus();
      return;
    }
    focusOnShow.current = true;
    setOpen(true);
  }

  return (
    <>
      {todays.length > 0 ? (
        todays.map((workout) => <WorkoutCard key={workout.key} workout={workout} />)
      ) : (
        <RestDayCard
          nextTrainingDate={nextTrainingDate}
          onLog={schema.workouts.length > 0 ? openList : null}
        />
      )}
      <WeekCard week={week} />
      <div className={styles.more}>
        {schema.workouts.length > 0 && (
          <Button variant="secondary" expanded={open} onClick={() => setOpen(!open)}>
            {t('today.logAnother')}
          </Button>
        )}
        <LinkButton variant="secondary" to={trainingsAddress}>
          {t('today.myTrainings')}
        </LinkButton>
      </div>
      {open && (
        <Panel>
          <ul
            ref={listRef}
            tabIndex={-1}
            aria-label={t('today.logAnother')}
            className={listStyles.list}
          >
            {schema.workouts.map((workout) => (
              <li key={workout.key} className={listStyles.item}>
                <Link className={styles.workout} to={trainingAddress(workout.key)}>
                  <span className={styles.name}>{workout.name}</span>
                  <span className={styles.count}>
                    {t('today.exercises', { count: workout.exerciseCount })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

/**
 * A workout of today: its name and number of exercises, and "start training" — or, logged today,
 * a check beside its name, when, and "log again".
 */
function WorkoutCard({ workout }: { workout: Workout }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className={styles.hero}>
      <span className={styles.eyebrow}>{t('today.todaysWorkout')}</span>
      <h2 id={headingId} className={styles.title}>
        {workout.name}
        {workout.loggedTodayAt !== null && (
          <svg
            className={styles.icon}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </h2>
      <span className={styles.sub}>{t('today.exercises', { count: workout.exerciseCount })}</span>
      {workout.loggedTodayAt !== null && (
        <span className={styles.sub}>
          {t('today.doneAt', { time: timeOf(workout.loggedTodayAt, language) })}
        </span>
      )}
      <div className={styles.action}>
        {workout.loggedTodayAt === null ? (
          <LinkButton variant="primary" size="large" to={trainingAddress(workout.key)}>
            <svg className={styles.icon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
            {t('today.start')}
          </LinkButton>
        ) : (
          <LinkButton variant="secondary" size="large" to={trainingAddress(workout.key)}>
            {t('today.logAgain')}
          </LinkButton>
        )}
      </div>
    </section>
  );
}

/**
 * A day with no workout of its own: the next training day, or that the schema sets none; and, when
 * the schema has a workout, that one can be logged anyway, with `onLog` behind "log a training".
 */
function RestDayCard({
  nextTrainingDate,
  onLog,
}: {
  nextTrainingDate: string | null;
  onLog: (() => void) | null;
}) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className={styles.hero}>
      <span className={styles.eyebrow}>{t('today.restDay')}</span>
      <h2 id={headingId} className={styles.title}>
        {nextTrainingDate === null
          ? t('today.noTrainingDays')
          : t('today.nextTraining', { day: dayOf(nextTrainingDate, language) })}
      </h2>
      {onLog !== null && (
        <>
          <span className={styles.sub}>{t('today.restDayHint')}</span>
          <div className={styles.action}>
            <Button variant="secondary" size="large" onClick={onLog}>
              {t('today.logTraining')}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

/** The running trajectory's week, of its number of weeks, with a bar of how far it has come. */
function WeekCard({ week }: { week: Week }) {
  const { t } = useTranslation();
  const labelId = useId();

  return (
    <Panel>
      <div className={styles.trajectory}>
        <progress
          className={styles.bar}
          max={week.of}
          value={week.number}
          aria-labelledby={labelId}
        />
        <span id={labelId} className={styles.sub}>
          {t('today.week', { number: week.number, of: week.of })}
        </span>
      </div>
    </Panel>
  );
}

/**
 * Today while the client's trajectory is not running: the day it starts, the day it was ended, or
 * that the team has not started one; and, once the client has a schema, "my trainings".
 */
function NotRunningCard({
  trajectory,
  hasTrainings,
}: {
  trajectory: NotRunning;
  hasTrainings: boolean;
}) {
  const { t } = useTranslation();
  const { language } = useLanguage();

  return (
    <>
      <Panel>
        <p className={styles.text}>
          {trajectory.state === 'planned'
            ? t('today.trajectoryStarts', { date: dayWithYearOf(trajectory.startDate, language) })
            : trajectory.state === 'ended'
              ? t('today.trajectoryEnded', { date: dayWithYearOf(trajectory.endedOn, language) })
              : t('today.noTrajectory')}
        </p>
      </Panel>
      {hasTrainings && (
        <div className={styles.more}>
          <LinkButton variant="secondary" to={trainingsAddress}>
            {t('today.myTrainings')}
          </LinkButton>
        </div>
      )}
    </>
  );
}
