import {
  NOTE_MAX_LENGTH,
  type Pain,
  pains,
  plainNote,
  type TrainingInput,
  trainingViewSchema,
  type WorkoutForTraining,
  workoutForTrainingSchema,
} from '@herstelcoach/shared';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { useLoaded } from '../../session/use-loaded.ts';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { LinkedVideoPlayer } from '../../ui/linked-video-player.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { UploadedVideoPlayer } from '../../ui/uploaded-video-player.tsx';
import {
  checkSet,
  type DraftLine,
  type DraftSet,
  draftLineOf,
  fieldText,
  isLineNotDone,
  isWeighed,
  type PrescribedTexts,
  type Prescription,
  performedLine,
  prescribedTexts,
  weightText,
  withLineNotDone,
  withSet,
} from './training-draft.ts';
import styles from './training-page.module.css';

type Line = WorkoutForTraining['workout']['blocks'][number]['lines'][number];
type Exercise = Line['exercise'];

/** The client's today screen, where the page leads back to and goes once the training is saved. */
const todayAddress = '/';

/** The address of the file of an exercise's ready uploaded video, on the client's own route. */
function clientVideoAddress(exerciseId: string): string {
  return `/api/me/exercises/${encodeURIComponent(exerciseId)}/video-file`;
}

/** Why a save was not sent: a set holds a wrong value, or the note a character it may not hold. */
type Refusal = 'sets' | 'note';

/**
 * A workout of the client's newest schema, to train and log: its blocks as headings, each exercise a
 * row that opens to its video, its instructions and a row per set filled with the prescription;
 * effort and pain per exercise, unset until the client sets them; one note; and "save". A workout
 * the client does not have is shown as the not-found text.
 */
export function TrainingPage() {
  const { workoutKey = '' } = useParams();
  // Another workout is another page, with nothing held from this one.
  return <Opened key={workoutKey} workoutKey={workoutKey} />;
}

function Opened({ workoutKey }: { workoutKey: string }) {
  const { t } = useTranslation();
  const { state: opened, load } = useLoaded(() =>
    apiRequest(workoutForTrainingSchema, `/me/workouts/${encodeURIComponent(workoutKey)}`),
  );

  return (
    <div className={styles.page}>
      <p className={styles.text}>
        <Link to={todayAddress}>{t('training.toToday')}</Link>
      </p>
      {opened.status !== 'loaded' && <PageHeading>{t('training.heading')}</PageHeading>}
      {opened.status === 'loading' && <p className={styles.text}>{t('training.loading')}</p>}
      {opened.status === 'failed' && opened.code === 'not_found' && (
        <ErrorNotice code="not_found" />
      )}
      {opened.status === 'failed' && opened.code !== 'not_found' && (
        <LoadFailed
          code={opened.code}
          retryLabel={t('training.retry')}
          onRetry={() => void load()}
        />
      )}
      {opened.status === 'loaded' && <Training opened={opened.value} />}
    </div>
  );
}

/**
 * The training's form, with its first exercise open. The request id is made once, as the page opens,
 * and kept only in the page's memory with what the client fills in: a failed save keeps both, and
 * trying again sends the same id, so the server stores the training once however often it is sent.
 * An answer that the values are refused offers no retry, which would send them unchanged. Saved,
 * the page goes back to today, and the next training opened makes an id of its own.
 */
