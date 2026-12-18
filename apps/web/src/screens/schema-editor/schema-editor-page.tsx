import {
  clientSummaryResponseSchema,
  exerciseListResponseSchema,
  type SchemaView,
  schemaViewSchema,
} from '@herstelcoach/shared';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';
import { useLanguage } from '../../language/language-provider.tsx';
import { useMe, useSession } from '../../session/session-provider.tsx';
import { useChange } from '../../session/use-change.ts';
import { type Loaded, useLoaded } from '../../session/use-loaded.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import { LoadFailed } from '../../ui/load-failed.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { momentOf } from '../client-home/when.ts';
import { listPath } from '../library/library-page.tsx';
import { NewerVersionNotice } from './conflict-notice.tsx';
import { ExercisePicker } from './exercise-picker.tsx';
import {
  draftOf,
  type SchemaDraftLine,
  saveProblems,
  schemaDraftReducer,
  toInput,
} from './schema-draft.ts';
import styles from './schema-editor.module.css';
import { Problems, WorkoutSection } from './workout-section.tsx';

/** The address of a client's schema editor. */
export function schemaAddress(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}/schema`;
}

/**
 * A client's schema in the editor, for a practitioner on the client's team: the newest version
 * opened as a draft, which nothing reaches the client from until "save" sends it whole, under the
 * client's name. A practitioner who does not reach the client is shown the not-found text.
 */
export function SchemaEditorPage() {
  const { clientId = '' } = useParams();
  // Another client's schema is another page, with nothing held from this one.
  return <Opened key={clientId} clientId={clientId} />;
}

/** The number of a version, 0 for none. */
function numberOf(view: SchemaView): number {
  return view.version?.number ?? 0;
}

/**
 * The editor of one client's schema. The draft is held here, above what the page shows, so it
 * outlives a reading of the schema that fails. With it the editor holds the version it opened and
 * the number the draft is based on, which "save mine over it" moves to a newer one. A version read
 * since that is newer than that number was saved by someone else meanwhile: the choices are then
 * offered, worked out from the two numbers, so they survive a failed reading, which is shown above
 * the draft with its retry. Each reading of the schema brings the draft's exercises up to it; one
 * after a `conflict` that shows no newer version means an exercise the draft adds was archived, and
 * the library is read again to mark it. The client's name is read from their summary, beside it.
 */
function Opened({ clientId }: { clientId: string }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { refresh } = useSession();
  const me = useMe();
  const path = schemaAddress(clientId);
  const { state: newest, load } = useLoaded(() => apiRequest(schemaViewSchema, path));
  const { state: client } = useLoaded(() =>
    apiRequest(clientSummaryResponseSchema, `/clients/${encodeURIComponent(clientId)}`),
  );
  const { failure, conflict, run } = useChange<'save'>(load);
  const [draft, dispatch] = useReducer(schemaDraftReducer, { workouts: [] });
  const [opened, setOpened] = useState<SchemaView | null>(null);
  const [basedOn, setBasedOn] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<{ key: string; label: string } | null>(null);
  // After a conflict with no newer version: the ids of the library's unarchived exercises, read
  // again; none otherwise.
  const [unarchived, setUnarchived] = useState<Loaded<ReadonlySet<string>> | null>(null);
  // The reading of the schema the draft was last brought up to.
  const seen = useRef<SchemaView | null>(null);
  // Counts the readings of the library and what ends their use, a save or an opening: only the
  // latest reading's answer is shown, and none after it was ended.
  const libraryAsk = useRef(0);

  const forgetLibrary = useCallback(() => {
    libraryAsk.current += 1;
    setUnarchived(null);
  }, []);

  const open = useCallback(
    (view: SchemaView) => {
      dispatch({ type: 'open', draft: draftOf(view, language) });
      setOpened(view);
      setBasedOn(view.version?.number ?? null);
      setTried(false);
      forgetLibrary();
    },
    [language, forgetLibrary],
  );

  const readLibrary = useCallback(async () => {
    libraryAsk.current += 1;
    const ask = libraryAsk.current;
    setUnarchived({ status: 'loading' });
    try {
      const { exercises } = await apiRequest(
        exerciseListResponseSchema,
        listPath({ filter: 'all', search: '' }),
      );
      if (ask === libraryAsk.current) {
        setUnarchived({ status: 'loaded', value: new Set(exercises.map(({ id }) => id)) });
      }
    } catch (error) {
      const code = apiErrorCodeOf(error);
      if (code === 'not_signed_in') {
        await refresh();
      } else if (ask === libraryAsk.current) {
        setUnarchived({ status: 'failed', code });
      }
    }
  }, [refresh]);

  useEffect(() => {
    if (newest.status !== 'loaded' || newest.value === seen.current) {
      return;
    }
    seen.current = newest.value;
    if (opened === null) {
      open(newest.value);
      return;
    }
    dispatch({ type: 'refreshExercises', view: newest.value });
    if (conflict === 'save' && numberOf(newest.value) <= (basedOn ?? 0)) {
      void readLibrary();
    }
  }, [newest, opened, conflict, basedOn, open, readLibrary]);

  /** Sends the draft as the version after `on`, unless it cannot be saved. */
  function save(on: number | null) {
    const input = toInput(draft, on);
    if (input === null) {
      setTried(true);
      return;
    }
    setTried(false);
    forgetLibrary();
    setSaving(true);
    void run('save', async () => {
      open(await apiRequest(schemaViewSchema, path, { method: 'PUT', body: input }));
    }).finally(() => setSaving(false));
  }

  function saveOver(view: SchemaView) {
    // Kept as the draft's base, so "try again" after it sends over the newer version too.
    setBasedOn(view.version?.number ?? null);
    save(view.version?.number ?? null);
  }

  const problems = tried ? saveProblems(draft) : [];
  const newer =
    newest.status === 'loaded' && numberOf(newest.value) > (basedOn ?? 0) ? newest.value : null;
  // A draft is unchanged when it sends what the version opened holds; one that sends nothing as it
  // stands is a change, which "save" then explains.
  const current = useMemo(() => toInput(draft, null), [draft]);
  const pristine = useMemo(
    () => (opened === null ? null : JSON.stringify(toInput(draftOf(opened, language), null))),
    [opened, language],
  );
  const unchanged = current !== null && JSON.stringify(current) === pristine;

  function archived(line: SchemaDraftLine): boolean {
    return (
      line.exercise.archived ||
      (unarchived?.status === 'loaded' && !unarchived.value.has(line.exercise.id))
    );
  }

  return (
    <div className={styles.page}>
      <p className={styles.text}>
        <Link to=".." relative="path">
          {t('schemaEditor.toClient')}
        </Link>
      </p>
      <PageHeading>
        {client.status === 'loaded'
          ? t('schemaEditor.headingOf', { name: client.value.name })
          : t('schemaEditor.heading')}
      </PageHeading>
      {newest.status === 'loading' && opened === null && (
        <p className={styles.text}>{t('schemaEditor.loading')}</p>
      )}
      {newest.status === 'failed' && newest.code === 'not_found' && (
        <ErrorNotice code="not_found" />
      )}
      {newest.status === 'failed' && conflict === 'save' && opened !== null && (
        <Notice>{t('schemaEditor.conflictUnread')}</Notice>
      )}
      {newest.status === 'failed' && newest.code !== 'not_found' && (
        <LoadFailed
          code={newest.code}
          retryLabel={t('schemaEditor.retry')}
          onRetry={() => void load()}
        />
      )}
      {opened !== null && (
        <>
          <div className={styles.when}>
            <p className={styles.sub}>
              {opened.version === null
                ? t('schemaEditor.noSchema')
                : opened.version.savedBy.id === me.id
                  ? t('schemaEditor.savedByYou', {
                      when: momentOf(opened.version.savedAt, language),
                    })
                  : t('schemaEditor.savedBy', {
                      name: opened.version.savedBy.name,
                      when: momentOf(opened.version.savedAt, language),
                    })}
            </p>
            <p className={styles.sub}>{t('schemaEditor.clientSeesOnSave')}</p>
          </div>
          {draft.workouts.map((workout, index) => (
            <WorkoutSection
              key={workout.key}
              workout={workout}
              index={index}
              count={draft.workouts.length}
              dispatch={dispatch}
              problemsOf={(key) => problems.filter((problem) => problem.key === key)}
              tried={tried}
              archived={archived}
              onAddExercise={(key, label) => setPicking({ key, label })}
            />
          ))}
          <div className={styles.addWorkout}>
            <Button
              variant="secondary"
              onClick={() => dispatch({ type: 'addWorkout', key: crypto.randomUUID() })}
            >
              {t('schemaEditor.addWorkout')}
            </Button>
          </div>
          <div className={styles.end}>
            <Problems problems={problems.filter((problem) => problem.key === null)} />
            {tried && current === null && <Notice>{t('schemaEditor.notSaved')}</Notice>}
            {unarchived !== null && <Notice>{t('schemaEditor.conflictArchived')}</Notice>}
            {unarchived?.status === 'failed' && <ErrorNotice code={unarchived.code} />}
            {failure === 'invalid_input' && <Notice>{t('schemaEditor.notAccepted')}</Notice>}
            {failure !== null && failure !== 'invalid_input' && (
              <>
                <ErrorNotice code={failure} />
                <div>
                  <Button variant="secondary" onClick={() => save(basedOn)}>
                    {t('schemaEditor.tryAgain')}
                  </Button>
                </div>
              </>
            )}
            {newer !== null && newer.version !== null ? (
              <NewerVersionNotice
                version={newer.version}
                onSaveOver={() => saveOver(newer)}
                onDiscard={() => open(newer)}
              />
            ) : (
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  size="large"
                  disabled={unchanged || saving}
                  onClick={() => save(basedOn)}
                >
                  {t(saving ? 'schemaEditor.saving' : 'schemaEditor.save')}
                </Button>
                {unchanged && <p className={styles.sub}>{t('schemaEditor.unchanged')}</p>}
              </div>
            )}
          </div>
        </>
      )}
      {picking !== null && (
        <ExercisePicker
          blockLabel={picking.label}
          onPick={(exercise) => {
            dispatch({
              type: 'addLine',
              blockKey: picking.key,
              key: crypto.randomUUID(),
              exercise,
            });
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}
