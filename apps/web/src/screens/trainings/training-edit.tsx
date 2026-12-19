import {
  type Language,
  plainNote,
  type TrainingEdit,
  type TrainingView,
  trainingViewSchema,
} from '@herstelcoach/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { useChange } from '../../session/use-change.ts';
import { Button } from '../../ui/button.tsx';
import { Notice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import {
  checkLines,
  type DraftLine,
  draftLineOfStored,
  type KeyedPrescription,
  prescribedTexts,
  prescriptionOfStored,
  type StoredLine,
} from '../training/training-draft.ts';
import formStyles from '../training/training-form.module.css';
import { ExerciseRow, LineEntry, NoteField, SaveFailure } from '../training/training-form.tsx';
import { savedWhileRunning } from '../training/trajectory-gate.ts';
import styles from './trainings.module.css';

/**
 * An edit of a stored training as the client fills it in: its lines and note, and the `editedAt` of
 * the copy it is made on, which the server checks it against.
 */
export interface EditDraft {
  basedOnEditedAt: string | null;
  lines: Record<string, DraftLine>;
  note: string;
}

/** The edit of `training` as it opens: every value as stored, made on this copy. */
export function editDraftOf(training: TrainingView, language: Language): EditDraft {
  return {
    basedOnEditedAt: training.editedAt,
    lines: Object.fromEntries(
      training.lines.map((line) => [line.lineKey, draftLineOfStored(line, language)]),
    ),
    note: training.note ?? '',
  };
}

function keyedOf(line: StoredLine): KeyedPrescription {
  return { key: line.lineKey, ...prescriptionOfStored(line) };
}

/**
 * The training form over a stored training, filled with its values, with its first exercise open.
 * "Save changes" sends the edit with the `editedAt` it was opened with. When the training was
 * changed elsewhere since, the server answers `conflict`: the training is read again, the form
 * keeps what the client filled in, and offers to save it over the newer copy, or to discard it. A
 * `conflict` while the client's trajectory is not running keeps the form as it is and says so. As
 * on the training screen, values the server refused offer no "try again"; other failures do.
 */
export function TrainingEditForm({
  training,
  draft,
  onChange,
  reload,
  onClose,
}: {
  /** The training as last read: what the form's exercises prescribe, and its newest `editedAt`. */
  training: TrainingView;
  draft: EditDraft;
  onChange: (next: (draft: EditDraft) => EditDraft) => void;
  reload: () => Promise<void>;
  /** Leaves the form, once the edit is saved or put aside. */
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { failure, run } = useChange<'save'>(reload);
  const [openLine, setOpenLine] = useState<string | null>(training.lines[0]?.lineKey ?? null);
  const [setsRefused, setSetsRefused] = useState(false);
  const [notRunning, setNotRunning] = useState(false);
  const noteWrong = !plainNote.safeParse(draft.note).success;
  // The training was read again, after a conflict, and is newer than the copy the edit was made on.
  const changedElsewhere = draft.basedOnEditedAt !== training.editedAt;

  function changeLine(key: string, next: (line: DraftLine) => DraftLine) {
    onChange((held) => ({ ...held, lines: { ...held.lines, [key]: next(held.lines[key]) } }));
  }

  /** Sends the edit as made on the copy edited at `basedOnEditedAt`: by default, its own. */
  function save(basedOnEditedAt = draft.basedOnEditedAt) {
    const checked = checkLines(training.lines.map(keyedOf), draft.lines, language);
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
    const body: TrainingEdit = {
      basedOnEditedAt,
      note: draft.note === '' ? null : draft.note,
      lines: checked.sent,
    };
    // Kept with the draft, so "try again" after "save mine over it" sends over the newer copy too.
    onChange((held) => ({ ...held, basedOnEditedAt }));
    void run('save', async () => {
      setNotRunning(false);
      const saved = await savedWhileRunning(() =>
        apiRequest(trainingViewSchema, `/me/trainings/${encodeURIComponent(training.id)}`, {
          method: 'PUT',
          body,
        }),
      );
      if (!saved) {
        setNotRunning(true);
        return;
      }
      await reload();
      onClose();
    });
  }

  return (
    <>
      <PageHeading>{training.workoutName}</PageHeading>
      <div className={styles.rows}>
        {training.lines.map((line) => {
          const prescription = prescriptionOfStored(line);
          return (
            <ExerciseRow
              key={line.lineKey}
              name={line.exerciseName}
              prescription={prescription}
              level={2}
              expanded={openLine === line.lineKey}
              onToggle={() => setOpenLine(openLine === line.lineKey ? null : line.lineKey)}
            >
              <LineEntry
                prescription={prescription}
                prescribed={prescribedTexts(prescription, language)}
                line={draft.lines[line.lineKey]}
                onChange={(next) => changeLine(line.lineKey, next)}
              />
            </ExerciseRow>
          );
        })}
      </div>
      <div className={formStyles.end}>
        <NoteField
          value={draft.note}
          wrong={noteWrong}
          onChange={(note) => onChange((held) => ({ ...held, note }))}
        />
        {setsRefused && <Notice>{t('training.checkValues')}</Notice>}
        {notRunning && <Notice>{t('training.notRunning')}</Notice>}
        <SaveFailure failure={failure} onRetry={() => save()} />
        {changedElsewhere ? (
          <>
            <Notice>{t('trainings.editConflict')}</Notice>
            <div className={styles.actions}>
              <Button variant="primary" size="large" onClick={() => save(training.editedAt)}>
                {t('trainings.saveMineOver')}
              </Button>
              <Button variant="secondary" size="large" onClick={onClose}>
                {t('trainings.discardMine')}
              </Button>
            </div>
          </>
        ) : (
          <div className={styles.actions}>
            <Button variant="primary" size="large" onClick={() => save()}>
              {t('trainings.saveChanges')}
            </Button>
            <Button variant="secondary" size="large" onClick={onClose}>
              {t('trainings.cancel')}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
