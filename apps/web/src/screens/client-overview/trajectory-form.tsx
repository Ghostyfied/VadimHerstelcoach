import {
  dateSchema,
  endDateForWeeks,
  MAX_TRAJECTORY_WEEKS,
  type TrajectoryInput,
} from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../language/language-provider.tsx';
import { useChange } from '../../session/use-change.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import headingStyles from '../../ui/section-heading.module.css';
import { WholeNumberField, wholeNumberIn } from '../../ui/whole-number-field.tsx';
import { dayOf } from '../client-home/when.ts';
import styles from './trajectory-form.module.css';

/** A trajectory's first and last day, `YYYY-MM-DD`. */
export interface TrajectoryDates {
  startDate: string;
  endDate: string;
}

type Length = 'weeks' | 'endDate';

interface Wrong {
  start: boolean;
  end: boolean;
  /** Weeks that are no whole number from 1 to 104, or that end after the year 2099. */
  weeks: 'range' | 'late' | null;
}

const nothingWrong: Wrong = { start: false, end: false, weeks: null };

/** The first and the last day a trajectory may have, as the shared date schema takes them. */
const firstDay = '2000-01-01';
const lastDay = '2099-12-31';

/** `text` when it is a day the shared date schema takes, else `null`. */
function dateIn(text: string): string | null {
  return dateSchema.safeParse(text).success ? text : null;
}

/** The number of weeks `text` holds, a whole number from 1 to 104, else `null`. */
function weeksIn(text: string): number | null {
  const weeks = wholeNumberIn(text);
  return weeks !== null && weeks >= 1 && weeks <= MAX_TRAJECTORY_WEEKS ? weeks : null;
}

interface TrajectoryFormProps {
  heading: string;
  /** The dates of the trajectory to change, or `null` for a new one. */
  held: TrajectoryDates | null;
  /** Whether the start date stays as held, as a running trajectory's does. */
  startFixed: boolean;
  /** Sends what was entered, once it is right. */
  send: (input: TrajectoryInput) => Promise<void>;
  /** What follows a `conflict` or a `not_found`: the trajectories changed since they were shown. */
  stale: () => Promise<void>;
  onCancel: () => void;
}

/**
 * A trajectory's start date and its end: an end date, or a number of weeks, for which the end date
 * it gives is shown. A date outside the years 2000 to 2099, an end before the start, or weeks
 * outside 1 to 104 are marked and not sent. What was entered stays after a failed save.
 */
export function TrajectoryForm({
  heading,
  held,
  startFixed,
  send,
  stale,
  onCancel,
}: TrajectoryFormProps) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const headingId = useId();
  const [startText, setStartText] = useState(held?.startDate ?? '');
  const [length, setLength] = useState<Length>(held === null ? 'weeks' : 'endDate');
  const [endText, setEndText] = useState(held?.endDate ?? '');
  const [weeksText, setWeeksText] = useState('');
  const [wrong, setWrong] = useState<Wrong>(nothingWrong);
  const { failure, run } = useChange<'save'>(stale);

  const startDate = startFixed && held !== null ? held.startDate : dateIn(startText);
  const weeks = weeksIn(weeksText);
  const endForWeeks =
    startDate !== null && weeks !== null ? dateIn(endDateForWeeks(startDate, weeks)) : null;

  function inputOf(): TrajectoryInput | null {
    if (length === 'weeks') {
      const late = startDate !== null && weeks !== null && endForWeeks === null;
      setWrong({
        start: startDate === null,
        end: false,
        weeks: late ? 'late' : weeks === null ? 'range' : null,
      });
      return startDate !== null && weeks !== null && !late ? { startDate, weeks } : null;
    }
    const endDate = dateIn(endText);
    const endWrong = endDate === null || (startDate !== null && endDate < startDate);
    setWrong({ start: startDate === null, end: endWrong, weeks: null });
    return startDate !== null && endDate !== null && !endWrong ? { startDate, endDate } : null;
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = inputOf();
    if (input !== null) {
      void run('save', () => send(input));
    }
  }

  const anyWrong = wrong.start || wrong.end || wrong.weeks !== null;

  return (
    <form
      className={`${formStyles.form} ${formStyles.narrow}`}
      aria-labelledby={headingId}
      noValidate
      onSubmit={save}
    >
      <h3 id={headingId} className={headingStyles.heading}>
        {heading}
      </h3>
      {startFixed && held !== null ? (
        <div className={styles.field}>
          <span className={styles.label}>{t('trajectory.form.startDate')}</span>
          <span>{dayOf(held.startDate, language)}</span>
          <span className={styles.help}>{t('trajectory.form.startFixed')}</span>
        </div>
      ) : (
        <DateField
          label={t('trajectory.form.startDate')}
          value={startText}
          onChange={setStartText}
          wrong={wrong.start}
        />
      )}
      <fieldset className={formStyles.choices}>
        <legend className={`${formStyles.legend} ${styles.label}`}>
          {t('trajectory.form.length')}
        </legend>
        {(['weeks', 'endDate'] as const).map((choice) => (
          <label key={choice} className={formStyles.choice}>
            <input
              type="radio"
              name="length"
              value={choice}
              checked={length === choice}
              onChange={() => setLength(choice)}
            />
            <span>
              {t(choice === 'weeks' ? 'trajectory.form.byWeeks' : 'trajectory.form.byEndDate')}
            </span>
          </label>
        ))}
      </fieldset>
      {length === 'weeks' ? (
        <>
          <WholeNumberField
            label={t('trajectory.form.weeks')}
            unitOf={(count) => t('trajectory.form.weeksUnit', { count })}
            text={weeksText}
            onChange={setWeeksText}
            wrong={wrong.weeks !== null}
            fallback={0}
          />
          {endForWeeks !== null && (
            <p className={styles.help}>
              {t('trajectory.form.endsOn', { date: dayOf(endForWeeks, language) })}
            </p>
          )}
        </>
      ) : (
        <DateField
          label={t('trajectory.form.endDate')}
          value={endText}
          onChange={setEndText}
          wrong={wrong.end}
        />
      )}
      {wrong.start && <Notice>{t('trajectory.form.wrongStart')}</Notice>}
      {wrong.end && <Notice>{t('trajectory.form.wrongEnd')}</Notice>}
      {wrong.weeks === 'range' && (
        <Notice>{t('trajectory.form.wrongWeeks', { max: MAX_TRAJECTORY_WEEKS })}</Notice>
      )}
      {wrong.weeks === 'late' && <Notice>{t('trajectory.form.wrongWeeksEnd')}</Notice>}
      {!anyWrong && failure !== null && <ErrorNotice code={failure} />}
      <div className={formStyles.actions}>
        <Button variant="primary" type="submit">
          {t('trajectory.form.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('trajectory.form.cancel')}
        </Button>
      </div>
    </form>
  );
}

interface DateFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  wrong: boolean;
}

/** A day picked or typed, with its label above it; a refused day is marked. */
function DateField({ label, value, onChange, wrong }: DateFieldProps) {
  const id = useId();

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={wrong ? `${styles.input} ${styles.wrong}` : styles.input}
        type="date"
        min={firstDay}
        max={lastDay}
        aria-invalid={wrong || undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
