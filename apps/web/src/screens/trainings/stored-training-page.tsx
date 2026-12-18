import { type TrainingView, trainingViewSchema } from '@herstelcoach/shared';
import { useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { isWeighed, weightText } from '../../prescription/prescription-fields.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { trainingsAddress } from '../client-home/today-section.tsx';
import { dayOf, momentOf, timeOf } from '../client-home/when.ts';
import { prescriptionOfStored, type StoredLine } from '../training/training-draft.ts';
import formStyles from '../training/training-form.module.css';
import { PrescriptionText } from '../training/training-form.tsx';
import { type EditDraft, editDraftOf, TrainingEditForm } from './training-edit.tsx';
import styles from './trainings.module.css';

/**
 * A training of the client as stored: each exercise with what was prescribed beside what was done
 * in each set, effort and pain, the note, when it was logged and when it was last edited; and
 * "change", which opens the training form over it. A training the client does not have is shown as
 * the not-found text.
 */
export function StoredTrainingPage() {
  const { id = '' } = useParams();
  // Another training is another page, with nothing held from this one.
  return <Opened key={id} id={id} />;
}

/**
 * The page of one training. An edit the client is making is held here, above what the page shows,
 * so it outlives a reading of the training that fails, and is there again once one succeeds.
 */
function Opened({ id }: { id: string }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { state: training, load } = useLoaded(() =>
    apiRequest(trainingViewSchema, `/me/trainings/${encodeURIComponent(id)}`),
  );
  const [edit, setEdit] = useState<EditDraft | null>(null);
  const changeEdit = useCallback(
    (next: (draft: EditDraft) => EditDraft) =>
      setEdit((held) => (held === null ? held : next(held))),
    [],
  );

  return (
    <div className={styles.page}>
      <p className={styles.text}>
        <Link to={trainingsAddress}>{t('trainings.toList')}</Link>
      </p>
      {training.status !== 'loaded' && <PageHeading>{t('trainings.trainingHeading')}</PageHeading>}
      {training.status === 'loading' && (
        <p className={styles.text}>{t('trainings.trainingLoading')}</p>
      )}
      {training.status === 'failed' && training.code === 'not_found' && (
        <ErrorNotice code="not_found" />
      )}
      {training.status === 'failed' && training.code !== 'not_found' && (
        <LoadFailed
          code={training.code}
          retryLabel={t('trainings.retry')}
          onRetry={() => void load()}
        />
      )}
      {training.status === 'loaded' &&
        (edit === null ? (
          <Stored
            training={training.value}
            onEdit={() => setEdit(editDraftOf(training.value, language))}
          />
        ) : (
          <TrainingEditForm
            training={training.value}
            draft={edit}
            onChange={changeEdit}
            reload={load}
            onClose={() => setEdit(null)}
          />
        ))}
    </div>
  );
}

/**
 * A stored training, read-only: its workout, when it was logged and last edited, each exercise
 * with its sets, effort and pain, and the note; with "change" only when `onEdit` is given.
 */
export function Stored({ training, onEdit }: { training: TrainingView; onEdit?: () => void }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const noteId = useId();

  return (
    <>
      <PageHeading>{training.workoutName}</PageHeading>
      <div className={styles.when}>
        <p className={`${styles.text} ${styles.sub}`}>
          {t('trainings.loggedAt', {
            day: dayOf(training.loggedOn, language),
            time: timeOf(training.loggedAt, language),
          })}
        </p>
        {training.editedAt !== null && (
          <p className={`${styles.text} ${styles.sub}`}>
            {t('trainings.editedAt', { when: momentOf(training.editedAt, language) })}
          </p>
        )}
      </div>
      <div className={styles.card}>
        {training.lines.map((line) => (
          <StoredExercise key={line.lineKey} line={line} />
        ))}
        {training.note !== null && (
          <section aria-labelledby={noteId} className={styles.part}>
            <h2 id={noteId} className={styles.noteHeading}>
              {t('training.note')}
            </h2>
            <p className={styles.note}>{training.note}</p>
          </section>
        )}
      </div>
      {onEdit !== undefined && (
        <div className={styles.actions}>
          <Button variant="primary" size="large" onClick={onEdit}>
            {t('trainings.change')}
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * An exercise of a stored training: its name and what was prescribed; then each set as it was done,
 * or marked not done with what the client typed for it; then effort and pain, or that they were
 * left empty.
 */
function StoredExercise({ line }: { line: StoredLine }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const headingId = useId();
  const weighed = isWeighed(line.measure);
  const amountUnit = line.measure === 'seconds' ? 'seconds' : 'repetitions';
  const noValue = t('training.noValue');

  return (
    <section aria-labelledby={headingId} className={styles.part}>
      <h2 id={headingId} className={styles.heading}>
        <span className={formStyles.name}>{line.exerciseName}</span>{' '}
        <span className={formStyles.prescription}>
          <PrescriptionText prescription={prescriptionOfStored(line)} />
        </span>
      </h2>
      <ul className={styles.sets}>
        {line.sets.map((set, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a set is its place in the line; stored sets are never added, removed or moved.
            key={index}
            className={weighed ? styles.set : `${styles.set} ${styles.single}`}
          >
            <span className={formStyles.setLabel}>{t('training.set', { number: index + 1 })}</span>{' '}
            {weighed && (
              <>
                <span>
                  {set.weightKg === null
                    ? noValue
                    : t('trainings.weight', { weight: weightText(set.weightKg, language) })}
                </span>{' '}
              </>
            )}
            <span>
              {set.amount === null
                ? noValue
                : t(`trainings.amount.${amountUnit}`, { amount: set.amount })}
            </span>
            {!set.done && (
              <>
                {' '}
                <span className={styles.notDone}>{t('training.setNotDone')}</span>
              </>
            )}
          </li>
        ))}
      </ul>
      <dl className={styles.answers}>
        <div className={styles.answer}>
          <dt>{t('training.effort')}</dt>
          <dd>
            {line.effort === null
              ? t('trainings.notGiven')
              : t('trainings.effortValue', {
                  effort: line.effort,
                  label: t(`training.effortScale.${line.effort}`),
                })}
          </dd>
        </div>
        <div className={styles.answer}>
          <dt>{t('training.pain')}</dt>
          <dd>{line.pain === null ? t('trainings.notGiven') : t(`training.pains.${line.pain}`)}</dd>
        </div>
      </dl>
    </section>
  );
}
