import {
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  type ExerciseChangeRequest,
  type ExerciseCreateRequest,
  type ExerciseResponse,
  exerciseChangeRequestSchema,
  exerciseCreateResponseSchema,
  exerciseResponseSchema,
  measures,
} from '@herstelcoach/shared';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { apiRequest } from '../../api/api-client.ts';
import { useLoaded } from '../../session/use-loaded.ts';
import { useSubmit } from '../../session/use-submit.ts';
import { Button, LinkButton } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import fieldStyles from '../../ui/text-field.module.css';
import { exerciseAddress, libraryAddressIn, type OpenedFromLibrary } from './exercise-card.tsx';
import styles from './exercise-form.module.css';
import type { Saved } from './exercise-page.tsx';

type Fields = Required<ExerciseChangeRequest>;

type TextField = 'name' | 'instructions';

/** The text of `exerciseForm` that says why a field's text is refused. */
type Problem = 'nameRequired' | 'nameTooLong' | 'instructionsTooLong' | 'unstorable';

const maxLengths: Record<TextField, number> = {
  name: EXERCISE_NAME_MAX_LENGTH,
  instructions: EXERCISE_INSTRUCTIONS_MAX_LENGTH,
};

/**
 * What the shared schema the server reads the fields with refuses in them, by field: too long, a
 * name of nothing but white space, or a character the database cannot store.
 */
function problemsOf(fields: Fields): Partial<Record<TextField, Problem>> {
  const problems: Partial<Record<TextField, Problem>> = {};
  for (const issue of exerciseChangeRequestSchema.safeParse(fields).error?.issues ?? []) {
    const [field] = issue.path;
    if ((field === 'name' || field === 'instructions') && problems[field] === undefined) {
      problems[field] =
        issue.code === 'too_big'
          ? `${field}TooLong`
          : field === 'name' && fields.name.trim() === ''
            ? 'nameRequired'
            : 'unstorable';
    }
  }
  return problems;
}

function fieldsOf(exercise: ExerciseResponse): Fields {
  return {
    name: exercise.name,
    measure: exercise.measure,
    instructions: exercise.instructions ?? '',
  };
}

const path = (exerciseId: string) => `/exercises/${encodeURIComponent(exerciseId)}`;

/**
 * `/library/new`: a new exercise, empty, or with `?copy=<id>` filled with that exercise's fields.
 * A copy is stored only when it is saved, and then starts with the original's video.
 */
export function NewExercisePage() {
  const [params] = useSearchParams();
  const copy = params.get('copy');
  // Another original is another form, with nothing held from this one.
  return copy === null ? <NewExercise /> : <CopiedExercise key={copy} originalId={copy} />;
}

/** `/library/:exerciseId/edit`: the exercise's name, measure and instructions, to change. */
export function EditExercisePage() {
  const { exerciseId = '' } = useParams();
  return <EditedExercise key={exerciseId} exerciseId={exerciseId} />;
}

function NewExercise() {
  const { t } = useTranslation();
  const library = useLibraryAddress();

  return (
    <ExerciseForm
      heading={t('exerciseForm.newHeading')}
      submitLabel={t('exerciseForm.create')}
      initial={{ name: '', measure: 'repetitions', instructions: '' }}
      back={library}
      save={async (fields) => {
        const body: ExerciseCreateRequest = fields;
        const { id } = await apiRequest(exerciseCreateResponseSchema, '/exercises', {
          method: 'POST',
          body,
        });
        return { id, videoNotCopied: false };
      }}
    />
  );
}

