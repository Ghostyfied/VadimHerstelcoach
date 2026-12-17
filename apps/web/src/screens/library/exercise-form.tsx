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
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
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
import { TextArea, TextField } from '../../ui/text-field.tsx';
import { exerciseAddress, libraryAddressIn, type OpenedFromLibrary } from './exercise-card.tsx';
import styles from './exercise-form.module.css';
import type { Saved } from './exercise-page.tsx';
import {
  isAsShown,
  linkProblemOf,
  noVideo,
  saveVideoLink,
  shownAddressOf,
  uploadVideo,
  type VideoChoice,
  VideoField,
  VideoNotSaved,
  type VideoProblem,
} from './video-field.tsx';

type Fields = Required<ExerciseChangeRequest>;

/** The fields of written text, each checked on its own. */
type WrittenField = 'name' | 'instructions';

/** The text of `exerciseForm` that says why a field's text is refused. */
type Problem = 'nameRequired' | 'nameTooLong' | 'instructionsTooLong' | 'unstorable';

const maxLengths: Record<WrittenField, number> = {
  name: EXERCISE_NAME_MAX_LENGTH,
  instructions: EXERCISE_INSTRUCTIONS_MAX_LENGTH,
};

/**
 * What the shared schema the server reads the fields with refuses in them, by field: too long, a
 * name of nothing but white space, or a character the database cannot store.
 */
