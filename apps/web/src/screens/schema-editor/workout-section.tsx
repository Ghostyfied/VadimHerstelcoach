import type { createTranslator } from '@herstelcoach/shared';
import { type Dispatch, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { isWeighed } from '../../prescription/prescription-fields.ts';
import { Panel } from '../../ui/panel.tsx';
import screenReader from '../../ui/screen-reader.module.css';
import {
  checkPrescription,
  type Direction,
  type DraftBlock,
  type DraftWorkout,
  type PrescriptionField,
  type SaveProblem,
  type SchemaDraftAction,
  type SchemaDraftLine,
  type Weekday,
} from './schema-draft.ts';
import styles from './schema-editor.module.css';

const weekdays: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];

type Translate = ReturnType<typeof createTranslator>['t'];

/** What the editor tells each part: how to change the draft, and what to mark on it. */
export interface PartProps {
  dispatch: Dispatch<SchemaDraftAction>;
  /** The reasons a save was refused for the workout, block or line of `key`; none before a try. */
  problemsOf: (key: string) => SaveProblem[];
  /** Whether a save was tried: from then on a wrong value is outlined. */
  tried: boolean;
  /** Whether a line's exercise is to be marked archived. */
  archived: (line: SchemaDraftLine) => boolean;
  /** Opens the picker for the block of `key`, named `label`. */
  onAddExercise: (key: string, label: string) => void;
}

/** The words of a reason a save was refused. */
export function problemText(problem: SaveProblem, t: Translate): string {
  return problem.kind === 'tooMany'
    ? t(`schemaEditor.problems.tooMany.${problem.limit}`, { max: problem.max })
    : t(`schemaEditor.problems.${problem.kind}`);
}

function isNameProblem(problem: SaveProblem): boolean {
  return problem.kind === 'nameMissing' || problem.kind === 'nameRefused';
}

/** The reasons a save was refused, at the place they concern. */
export function Problems({ problems, id }: { problems: SaveProblem[]; id?: string }) {
  const { t } = useTranslation();

  if (problems.length === 0) {
    return null;
  }
  return (
    <div id={id} className={styles.problems}>
      {problems.map((problem) => (
        <p key={problemText(problem, t)} className={styles.problem}>
          {problemText(problem, t)}
        </p>
      ))}
    </div>
  );
}