function CopiedExercise({ originalId }: { originalId: string }) {
  const { t } = useTranslation();
  const library = useLibraryAddress();

  return (
    <Loaded
      exerciseId={originalId}
      heading={t('exerciseForm.newHeading')}
      back={{ to: library, label: t('exercise.toLibrary') }}
    >
      {(original) => (
        <ExerciseForm
          heading={t('exerciseForm.newHeading')}
          help={t('exerciseForm.copyHelp', { name: original.name })}
          submitLabel={t('exerciseForm.create')}
          initial={fieldsOf(original)}
          back={exerciseAddress(original.id)}
          conflictText={t('exerciseForm.conflict.copy')}
          save={async (fields) => {
            const body: ExerciseCreateRequest = { ...fields, videoOf: original.id };
            const { id, videoCopied } = await apiRequest(
              exerciseCreateResponseSchema,
              '/exercises',
              { method: 'POST', body },
            );
            return { id, videoNotCopied: original.video !== null && !videoCopied };
          }}
        />
      )}
    </Loaded>
  );
}

function EditedExercise({ exerciseId }: { exerciseId: string }) {
  const { t } = useTranslation();
  const heading = t('exerciseForm.editHeading');
  const back = { to: exerciseAddress(exerciseId), label: t('exerciseForm.toExercise') };

  return (
    <Loaded exerciseId={exerciseId} heading={heading} back={back}>
      {(exercise) =>
        !exercise.canChange || exercise.archived ? (
          <Refused heading={heading} back={back}>
            {exercise.canChange ? (
              <Notice>{t('exerciseForm.archived')}</Notice>
            ) : (
              <ErrorNotice code="not_allowed" />
            )}
          </Refused>
        ) : (
          <ExerciseForm
            heading={heading}
            submitLabel={t('exerciseForm.save')}
            initial={fieldsOf(exercise)}
            back={back.to}
            conflictText={t('exerciseForm.conflict.edit')}
            save={async (fields) => {
              await apiRequest(null, path(exercise.id), { method: 'PUT', body: fields });
              return { id: exercise.id, videoNotCopied: false };
            }}
          />
        )
      }
    </Loaded>
  );
}

/** The library's address the form was opened from, as the link that opened it handed it. */
function useLibraryAddress(): string {
  return libraryAddressIn(useLocation().state);
}

/** A way back that is a link: where it leads, and its words. */
interface WayBack {
  to: string;
  label: string;
}

/**
 * The exercise a form starts from, loaded as the form opens: while it loads, or when it could not
 * be loaded, the page says so under the form's heading; once loaded, `children` shows it.
 */
function Loaded({
  exerciseId,
  heading,
  back,
  children,
}: {
  exerciseId: string;
  heading: string;
  back: WayBack;
  children: (exercise: ExerciseResponse) => ReactNode;
}) {
  const { t } = useTranslation();
  const { state: exercise, load } = useLoaded(() =>
    apiRequest(exerciseResponseSchema, path(exerciseId)),
  );

  if (exercise.status === 'loaded') {
    return children(exercise.value);
  }
  if (exercise.status === 'failed' && exercise.code === 'not_found') {
    return (
      <Refused heading={heading} back={back}>
        <ErrorNotice code="not_found" />
      </Refused>
    );
  }
  return (
    <div className={styles.page}>
      <PageHeading>{heading}</PageHeading>
      {exercise.status === 'loading' ? (
        <p className={styles.text}>{t('exerciseForm.loading')}</p>
      ) : (
        <LoadFailed
          code={exercise.code}
          retryLabel={t('exerciseForm.retry')}
          onRetry={() => void load()}
        />
      )}
    </div>
  );
}

/** What stands in for a form that cannot be offered: why, and the way back. */
function Refused({
  heading,
  back,
  children,
}: {
  heading: string;
  back: WayBack;
  children: ReactNode;
}) {
  const from: OpenedFromLibrary = { library: useLibraryAddress() };

  return (
    <div className={styles.page}>
      <PageHeading>{heading}</PageHeading>
      {children}
      <p className={styles.text}>
        <Link to={back.to} state={from}>
          {back.label}
        </Link>
      </p>
    </div>
  );
}

