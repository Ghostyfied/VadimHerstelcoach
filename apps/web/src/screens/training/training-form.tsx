import { NOTE_MAX_LENGTH, type Pain, pains } from '@herstelcoach/shared';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiErrorCode } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { isWeighed, weightText } from '../../prescription/prescription-fields.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import {
  checkSet,
  type DraftLine,
  type DraftSet,
  fieldText,
  isLineNotDone,
  type PrescribedTexts,
  type Prescription,
  withLineNotDone,
  withSet,
} from './training-draft.ts';
import styles from './training-form.module.css';

// The parts of the form a training is filled in with, on the training screen and in the edit of a
// stored training.

/** What a line prescribes, as its row shows it: `3 × 10`, `3 × 10 @ 12,5 kg` or `3 × 30 sec`. */
export function PrescriptionText({ prescription }: { prescription: Prescription }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { measure, sets, amount, weightKg } = prescription;
  const weight = weightKg === null ? t('training.noValue') : weightText(weightKg, language);
  return <>{t(`training.prescription.${measure}`, { sets, amount, weight })}</>;
}

/**
 * An exercise of the form: a row with its name and what it prescribes, which opens to `children`.
 * `kind` marks whether the exercise has a video; a row given none shows no mark. The row's heading
 * is of `level`, the one below the headings above it.
 */
export function ExerciseRow({
  name,
  prescription,
  kind,
  level = 3,
  expanded,
  onToggle,
  children,
}: {
  name: string;
  prescription: Prescription;
  kind?: 'video' | 'text';
  level?: 2 | 3;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className={styles.row}>
      <Heading className={styles.rowHeading}>
        <button
          type="button"
          className={styles.rowButton}
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {kind !== undefined && (
            <span className={styles.kind}>
              {kind === 'text' ? (
                <svg
                  className={styles.kindIcon}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M4 6h16M4 12h16M4 18h10" />
                </svg>
              ) : (
                <svg
                  className={styles.kindIcon}
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M7 4.5v15l13-7.5z" />
                </svg>
              )}
            </span>
          )}
          <span className={styles.name}>{name}</span>{' '}
          <span className={styles.prescription}>
            <PrescriptionText prescription={prescription} />
          </span>
        </button>
      </Heading>
      {expanded && <div className={styles.rowBody}>{children}</div>}
    </div>
  );
}

/** What the client fills in for an exercise: its sets, the exercise not done, effort and pain. */
export function LineEntry({
  prescription,
  prescribed,
  line,
  onChange,
}: {
  prescription: Prescription;
  prescribed: PrescribedTexts;
  line: DraftLine;
  onChange: (next: (line: DraftLine) => DraftLine) => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      <div className={styles.sets}>
        {line.sets.map((set, index) => (
          <SetRow
            // biome-ignore lint/suspicious/noArrayIndexKey: a set is its place in the line; sets are never added, removed or moved.
            key={index}
            number={index + 1}
            set={set}
            prescription={prescription}
            prescribed={prescribed}
            onChange={(change) => onChange((held) => withSet(held, index, change))}
          />
        ))}
      </div>
      <div>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={isLineNotDone(line)}
          onClick={() => onChange(withLineNotDone)}
        >
          {t('training.lineNotDone')}
        </button>
      </div>
      <Effort
        value={line.effort}
        onChange={(effort) => onChange((held) => ({ ...held, effort }))}
      />
      <PainChoice value={line.pain} onChange={(pain) => onChange((held) => ({ ...held, pain }))} />
    </>
  );
}

/**
 * One set: its fields, filled with the prescription while the set is done and left alone, empty
 * with the prescription as a hint once it is marked not done; and "not done".
 */
function SetRow({
  number,
  set,
  prescription,
  prescribed,
  onChange,
}: {
  number: number;
  set: DraftSet;
  prescription: Prescription;
  prescribed: PrescribedTexts;
  onChange: (change: Partial<DraftSet>) => void;
}) {
  const { t } = useTranslation();
  const weighed = isWeighed(prescription.measure);
  const { amountWrong, weightWrong } = checkSet(set, prescription, prescribed);
  const amountUnit = prescription.measure === 'seconds' ? 'seconds' : 'repetitions';

  return (
    <div className={weighed ? styles.set : `${styles.set} ${styles.single}`}>
      <span className={styles.setLabel}>{t('training.set', { number })}</span>
      {weighed && (
        <Entry
          label={t('training.fields.kg', { number })}
          unit={t('training.units.kg')}
          inputMode="decimal"
          value={fieldText(set, 'weightKg', prescribed.weightKg)}
          hint={prescribed.weightKg}
          wrong={weightWrong}
          onChange={(weightKg) => onChange({ weightKg })}
        />
      )}
      <Entry
        label={t(`training.fields.${amountUnit}`, { number })}
        unit={t(`training.units.${amountUnit}`)}
        inputMode="numeric"
        value={fieldText(set, 'amount', prescribed.amount)}
        hint={prescribed.amount}
        wrong={amountWrong}
        onChange={(amount) => onChange({ amount })}
      />
      <button
        type="button"
        className={styles.toggle}
        aria-pressed={!set.done}
        aria-label={t('training.setNotDoneLabel', { number })}
        onClick={() => onChange({ done: !set.done })}
      >
        {t('training.setNotDone')}
      </button>
    </div>
  );
}

