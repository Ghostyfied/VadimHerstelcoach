import {
  plainNote,
  type TrainingInput,
  trainingViewSchema,
  type WorkoutForTraining,
  workoutForTrainingSchema,
} from '@herstelcoach/shared';
import { useState } from 'react';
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
import { checkLines, type DraftLine, draftLineOf, prescribedTexts } from './training-draft.ts';
import formStyles from './training-form.module.css';
import { ExerciseRow, LineEntry, NoteField, SaveFailure } from './training-form.tsx';
import styles from './training-page.module.css';
import { savedWhileRunning } from './trajectory-gate.ts';

type Line = WorkoutForTraining['workout']['blocks'][number]['lines'][number];
type Exercise = Line['exercise'];

/** The client's today screen, where the page leads back to and goes once the training is saved. */
export const todayAddress = '/';

/** The address of the file of an exercise's ready uploaded video, on the client's own route. */
function clientVideoAddress(exerciseId: string): string {
  return `/api/me/exercises/${encodeURIComponent(exerciseId)}/video-file`;
}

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
 * An answer that the values are refused offers no retry, which would send them unchanged; nor does
 * one that the client's trajectory is not running, which keeps what was filled in as well. Saved,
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
  const [setsRefused, setSetsRefused] = useState(false);
  const [notRunning, setNotRunning] = useState(false);
  // Said as soon as the note holds it: only a paste brings a character the note may not hold.
  const noteWrong = !plainNote.safeParse(note).success;

  function change(key: string, next: (line: DraftLine) => DraftLine) {
    setDraft((held) => ({ ...held, [key]: next(held[key]) }));
  }

  function save() {
    const checked = checkLines(lines, draft, language);
    if (checked.sent === null) {
      // The exercise with the wrong value is opened, so the client sees what to correct.
      setSetsRefused(true);
      setOpenLine(checked.wrongKey);
      return;
    }
    setSetsRefused(false);
    if (noteWrong) {
      return;
    }
    const body: TrainingInput = {
      requestId,
      versionNumber,
      workoutKey: workout.key,
      note: note === '' ? null : note,
      lines: checked.sent,
    };
    void submit(async () => {
      setNotRunning(false);
      const saved = await savedWhileRunning(() =>
        apiRequest(trainingViewSchema, '/me/trainings', { method: 'POST', body }),
      );
      if (!saved) {
        setNotRunning(true);
        return;
      }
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
      <div className={formStyles.end}>
        <NoteField value={note} wrong={noteWrong} onChange={setNote} />
        {setsRefused && <Notice>{t('training.checkValues')}</Notice>}
        {notRunning && <Notice>{t('training.notRunning')}</Notice>}
        <SaveFailure failure={failure} onRetry={save} />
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

/**
 * An exercise of the workout: a row with whether it has a video, its name and what it prescribes,
 * which opens to its video, its instructions and what the client fills in.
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
    <ExerciseRow
      name={line.exercise.name}
      prescription={line}
      kind={line.exercise.video === null ? 'text' : 'video'}
      expanded={expanded}
      onToggle={onToggle}
    >
      <ExerciseVideo exercise={line.exercise} />
      <Instructions text={line.exercise.instructions} />
      <LineEntry
        prescription={line}
        prescribed={prescribedTexts(line, language)}
        line={entry}
        onChange={onChange}
      />
    </ExerciseRow>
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