function problemsOf(fields: Fields): Partial<Record<WrittenField, Problem>> {
  const problems: Partial<Record<WrittenField, Problem>> = {};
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

/** The video field's choice as an exercise's form opens: its link, or nothing. */
function linkOf(video: ExerciseResponse['video']): VideoChoice {
  return { kind: 'link', text: shownAddressOf(video) };
}

/** What a save answers: the exercise saved, and whether a copy's video was not copied. */
interface SaveResult {
  id: string;
  videoNotCopied: boolean;
}

/**
 * The save of a form that creates an exercise, once its first save created it: the created
 * exercise is changed, and its link sent as an edit sends one, so that saving again never creates
 * a second exercise. Only a save whose video was a file leaves the form open, so the created
 * exercise has no video yet as far as the form knows.
 */
async function changeCreated(id: string, fields: Fields, choice: VideoChoice): Promise<SaveResult> {
  await apiRequest(null, path(id), { method: 'PUT', body: fields });
  if (choice.kind === 'link') {
    await saveVideoLink(path(id), null, choice.text, async () => {});
  }
  return { id, videoNotCopied: false };
}

/**
 * `/library/new`: a new exercise, empty, or with `?copy=<id>` filled with that exercise's fields.
 * A copy opens with the original's link in its video field and is stored only when it is saved;
 * the original's video comes along while that field is left as it was shown.
 */
export function NewExercisePage() {
  const [params] = useSearchParams();
  const copy = params.get('copy');
  // Another original is another form, with nothing held from this one; `?copy=` naming none is
  // the plain new form.
  return copy === null || copy === '' ? (
    <NewExercise />
  ) : (
    <CopiedExercise key={copy} originalId={copy} />
  );
}

/** `/library/:exerciseId/edit`: the exercise's name, measure, instructions and video, to change. */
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
      initialVideo={noVideo}
      back={library}
      creates
      save={async (fields, choice) => {
        const videoAddress = choice.kind === 'link' ? choice.text.trim() : '';
        const body: ExerciseCreateRequest =
          videoAddress === '' ? fields : { ...fields, videoAddress };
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
  const heading = t('exerciseForm.newHeading');

  return (
    <WithExercise
      exerciseId={originalId}
      heading={heading}
      back={{ to: library, label: t('exercise.toLibrary') }}
    >
      {(original) => (
        <ExerciseForm
          heading={heading}
          help={t('exerciseForm.copyHelp', { name: original.name })}
          submitLabel={t('exerciseForm.create')}
          initial={fieldsOf(original)}
          initialVideo={
            original.video?.kind === 'upload' ? { kind: 'original' } : linkOf(original.video)
          }
          originalName={original.name}
          back={exerciseAddress(original.id)}
          conflictText={t('exerciseForm.conflict.copy')}
          creates
          save={async (fields, choice) => {
            // The original's video comes along while the field keeps it: its uploaded video left
            // in, or its link as it was shown. A link typed or a file chosen in its place is the
            // copy's own; a field emptied of it leaves the copy without a video.
            const videoAddress = choice.kind === 'link' ? choice.text.trim() : '';
            const videoOf =
              choice.kind === 'original' ||
              (choice.kind === 'link' &&
                original.video?.kind === 'link' &&
                isAsShown(choice.text, original.video));
            const body: ExerciseCreateRequest = videoOf
              ? { ...fields, videoOf: original.id }
              : videoAddress === ''
                ? fields
                : { ...fields, videoAddress };
            const { id, videoCopied } = await apiRequest(
              exerciseCreateResponseSchema,
              '/exercises',
              { method: 'POST', body },
            );
            return { id, videoNotCopied: videoOf && !videoCopied };
          }}
        />
      )}
    </WithExercise>
  );
}

function EditedExercise({ exerciseId }: { exerciseId: string }) {
  const { t } = useTranslation();
  const heading = t('exerciseForm.editHeading');
  const back = { to: exerciseAddress(exerciseId), label: t('exerciseForm.toExercise') };

  return (
    <WithExercise exerciseId={exerciseId} heading={heading} back={back}>
      {(exercise, reload) =>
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
            initialVideo={
              exercise.video?.kind === 'upload' ? { kind: 'uploaded' } : linkOf(exercise.video)
            }
            back={back.to}
            conflictText={t('exerciseForm.conflict.edit')}
            save={async (fields, choice) => {
              await apiRequest(null, path(exercise.id), { method: 'PUT', body: fields });
              // A file replaces the video once the server has accepted it, not before.
              if (choice.kind === 'link') {
                await saveVideoLink(path(exercise.id), exercise.video, choice.text, reload);
              }
              return { id: exercise.id, videoNotCopied: false };
            }}
          />
        )
      }
    </WithExercise>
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
function WithExercise({
  exerciseId,
  heading,
  back,
  children,
}: {
  exerciseId: string;
  heading: string;
  back: WayBack;
  /** Shows the exercise; `reload` asks for it again, keeping what is shown until it comes. */
  children: (exercise: ExerciseResponse, reload: () => Promise<void>) => ReactNode;
}) {
  const { t } = useTranslation();
  const { state: exercise, load } = useLoaded(() =>
    apiRequest(exerciseResponseSchema, path(exerciseId)),
  );

  if (exercise.status === 'loaded') {
    return children(exercise.value, load);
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
  /** The video field's choice as the form opens. */
  initialVideo: VideoChoice;
  /** The name of the exercise a copy is made from, which the video field names its video by. */
  originalName?: string;
  /** The address the form's way back leads to, handed the library's address as the form was. */
  back: string;
  /** The form's own words for a `conflict`; one only the server's state can cause. */
  conflictText?: string;
  /**
   * Whether the form creates an exercise, new or a copy: once a save of it has created one, each
   * save after changes that exercise with `changeCreated` in place of `save`.
   */
  creates?: boolean;
  /**
   * Sends the fields and the video field's link, in as many requests as that takes, but not a file,
   * which the form sends itself once the exercise is saved; answers the exercise saved, and whether
   * a copy's video was not copied. A link's request that failed after the exercise was saved is
   * thrown as `VideoNotSaved`.
   */
  save: (fields: Fields, video: VideoChoice) => Promise<SaveResult>;
}

/**
 * The fields of an exercise — its name, its measure, its instructions and its video, in that
 * order — checked with the shared schema and the shared address reader before anything is sent,
 * each refusal at its own field. A chosen file is sent after the exercise is saved, with its
 * progress shown. A save that fails, also one whose link or file failed after the exercise was
 * saved, keeps what was entered, and the button saves again — the exercise this form created, if
 * it did, and not a second one; one that succeeds opens the exercise's page, handing on the
 * library's address the form was opened with, unless the person has left the form meanwhile.
 */
function ExerciseForm({
  heading,
  help,
  submitLabel,
  initial,
  initialVideo,
  originalName,
  back,
  conflictText,
  creates = false,
  save,
}: ExerciseFormProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const library = useLibraryAddress();
  const [fields, setFields] = useState(initial);
  const [problems, setProblems] = useState<Partial<Record<WrittenField, Problem>>>({});
  const [video, setVideo] = useState(initialVideo);
  const [videoProblem, setVideoProblem] = useState<VideoProblem | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const shown = useRef(true);
  const { failure, submit } = useSubmit();

  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  // While a file is under way, leaving the page — a reload, or closing it — is asked first.
  const sending = progress !== null;
  useEffect(() => {
    if (!sending) {
      return;
    }
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [sending]);

  function change(update: Partial<Fields>) {
    setFields((held) => ({ ...held, ...update }));
  }

  /** Sends a chosen file for the exercise saved as `id`, showing its progress while it goes. */
  async function sendFile(id: string, file: File) {
    if (creates) {
      setCreatedId(id);
      // The copy now exists without the original's video, which no later save can bring along:
      // removing the file brings back an empty field instead.
      setVideo((held) =>
        held.kind === 'file' && held.replaced.kind === 'original'
          ? { ...held, replaced: noVideo }
          : held,
      );
    }
    setProgress(0);
    try {
      await uploadVideo(path(id), file, setProgress);
    } finally {
      setProgress(null);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = problemsOf(fields);
    const linkProblem = video.kind === 'link' ? linkProblemOf(video.text) : null;
    setProblems(found);
    setVideoProblem(linkProblem);
    if (Object.keys(found).length > 0 || linkProblem !== null) {
      return;
    }
    void submit(async () => {
      try {
        const { id, videoNotCopied } =
          createdId === null
            ? await save(fields, video)
            : await changeCreated(createdId, fields, video);
        if (video.kind === 'file') {
          await sendFile(id, video.file);
        }
        if (!shown.current) {
          return;
        }
        const state: Saved = videoNotCopied ? { library, videoNotCopied } : { library };
        await navigate(exerciseAddress(id), { replace: true, state });
      } catch (error) {
        if (!(error instanceof VideoNotSaved)) {
          throw error;
        }
        setVideoProblem(error.problem);
      }
    });
  }

  function problemAt(field: WrittenField) {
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
  // Once the form has created its exercise, a `conflict` is that exercise's, archived meanwhile,
  // as on an edit — not the original's of a copy.
  const conflictShown = createdId === null ? conflictText : t('exerciseForm.conflict.edit');

  return (
    <div className={styles.page}>
      <PageHeading>{heading}</PageHeading>
      <div className={formStyles.narrow}>
        <Panel>
          <form className={formStyles.form} aria-label={heading} noValidate onSubmit={send}>
            {help !== undefined && <p className={styles.text}>{help}</p>}
            <TextField
              label={t('exerciseForm.name')}
              type="text"
              autoComplete="off"
              prose
              value={fields.name}
              onChange={(name) => change({ name })}
            />
            {problemAt('name')}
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
            <TextArea
              label={t('exerciseForm.instructions')}
              value={fields.instructions}
              onChange={(instructions) => change({ instructions })}
            />
            {problemAt('instructions')}
            <VideoField
              choice={video}
              onChange={setVideo}
              originalName={originalName}
              progress={progress}
              problem={videoProblem}
            />
            {failure === 'conflict' && conflictShown !== undefined ? (
              <Notice>{conflictShown}</Notice>
            ) : (
              failure !== null && <ErrorNotice code={failure} />
            )}
            <div className={formStyles.actions}>
              <Button variant="primary" type="submit" disabled={sending}>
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