/** The name of a workout or a block, as the title of its part, with the reasons it was refused. */
function NameField({
  value,
  label,
  placeholder,
  className,
  problems,
  onChange,
}: {
  value: string;
  label: string;
  placeholder: string;
  className: string;
  problems: SaveProblem[];
  onChange: (name: string) => void;
}) {
  const problemId = useId();
  const wrong = problems.length > 0;

  return (
    <>
      <input
        className={`${styles.nameField} ${className}${wrong ? ` ${styles.wrong}` : ''}`}
        type="text"
        aria-label={label}
        aria-invalid={wrong || undefined}
        aria-describedby={wrong ? problemId : undefined}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <Problems problems={problems} id={problemId} />
    </>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg
      className={styles.toolIcon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

const icons = {
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  remove: 'M6 6l12 12M18 6L6 18',
};

/**
 * Move up, move down and remove, for the workout, block or line named `name`. A move at the edge
 * is marked out of use but stays reachable, so the focus is not lost when an item reaches it.
 */
function Tools({
  name,
  first,
  last,
  onMove,
  onRemove,
}: {
  name: string;
  first: boolean;
  last: boolean;
  onMove: (direction: Direction) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className={styles.tools}>
      <button
        type="button"
        className={styles.tool}
        aria-label={t('schemaEditor.moveUp', { name })}
        aria-disabled={first || undefined}
        onClick={() => onMove('up')}
      >
        <Icon path={icons.up} />
      </button>
      <button
        type="button"
        className={styles.tool}
        aria-label={t('schemaEditor.moveDown', { name })}
        aria-disabled={last || undefined}
        onClick={() => onMove('down')}
      >
        <Icon path={icons.down} />
      </button>
      <button
        type="button"
        className={`${styles.tool} ${styles.remove}`}
        aria-label={t('schemaEditor.remove', { name })}
        onClick={onRemove}
      >
        <Icon path={icons.remove} />
      </button>
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className={styles.ghost} onClick={onClick}>
      <svg
        className={styles.ghostIcon}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
      {label}
    </button>
  );
}

/** The name a workout is shown and spoken by: its own, or its place while it has none. */
export function workoutLabel(workout: DraftWorkout, index: number, t: Translate): string {
  return workout.name.trim() === ''
    ? t('schemaEditor.workout', { number: index + 1 })
    : workout.name;
}

function blockLabel(block: DraftBlock, index: number, t: Translate): string {
  return block.name.trim() === '' ? t('schemaEditor.block', { number: index + 1 }) : block.name;
}

/**
 * A workout as a panel: its name, its tools, its training days as seven toggles, its blocks and
 * "add block"; and, after a refused save, what is wrong with it at its place.
 */
export function WorkoutSection({
  workout,
  index,
  count,
  ...part
}: PartProps & { workout: DraftWorkout; index: number; count: number }) {
  const { t } = useTranslation();
  const label = workoutLabel(workout, index, t);
  const problems = part.problemsOf(workout.key);
  const { dispatch } = part;

  return (
    <Panel>
      <section className={styles.workout} aria-label={label}>
        <div className={styles.head}>
          <NameField
            value={workout.name}
            label={t('schemaEditor.workoutName')}
            placeholder={t('schemaEditor.workoutNamePlaceholder')}
            className={styles.workoutName}
            problems={problems.filter(isNameProblem)}
            onChange={(name) => dispatch({ type: 'renameWorkout', key: workout.key, name })}
          />
          <Tools
            name={label}
            first={index === 0}
            last={index === count - 1}
            onMove={(direction) => dispatch({ type: 'moveWorkout', key: workout.key, direction })}
            onRemove={() => dispatch({ type: 'removeWorkout', key: workout.key })}
          />
        </div>
        <fieldset className={styles.dayField}>
          <legend className={styles.label}>{t('schemaEditor.trainingDays')}</legend>
          <div className={styles.days}>
            {weekdays.map((weekday) => (
              <button
                key={weekday}
                type="button"
                className={styles.day}
                aria-pressed={workout.weekdays.includes(weekday)}
                aria-label={t(`schemaEditor.weekdayNames.${weekday}`)}
                onClick={() => dispatch({ type: 'toggleWeekday', key: workout.key, weekday })}
              >
                {t(`schemaEditor.weekdays.${weekday}`)}
              </button>
            ))}
          </div>
        </fieldset>
        {workout.blocks.map((block, blockIndex) => (
          <BlockPart
            key={block.key}
            block={block}
            index={blockIndex}
            count={workout.blocks.length}
            {...part}
          />
        ))}
        <Problems problems={problems.filter((problem) => !isNameProblem(problem))} />
        <AddButton
          label={t('schemaEditor.addBlock')}
          onClick={() =>
            dispatch({ type: 'addBlock', workoutKey: workout.key, key: crypto.randomUUID() })
          }
        />
      </section>
    </Panel>
  );
}

/** A block: its name with the number of its exercises and its tools, its table, and "add exercise". */
function BlockPart({
  block,
  index,
  count,
  ...part
}: PartProps & { block: DraftBlock; index: number; count: number }) {
  const { t } = useTranslation();
  const label = blockLabel(block, index, t);
  const problems = part.problemsOf(block.key);
  const { dispatch } = part;

  return (
    <section className={styles.block} aria-label={label}>
      <div className={`${styles.head} ${styles.blockHead}`}>
        <NameField
          value={block.name}
          label={t('schemaEditor.blockName')}
          placeholder={t('schemaEditor.blockNamePlaceholder')}
          className={styles.blockName}
          problems={problems.filter(isNameProblem)}
          onChange={(name) => dispatch({ type: 'renameBlock', key: block.key, name })}
        />
        <span className={styles.count}>
          {t('schemaEditor.exercises', { count: block.lines.length })}
        </span>
        <Tools
          name={label}
          first={index === 0}
          last={index === count - 1}
          onMove={(direction) => dispatch({ type: 'moveBlock', key: block.key, direction })}
          onRemove={() => dispatch({ type: 'removeBlock', key: block.key })}
        />
      </div>
      {block.lines.length > 0 && (
        <div className={styles.wrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.th}>{t('schemaEditor.columns.exercise')}</th>
                <th className={`${styles.th} ${styles.fieldColumn}`}>
                  {t('schemaEditor.columns.sets')}
                </th>
                <th className={`${styles.th} ${styles.amountColumn}`}>
                  {t('schemaEditor.columns.amount')}
                </th>
                <th className={`${styles.th} ${styles.fieldColumn}`}>
                  {t('schemaEditor.columns.kg')}
                </th>
                <th className={`${styles.th} ${styles.narrow}`}>
                  <span className={screenReader.only}>{t('schemaEditor.columns.tools')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {block.lines.map((line, lineIndex) => (
                <LineRow
                  key={line.key}
                  line={line}
                  first={lineIndex === 0}
                  last={lineIndex === block.lines.length - 1}
                  {...part}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Problems problems={problems.filter((problem) => !isNameProblem(problem))} />
      <AddButton
        label={t('schemaEditor.addExercise')}
        onClick={() => part.onAddExercise(block.key, label)}
      />
    </section>
  );
}

/** A field of a line's prescription, outlined once a save was tried while it is wrong. */
function PrescriptionInput({
  line,
  field,
  label,
  wrong,
  dispatch,
}: {
  line: SchemaDraftLine;
  field: PrescriptionField;
  label: string;
  wrong: boolean;
  dispatch: Dispatch<SchemaDraftAction>;
}) {
  return (
    <input
      className={wrong ? `${styles.field} ${styles.wrong}` : styles.field}
      type="text"
      inputMode={field === 'weightKg' ? 'decimal' : 'numeric'}
      autoComplete="off"
      aria-label={label}
      aria-invalid={wrong || undefined}
      value={line[field]}
      onChange={(event) =>
        dispatch({ type: 'setPrescription', key: line.key, field, text: event.target.value })
      }
    />
  );
}

/**
 * A line: its exercise with the archived and "measure changed" marks, its sets, its amount with
 * the unit of the line's own measure, its weight when that measure is weighed or a dash, and its
 * tools. On a phone the table's column names stand above the fields.
 */
function LineRow({
  line,
  first,
  last,
  dispatch,
  problemsOf,
  tried,
  archived,
}: PartProps & { line: SchemaDraftLine; first: boolean; last: boolean }) {
  const { t } = useTranslation();
  const name = line.exercise.name;
  const checked = checkPrescription(line);
  // The fields follow the line's own measure. A line added in this draft shows the measure its
  // exercise had when it was picked, unless a later reading of the schema shows that exercise. A
  // known limit: should the library change that measure before the save, the server settles the
  // line with the new one, which these fields did not show.
  const unit = line.measure === 'seconds' ? 'seconds' : 'repetitions';

  return (
    <tr className={styles.row}>
      <td className={`${styles.td} ${styles.nameCell}`}>
        <div className={styles.exercise}>
          <span>{name}</span>
          {archived(line) && <span className={styles.chip}>{t('schemaEditor.archived')}</span>}
          {line.measure !== line.exercise.measure && (
            <p className={styles.measureChanged}>{t('schemaEditor.measureChanged')}</p>
          )}
          <Problems problems={problemsOf(line.key)} />
        </div>
      </td>
      <td className={`${styles.td} ${styles.number} ${styles.setsCell}`}>
        <span className={styles.cellLabel} aria-hidden="true">
          {t('schemaEditor.columns.sets')}
        </span>
        <PrescriptionInput
          line={line}
          field="sets"
          label={t('schemaEditor.fields.sets', { name })}
          wrong={tried && checked.setsWrong}
          dispatch={dispatch}
        />
      </td>
      <td className={`${styles.td} ${styles.number} ${styles.amountCell}`}>
        <span className={styles.cellLabel} aria-hidden="true">
          {t('schemaEditor.columns.amount')}
        </span>
        <PrescriptionInput
          line={line}
          field="amount"
          label={t(`schemaEditor.fields.${unit}`, { name })}
          wrong={tried && checked.amountWrong}
          dispatch={dispatch}
        />{' '}
        <span className={styles.unit}>{t(`schemaEditor.units.${unit}`)}</span>
      </td>
      <td className={`${styles.td} ${styles.number} ${styles.weightCell}`}>
        <span className={styles.cellLabel} aria-hidden="true">
          {t('schemaEditor.columns.kg')}
        </span>
        {isWeighed(line.measure) ? (
          <PrescriptionInput
            line={line}
            field="weightKg"
            label={t('schemaEditor.fields.kg', { name })}
            wrong={tried && checked.weightWrong}
            dispatch={dispatch}
          />
        ) : (
          <>
            <span className={styles.dash} aria-hidden="true">
              {t('schemaEditor.noWeightMark')}
            </span>
            <span className={screenReader.only}>{t('schemaEditor.noWeight')}</span>
          </>
        )}
      </td>
      <td className={`${styles.td} ${styles.toolsCell}`}>
        <Tools
          name={name}
          first={first}
          last={last}
          onMove={(direction) => dispatch({ type: 'moveLine', key: line.key, direction })}
          onRemove={() => dispatch({ type: 'removeLine', key: line.key })}
        />
      </td>
    </tr>
  );
}