function Training({ opened }: { opened: WorkoutForTraining }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const { failure, submit } = useSubmit();
  const { workout, versionNumber } = opened;
  const lines = workout.blocks.flatMap((block) => block.lines);
  const [requestId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState<Record<string, DraftLine>>(() =>
    Object.fromEntries(lines.map((line) => [line.key, draftLineOf(line)])),
  );
  const [note, setNote] = useState('');
  const [openLine, setOpenLine] = useState<string | null>(lines[0]?.key ?? null);
  const [refused, setRefused] = useState<Refusal | null>(null);

  function change(key: string, next: (line: DraftLine) => DraftLine) {
    setDraft((held) => ({ ...held, [key]: next(held[key]) }));
  }

  function save() {
    const performed = lines.map((line) => ({
      key: line.key,
      sent: performedLine(line.key, draft[line.key], line, prescribedTexts(line, language)),
    }));
    const wrong = performed.find(({ sent }) => sent === null);
    if (wrong !== undefined) {
      // The exercise with the wrong value is opened, so the client sees what to correct.
      setRefused('sets');
      setOpenLine(wrong.key);
      return;
    }
    if (!plainNote.safeParse(note).success) {
      setRefused('note');
      return;
    }
    setRefused(null);
    const body: TrainingInput = {
      requestId,
      versionNumber,
      workoutKey: workout.key,
      note: note === '' ? null : note,
      lines: performed.flatMap(({ sent }) => (sent === null ? [] : [sent])),
    };
    void submit(async () => {
      await apiRequest(trainingViewSchema, '/me/trainings', { method: 'POST', body });
      await navigate(todayAddress, { replace: true });
    });
  }

  return (
    <>
      <PageHeading>{workout.name}</PageHeading>
      {workout.blocks.map((block) => (
        <div key={block.key} className={styles.block}>
          <h2 className={styles.blockHeading}>{block.name}</h2>
          <div>
            {block.lines.map((line) => (
              <LineRow
                key={line.key}
                line={line}
                entry={draft[line.key]}
                expanded={openLine === line.key}
                onToggle={() => setOpenLine(openLine === line.key ? null : line.key)}
                onChange={(next) => change(line.key, next)}
              />
            ))}
          </div>
        </div>
      ))}
      <div className={styles.card}>
        <NoteField value={note} refused={refused === 'note'} onChange={setNote} />
        {refused === 'sets' && <Notice>{t('training.checkValues')}</Notice>}
        {failure === 'invalid_input' && <Notice>{t('training.notAccepted')}</Notice>}
        {failure !== null && failure !== 'invalid_input' && (
          <div className={styles.failed}>
            <ErrorNotice code={failure} />
            <div>
              <Button variant="secondary" onClick={save}>
                {t('training.tryAgain')}
              </Button>
            </div>
          </div>
        )}
        <div className={styles.save}>
          <Button variant="primary" size="large" onClick={save}>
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
            {t('training.save')}
          </Button>
        </div>
      </div>
    </>
  );
}

/** What a line prescribes, as its row shows it: `3 × 10`, `3 × 10 @ 12,5 kg` or `3 × 30 sec`. */
function PrescriptionText({ prescription }: { prescription: Prescription }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { measure, sets, amount, weightKg } = prescription;
  const weight = weightKg === null ? t('training.noValue') : weightText(weightKg, language);
  return <>{t(`training.prescription.${measure}`, { sets, amount, weight })}</>;
}

/**
 * An exercise of the workout: a row with its name and what it prescribes, which opens to its video,
 * its instructions and what the client fills in.
 */
function LineRow({
  line,
  entry,
  expanded,
  onToggle,
  onChange,
}: {
  line: Line;
  entry: DraftLine;
  expanded: boolean;
  onToggle: () => void;
  onChange: (next: (line: DraftLine) => DraftLine) => void;
}) {
  const { language } = useLanguage();

  return (
    <div className={styles.row}>
      <h3 className={styles.rowHeading}>
        <button
          type="button"
          className={styles.rowButton}
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <span className={styles.kind}>
            {line.exercise.video === null ? (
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
          <span className={styles.name}>{line.exercise.name}</span>{' '}
          <span className={styles.prescription}>
            <PrescriptionText prescription={line} />
          </span>
        </button>
      </h3>
      {expanded && (
        <div className={styles.rowBody}>
          <ExerciseVideo exercise={line.exercise} />
          <Instructions text={line.exercise.instructions} />
          <LineEntry
            prescription={line}
            prescribed={prescribedTexts(line, language)}
            line={entry}
            onChange={onChange}
          />
        </div>
      )}
    </div>
  );
}

/**
 * An exercise's video: a link in its site's player, placed only once the client taps it; a ready
 * upload in the app's own player, from the client's file route; nothing for an exercise without one.
 */
function ExerciseVideo({ exercise }: { exercise: Exercise }) {
  const { video } = exercise;
  if (video === null) {
    return null;
  }
  if (video.kind === 'upload') {
    return (
      <div className={styles.media}>
        <UploadedVideoPlayer src={clientVideoAddress(exercise.id)} />
      </div>
    );
  }
  const { kind: _kind, ...link } = video;
  // Held in a block of its own, so the play control keeps its size until the player takes the width.
  return (
    <div>
      <LinkedVideoPlayer link={link} load="tap" />
    </div>
  );
}

/** An exercise's instructions as text, one tip per line as they were written. */
function Instructions({ text }: { text: string | null }) {
  const tips = (text ?? '')
    .split(/\r?\n/)
    .map((tip) => tip.trim())
    .filter((tip) => tip !== '');
  if (tips.length === 0) {
    return null;
  }
  return (
    <ul className={styles.instructions}>
      {tips.map((tip, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the tips are fixed text in a fixed order, and two may read alike.
        <li key={index}>{tip}</li>
      ))}
    </ul>
  );
}

/** What the client fills in for an exercise: its sets, the exercise not done, effort and pain. */
function LineEntry({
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
 * space as it is typed or pasted; `refused` says the note still holds a character it may not.
 */
function NoteField({
  value,
  refused,
  onChange,
}: {
  value: string;
  refused: boolean;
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
        className={refused ? `${styles.textarea} ${styles.wrong}` : styles.textarea}
        value={value}
        maxLength={NOTE_MAX_LENGTH}
        placeholder={t('training.notePlaceholder')}
        aria-invalid={refused}
        aria-describedby={refused ? messageId : undefined}
        onChange={(event) => onChange(event.target.value.replaceAll('\t', ' '))}
      />
      {refused && (
        <p id={messageId} role="alert" className={styles.noteRefused}>
          {t('training.noteRefused')}
        </p>
      )}
    </div>
  );
}