interface ExerciseFormProps {
  heading: string;
  help?: string;
  submitLabel: string;
  initial: Fields;
  /** The address the form's way back leads to, handed the library's address as the form was. */
  back: string;
  /** The form's own words for a `conflict`; one only the server's state can cause. */
  conflictText?: string;
  /** Sends the fields; answers the exercise saved, and whether a copy's video was not copied. */
  save: (fields: Fields) => Promise<{ id: string; videoNotCopied: boolean }>;
}

/**
 * The fields of an exercise — its name, its measure and its instructions, in that order — checked
 * with the shared schema before anything is sent, each refusal at its own field. A save that
 * fails keeps what was entered, and the button saves again; one that succeeds opens the exercise's
 * page, handing on the library's address the form was opened with.
 */
function ExerciseForm({
  heading,
  help,
  submitLabel,
  initial,
  back,
  conflictText,
  save,
}: ExerciseFormProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const library = useLibraryAddress();
  const nameId = useId();
  const instructionsId = useId();
  const [fields, setFields] = useState(initial);
  const [problems, setProblems] = useState<Partial<Record<TextField, Problem>>>({});
  const { failure, submit } = useSubmit();

  function change(update: Partial<Fields>) {
    setFields((held) => ({ ...held, ...update }));
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = problemsOf(fields);
    setProblems(found);
    if (Object.keys(found).length > 0) {
      return;
    }
    void submit(async () => {
      const { id, videoNotCopied } = await save(fields);
      const state: Saved = videoNotCopied ? { library, videoNotCopied } : { library };
      await navigate(exerciseAddress(id), { replace: true, state });
    });
  }

  function problemAt(field: TextField) {
    const problem = problems[field];
    return (
      problem !== undefined && (
        <Notice>
          {t(`exerciseForm.${problem}`, {
            max: maxLengths[field],
            length: fields[field].length,
          })}
        </Notice>
      )
    );
  }

  const from: OpenedFromLibrary = { library };

  return (
    <div className={styles.page}>
      <PageHeading>{heading}</PageHeading>
      <div className={formStyles.narrow}>
        <Panel>
          <form className={formStyles.form} aria-label={heading} noValidate onSubmit={send}>
            {help !== undefined && <p className={styles.text}>{help}</p>}
            <div className={fieldStyles.field}>
              <label className={fieldStyles.label} htmlFor={nameId}>
                {t('exerciseForm.name')}
              </label>
              <input
                id={nameId}
                className={fieldStyles.input}
                type="text"
                autoComplete="off"
                value={fields.name}
                onChange={(event) => change({ name: event.target.value })}
              />
              {problemAt('name')}
            </div>
            <fieldset className={formStyles.choices}>
              <legend className={formStyles.legend}>{t('exerciseForm.measure')}</legend>
              {measures.map((measure) => (
                <label key={measure} className={formStyles.choice}>
                  <input
                    type="radio"
                    name="measure"
                    value={measure}
                    checked={fields.measure === measure}
                    onChange={() => change({ measure })}
                  />
                  {t(`measures.${measure}`)}
                </label>
              ))}
            </fieldset>
            <div className={fieldStyles.field}>
              <label className={fieldStyles.label} htmlFor={instructionsId}>
                {t('exerciseForm.instructions')}
              </label>
              <textarea
                id={instructionsId}
                className={`${fieldStyles.input} ${styles.instructions}`}
                rows={6}
                value={fields.instructions}
                onChange={(event) => change({ instructions: event.target.value })}
              />
              {problemAt('instructions')}
            </div>
            {failure === 'conflict' && conflictText !== undefined ? (
              <Notice>{conflictText}</Notice>
            ) : (
              failure !== null && <ErrorNotice code={failure} />
            )}
            <div className={formStyles.actions}>
              <Button variant="primary" type="submit">
                {submitLabel}
              </Button>
              <LinkButton variant="secondary" to={back} state={from}>
                {t('exerciseForm.cancel')}
              </LinkButton>
            </div>
          </form>
        </Panel>
      </div>
    </div>
  );
}