/** A field of a set with its unit beside the value, outlined in red while its value is wrong. */
function Entry({
  label,
  unit,
  inputMode,
  value,
  hint,
  wrong,
  onChange,
}: {
  label: string;
  unit: string;
  inputMode: 'numeric' | 'decimal';
  value: string;
  hint: string;
  wrong: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <span className={wrong ? `${styles.field} ${styles.wrong}` : styles.field}>
      <input
        className={styles.input}
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        aria-label={label}
        aria-invalid={wrong}
        value={value}
        placeholder={hint}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className={styles.unit} aria-hidden="true">
        {unit}
      </span>
    </span>
  );
}

/** A question answered with buttons of which at most one is pressed; pressing it again unpresses it. */
function Choices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className={styles.choices}>
      <legend className={styles.legend}>{label}</legend>
      {children}
    </fieldset>
  );
}

const efforts = Array.from({ length: 11 }, (_, effort) => effort);

/** How hard the exercise felt, 0 to 10: unset until tapped, and cleared by tapping it again. */
function Effort({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const { t } = useTranslation();
  const label = value === null ? t('training.effortNotSet') : t(`training.effortScale.${value}`);

  return (
    <Choices label={t('training.effort')}>
      <div className={styles.reading}>
        <span className={styles.value}>{value ?? t('training.noValue')}</span>
        <span className={styles.muted}>{t('training.effortReading', { label })}</span>
      </div>
      <div className={styles.scale}>
        {efforts.map((effort) => (
          <button
            key={effort}
            type="button"
            className={`${styles.choice} ${styles.step}`}
            aria-pressed={value === effort}
            onClick={() => onChange(value === effort ? null : effort)}
          >
            {effort}
          </button>
        ))}
      </div>
    </Choices>
  );
}

/** Pain compared with last time: unset until tapped, and cleared by tapping it again. */
function PainChoice({
  value,
  onChange,
}: {
  value: Pain | null;
  onChange: (value: Pain | null) => void;
}) {
  const { t } = useTranslation();
  const toneOf = (pain: Pain) =>
    pain === 'less' ? styles.less : pain === 'more' ? styles.more : '';

  return (
    <Choices label={t('training.pain')}>
      <div className={styles.pains}>
        {pains.map((pain) => (
          <button
            key={pain}
            type="button"
            className={`${styles.choice} ${toneOf(pain)}`}
            aria-pressed={value === pain}
            onClick={() => onChange(value === pain ? null : pain)}
          >
            {t(`training.pains.${pain}`)}
          </button>
        ))}
      </div>
    </Choices>
  );
}

/**
 * The one note of the training, which may stay empty. A tab, which the note may not hold, becomes a
 * space as it is typed or pasted; `wrong` says the note still holds a character it may not.
 */
export function NoteField({
  value,
  wrong,
  onChange,
}: {
  value: string;
  wrong: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const messageId = useId();

  return (
    <div className={styles.question}>
      <label htmlFor={id}>
        <span className={styles.ask}>{t('training.note')}</span>{' '}
        <span className={styles.optional}>{t('training.optional')}</span>
      </label>
      <textarea
        id={id}
        className={wrong ? `${styles.textarea} ${styles.wrong}` : styles.textarea}
        value={value}
        maxLength={NOTE_MAX_LENGTH}
        placeholder={t('training.notePlaceholder')}
        aria-invalid={wrong}
        aria-describedby={wrong ? messageId : undefined}
        onChange={(event) => onChange(event.target.value.replaceAll('\t', ' '))}
      />
      {wrong && (
        <p id={messageId} role="alert" className={styles.noteRefused}>
          {t('training.noteRefused')}
        </p>
      )}
    </div>
  );
}

/**
 * What a save that failed says: values the server refused, with no "try again", which would send
 * them unchanged; any other failure by its code, with "try again".
 */
export function SaveFailure({
  failure,
  onRetry,
}: {
  failure: ApiErrorCode | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  if (failure === null) {
    return null;
  }
  if (failure === 'invalid_input') {
    return <Notice>{t('training.notAccepted')}</Notice>;
  }
  return (
    <div className={styles.failed}>
      <ErrorNotice code={failure} />
      <div>
        <Button variant="secondary" onClick={onRetry}>
          {t('training.tryAgain')}
        </Button>
      </div>
    </div>
  );
}
