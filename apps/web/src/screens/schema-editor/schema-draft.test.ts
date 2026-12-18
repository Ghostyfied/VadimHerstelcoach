import { type SchemaView, schemaInputSchema, schemaViewSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import {
  checkPrescription,
  draftOf,
  type LineExercise,
  type SaveProblem,
  type SchemaDraft,
  type SchemaDraftAction,
  type SchemaDraftLine,
  saveProblems,
  schemaDraftReducer,
  toInput,
} from './schema-draft.ts';

/** A key in the database's form, fixed so that the tests read the same each run. */
function key(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const bridgeExercise: LineExercise = {
  id: key(101),
  name: 'Glute bridge',
  archived: false,
  measure: 'repetitions',
};
const squatExercise: LineExercise = {
  id: key(102),
  name: 'Goblet squat',
  archived: false,
  measure: 'weighted_repetitions',
};
const plankExercise: LineExercise = {
  id: key(103),
  name: 'Plank',
  archived: true,
  measure: 'repetitions',
};
const catCowExercise: LineExercise = {
  id: key(104),
  name: 'Cat-cow',
  archived: false,
  measure: 'repetitions',
};

/**
 * Two workouts: the first with two blocks, a weighed line, an archived exercise and a line whose
 * exercise has since changed its measure; the second with no weekday.
 */
const view: SchemaView = schemaViewSchema.parse({
  version: {
    number: 4,
    savedBy: { id: key(900), name: 'Sanne de Vries' },
    savedAt: '2026-12-17T09:30:00.000Z',
  },
  workouts: [
    {
      key: key(1),
      name: 'Upper body',
      weekdays: [1, 4],
      blocks: [
        {
          key: key(11),
          name: 'Warm-up',
          lines: [
            {
              key: key(111),
              exerciseId: bridgeExercise.id,
              measure: 'repetitions',
              sets: 2,
              amount: 12,
              weightKg: null,
              exercise: bridgeExercise,
            },
          ],
        },
        {
          key: key(12),
          name: 'Strength',
          lines: [
            {
              key: key(121),
              exerciseId: squatExercise.id,
              measure: 'weighted_repetitions',
              sets: 3,
              amount: 10,
              weightKg: 12.5,
              exercise: squatExercise,
            },
            {
              key: key(122),
              exerciseId: plankExercise.id,
              measure: 'seconds',
              sets: 2,
              amount: 30,
              weightKg: null,
              exercise: plankExercise,
            },
          ],
        },
      ],
    },
    {
      key: key(2),
      name: 'Mobility',
      weekdays: [],
      blocks: [
        {
          key: key(21),
          name: 'Floor',
          lines: [
            {
              key: key(211),
              exerciseId: catCowExercise.id,
              measure: 'repetitions',
              sets: 1,
              amount: 300,
              weightKg: null,
              exercise: catCowExercise,
            },
          ],
        },
      ],
    },
  ],
});

const opened = draftOf(view, 'nl');

/** `actions` applied one after the other to `draft`. */
function apply(draft: SchemaDraft, ...actions: SchemaDraftAction[]): SchemaDraft {
  return actions.reduce(schemaDraftReducer, draft);
}

function keysOf(items: readonly { key: string }[]): string[] {
  return items.map((item) => item.key);
}

function blocksOf(draft: SchemaDraft, workoutKey: string) {
  const workout = draft.workouts.find((item) => item.key === workoutKey);
  if (workout === undefined) {
    throw new Error(`No workout ${workoutKey} in the draft.`);
  }
  return workout.blocks;
}

function linesOf(draft: SchemaDraft, blockKey: string): SchemaDraftLine[] {
  const block = draft.workouts
    .flatMap((workout) => workout.blocks)
    .find((item) => item.key === blockKey);
  if (block === undefined) {
    throw new Error(`No block ${blockKey} in the draft.`);
  }
  return block.lines;
}

function lineOf(draft: SchemaDraft, lineKey: string): SchemaDraftLine {
  const line = draft.workouts
    .flatMap((workout) => workout.blocks.flatMap((block) => block.lines))
    .find((item) => item.key === lineKey);
  if (line === undefined) {
    throw new Error(`No line ${lineKey} in the draft.`);
  }
  return line;
}

const empty: SchemaDraft = { workouts: [] };

/** A draft with one workout of one block holding one line, all named, that saves as it is. */
const small: SchemaDraft = apply(
  empty,
  { type: 'addWorkout', key: key(5) },
  { type: 'renameWorkout', key: key(5), name: 'Legs' },
  { type: 'addBlock', workoutKey: key(5), key: key(51) },
  { type: 'renameBlock', key: key(51), name: 'Main' },
  { type: 'addLine', blockKey: key(51), key: key(511), exercise: bridgeExercise },
);

describe('draftOf', () => {
  it('opens each prescription as the text its field shows, a weight with the decimal sign of the language', () => {
    expect(lineOf(opened, key(121))).toEqual({
      key: key(121),
      exercise: squatExercise,
      measure: 'weighted_repetitions',
      sets: '3',
      amount: '10',
      weightKg: '12,5',
    });
    expect(lineOf(draftOf(view, 'en'), key(121)).weightKg).toBe('12.5');
    expect(lineOf(opened, key(122)).weightKg).toBe('');
  });

  it('opens a client with no schema as a draft with no workouts', () => {
    expect(draftOf({ version: null, workouts: [] }, 'nl')).toEqual({ workouts: [] });
  });
});

describe('toInput', () => {
  it('sends a schema opened and not changed with every key and value it was opened with', () => {
    const input = toInput(opened, 4);

    expect(schemaInputSchema.parse(input)).toEqual(input);
    expect(input).toEqual({
      basedOn: 4,
      workouts: view.workouts.map((workout) => ({
        key: workout.key,
        name: workout.name,
        weekdays: workout.weekdays,
        blocks: workout.blocks.map((block) => ({
          key: block.key,
          name: block.name,
          lines: block.lines.map((line) => ({
            key: line.key,
            exerciseId: line.exerciseId,
            sets: line.sets,
            amount: line.amount,
            weightKg: line.weightKg,
          })),
        })),
      })),
    });
  });

  it('sends a first schema based on no version, with its names trimmed', () => {
    const draft = apply(small, { type: 'renameWorkout', key: key(5), name: '  Legs  ' });

    const input = toInput(draft, null);

    expect(schemaInputSchema.parse(input)).toEqual(input);
    expect(input?.basedOn).toBeNull();
    expect(input?.workouts[0]?.name).toBe('Legs');
  });

  it('reads a weight written with a decimal point or a decimal comma', () => {
    const withPoint = apply(opened, {
      type: 'setPrescription',
      key: key(121),
      field: 'weightKg',
      text: '17.5',
    });

    expect(toInput(withPoint, 4)?.workouts[0]?.blocks[1]?.lines[0]?.weightKg).toBe(17.5);
    expect(toInput(opened, 4)?.workouts[0]?.blocks[1]?.lines[0]?.weightKg).toBe(12.5);
  });

  it.each([
    ['a schema with no workouts', empty],
    ['a workout with no name', apply(small, { type: 'renameWorkout', key: key(5), name: '   ' })],
    ['a block with no name', apply(small, { type: 'renameBlock', key: key(51), name: '' })],
    ['a workout with no block', apply(small, { type: 'removeBlock', key: key(51) })],
    ['a block with no line', apply(small, { type: 'removeLine', key: key(511) })],
    [
      'a line with a value outside its limits',
      apply(small, { type: 'setPrescription', key: key(511), field: 'sets', text: '11' }),
    ],
    [
      'a weighed line with no weight',
      apply(opened, { type: 'setPrescription', key: key(121), field: 'weightKg', text: '' }),
    ],
    [
      'a name with a control character',
      apply(small, { type: 'renameBlock', key: key(51), name: 'Main\u0007' }),
    ],
  ] as const)('sends nothing for %s', (_, draft) => {
    expect(toInput(draft, 4)).toBeNull();
  });
});

describe('workouts', () => {
  it('adds a workout at the end under the key given, with no name, weekday or block', () => {
    const draft = apply(opened, { type: 'addWorkout', key: key(3) });

    expect(keysOf(draft.workouts)).toEqual([key(1), key(2), key(3)]);
    expect(draft.workouts[2]).toEqual({ key: key(3), name: '', weekdays: [], blocks: [] });
  });

  it('renames a workout as typed and leaves the others alone', () => {
    const draft = apply(opened, { type: 'renameWorkout', key: key(2), name: 'Mobility at home ' });

    expect(draft.workouts.map((workout) => workout.name)).toEqual([
      'Upper body',
      'Mobility at home ',
    ]);
  });

  it('moves a workout up and down, and leaves one at the edge where it is', () => {
    expect(
      keysOf(apply(opened, { type: 'moveWorkout', key: key(2), direction: 'up' }).workouts),
    ).toEqual([key(2), key(1)]);
    expect(
      keysOf(apply(opened, { type: 'moveWorkout', key: key(1), direction: 'down' }).workouts),
    ).toEqual([key(2), key(1)]);
    expect(apply(opened, { type: 'moveWorkout', key: key(1), direction: 'up' })).toEqual(opened);
    expect(apply(opened, { type: 'moveWorkout', key: key(2), direction: 'down' })).toEqual(opened);
  });

  it('removes a workout with its blocks and lines', () => {
    const draft = apply(opened, { type: 'removeWorkout', key: key(1) });

    expect(keysOf(draft.workouts)).toEqual([key(2)]);
  });

  it('can remove every workout, which leaves a draft that is not sent', () => {
    const draft = apply(
      opened,
      { type: 'removeWorkout', key: key(1) },
      { type: 'removeWorkout', key: key(2) },
    );

    expect(draft).toEqual({ workouts: [] });
    expect(toInput(draft, 4)).toBeNull();
  });

  it('toggles a weekday on, kept in weekday order, and off again', () => {
    const on = apply(opened, { type: 'toggleWeekday', key: key(1), weekday: 2 });
    const off = apply(on, { type: 'toggleWeekday', key: key(1), weekday: 1 });

    expect(on.workouts[0]?.weekdays).toEqual([1, 2, 4]);
    expect(off.workouts[0]?.weekdays).toEqual([2, 4]);
    expect(off.workouts[1]?.weekdays).toEqual([]);
  });
});

describe('blocks', () => {
  it('adds a block at the end of its workout under the key given, with no name or line', () => {
    const draft = apply(opened, { type: 'addBlock', workoutKey: key(2), key: key(22) });

    expect(blocksOf(draft, key(2))).toEqual([
      blocksOf(opened, key(2))[0],
      { key: key(22), name: '', lines: [] },
    ]);
    expect(blocksOf(draft, key(1))).toEqual(blocksOf(opened, key(1)));
  });

  it('renames a block', () => {
    const draft = apply(opened, { type: 'renameBlock', key: key(12), name: 'Strength and core' });

    expect(blocksOf(draft, key(1)).map((block) => block.name)).toEqual([
      'Warm-up',
      'Strength and core',
    ]);
  });

  it('moves a block within its workout, and leaves one at the edge where it is', () => {
    expect(
      keysOf(blocksOf(apply(opened, { type: 'moveBlock', key: key(12), direction: 'up' }), key(1))),
    ).toEqual([key(12), key(11)]);
    expect(apply(opened, { type: 'moveBlock', key: key(12), direction: 'down' })).toEqual(opened);
    expect(apply(opened, { type: 'moveBlock', key: key(21), direction: 'up' })).toEqual(opened);
  });

  it('removes a block with its lines', () => {
    const draft = apply(opened, { type: 'removeBlock', key: key(11) });

    expect(keysOf(blocksOf(draft, key(1)))).toEqual([key(12)]);
  });
});

describe('lines', () => {
  it.each([
    ['repetitions', bridgeExercise, { measure: 'repetitions', amount: '10', weightKg: '' }],
    [
      'repetitions with weight',
      squatExercise,
      { measure: 'weighted_repetitions', amount: '10', weightKg: '2' },
    ],
    [
      'seconds',
      { ...bridgeExercise, measure: 'seconds' },
      { measure: 'seconds', amount: '20', weightKg: '' },
    ],
  ] as const)(
    'adds a line of an exercise measured in %s, taking its measure and a first prescription',
    (_, exercise, expected) => {
      const draft = apply(opened, {
        type: 'addLine',
        blockKey: key(21),
        key: key(212),
        exercise,
      });

      expect(linesOf(draft, key(21))).toEqual([
        lineOf(opened, key(211)),
        { key: key(212), exercise, sets: '3', ...expected },
      ]);
      expect(draft.workouts[0]).toEqual(opened.workouts[0]);
    },
  );

  it('adds a line from an item of the library list as the picker has it', () => {
    const item = {
      id: key(105),
      name: 'Side plank',
      measure: 'seconds',
      creatorName: 'Sanne de Vries',
      video: 'none',
      favourite: false,
      archived: false,
    } as const;

    const draft = apply(opened, {
      type: 'addLine',
      blockKey: key(21),
      key: key(212),
      exercise: item,
    });

    expect(lineOf(draft, key(212)).exercise).toEqual({
      id: key(105),
      name: 'Side plank',
      archived: false,
      measure: 'seconds',
    });
    expect(toInput(draft, 4)?.workouts[1]?.blocks[0]?.lines[1]).toEqual({
      key: key(212),
      exerciseId: key(105),
      sets: 3,
      amount: 20,
      weightKg: null,
    });
  });

  it('moves a line within its block, and leaves one at the edge where it is', () => {
    expect(
      keysOf(linesOf(apply(opened, { type: 'moveLine', key: key(122), direction: 'up' }), key(12))),
    ).toEqual([key(122), key(121)]);
    expect(apply(opened, { type: 'moveLine', key: key(122), direction: 'down' })).toEqual(opened);
    expect(apply(opened, { type: 'moveLine', key: key(111), direction: 'up' })).toEqual(opened);
  });

  it('removes a line', () => {
    const draft = apply(opened, { type: 'removeLine', key: key(121) });

    expect(keysOf(linesOf(draft, key(12)))).toEqual([key(122)]);
  });

  it('sets a line’s sets, amount and weight as typed', () => {
    const draft = apply(
      opened,
      { type: 'setPrescription', key: key(121), field: 'sets', text: '4' },
      { type: 'setPrescription', key: key(121), field: 'amount', text: '8' },
      { type: 'setPrescription', key: key(121), field: 'weightKg', text: '15,5' },
    );

    expect(lineOf(draft, key(121))).toMatchObject({ sets: '4', amount: '8', weightKg: '15,5' });
    expect(lineOf(draft, key(122))).toEqual(lineOf(opened, key(122)));
    expect(blocksOf(draft, key(1))[0]).toEqual(blocksOf(opened, key(1))[0]);
    expect(draft.workouts[1]).toEqual(opened.workouts[1]);
    expect(toInput(draft, 4)?.workouts[0]?.blocks[1]?.lines[0]).toEqual({
      key: key(121),
      exerciseId: squatExercise.id,
      sets: 4,
      amount: 8,
      weightKg: 15.5,
    });
  });

  it('keeps a value outside the limits as typed, for the field to show and the save to refuse', () => {
    const draft = apply(opened, {
      type: 'setPrescription',
      key: key(111),
      field: 'amount',
      text: '301',
    });

    expect(lineOf(draft, key(111)).amount).toBe('301');
    expect(toInput(draft, 4)).toBeNull();
  });
});

describe('keys', () => {
  it('keeps the key of every kept line, block and workout through edits around them', () => {
    const draft = apply(
      opened,
      { type: 'addWorkout', key: key(3) },
      { type: 'addBlock', workoutKey: key(3), key: key(31) },
      { type: 'renameWorkout', key: key(3), name: 'Core' },
      { type: 'renameBlock', key: key(31), name: 'Main' },
      { type: 'addLine', blockKey: key(31), key: key(311), exercise: bridgeExercise },
      { type: 'moveWorkout', key: key(3), direction: 'up' },
      { type: 'moveBlock', key: key(12), direction: 'up' },
      { type: 'removeLine', key: key(121) },
      { type: 'setPrescription', key: key(122), field: 'amount', text: '45' },
      { type: 'renameWorkout', key: key(1), name: 'Upper body, week 3' },
    );

    const input = toInput(draft, 4);

    expect(schemaInputSchema.parse(input)).toEqual(input);
    expect(
      input?.workouts.map((workout) => ({
        key: workout.key,
        blocks: workout.blocks.map((block) => [block.key, keysOf(block.lines)]),
      })),
    ).toEqual([
      {
        key: key(1),
        blocks: [
          [key(12), [key(122)]],
          [key(11), [key(111)]],
        ],
      },
      { key: key(3), blocks: [[key(31), [key(311)]]] },
      { key: key(2), blocks: [[key(21), [key(211)]]] },
    ]);
  });

  it('leaves the draft as it is for a key it does not hold', () => {
    const unknown = key(999);

    expect(
      apply(
        opened,
        { type: 'renameWorkout', key: unknown, name: 'Gone' },
        { type: 'toggleWeekday', key: unknown, weekday: 3 },
        { type: 'moveWorkout', key: unknown, direction: 'up' },
        { type: 'moveWorkout', key: unknown, direction: 'down' },
        { type: 'removeWorkout', key: unknown },
        { type: 'addBlock', workoutKey: unknown, key: key(998) },
        { type: 'renameBlock', key: unknown, name: 'Gone' },
        { type: 'moveBlock', key: unknown, direction: 'up' },
        { type: 'moveBlock', key: unknown, direction: 'down' },
        { type: 'removeBlock', key: unknown },
        { type: 'addLine', blockKey: unknown, key: key(997), exercise: bridgeExercise },
        { type: 'moveLine', key: unknown, direction: 'up' },
        { type: 'moveLine', key: unknown, direction: 'down' },
        { type: 'removeLine', key: unknown },
        { type: 'setPrescription', key: unknown, field: 'sets', text: '5' },
      ),
    ).toEqual(opened);
  });
});

describe('open', () => {
  it('replaces the whole draft, as when the newest version is opened in its place', () => {
    const newest = draftOf({ ...view, workouts: view.workouts.slice(1) }, 'nl');

    expect(apply(small, { type: 'open', draft: newest })).toEqual(newest);
  });
});

describe('checkPrescription', () => {
  const plankLine = lineOf(opened, key(122));
  const squatLine = lineOf(opened, key(121));

  it('reads the prescription of a line that fits its measure', () => {
    expect(checkPrescription(squatLine)).toEqual({
      prescription: { sets: 3, amount: 10, weightKg: 12.5 },
      setsWrong: false,
      amountWrong: false,
      weightWrong: false,
    });
    expect(checkPrescription({ ...plankLine, amount: ' 3600 ', weightKg: '5' })).toEqual({
      prescription: { sets: 2, amount: 3600, weightKg: null },
      setsWrong: false,
      amountWrong: false,
      weightWrong: false,
    });
  });

  it.each([
    ['the most sets a line holds', '10', 10],
    ['sets typed with spaces around', ' 4 ', 4],
    ['one set', '1', 1],
  ] as const)('accepts %s', (_, text, sets) => {
    expect(checkPrescription({ ...squatLine, sets: text }).prescription?.sets).toBe(sets);
  });

  it('marks every field of a line whose three fields are wrong', () => {
    expect(checkPrescription({ ...squatLine, sets: '0', amount: '', weightKg: '0,3' })).toEqual({
      prescription: null,
      setsWrong: true,
      amountWrong: true,
      weightWrong: true,
    });
  });

  it.each([
    ['no sets', { sets: '' }, 'setsWrong'],
    ['no set at all', { sets: '0' }, 'setsWrong'],
    ['more sets than a line holds', { sets: '11' }, 'setsWrong'],
    ['sets that are no whole number', { sets: '2.5' }, 'setsWrong'],
    ['no amount', { amount: ' ' }, 'amountWrong'],
    ['more repetitions than a line takes', { amount: '301' }, 'amountWrong'],
    ['an amount that is no whole number', { amount: '10,5' }, 'amountWrong'],
    ['no weight on a weighed line', { weightKg: '' }, 'weightWrong'],
    ['a weight off the half-kilo steps', { weightKg: '12,3' }, 'weightWrong'],
    ['a weight over 500 kg', { weightKg: '500,5' }, 'weightWrong'],
    ['a weight that is no number', { weightKg: 'heavy' }, 'weightWrong'],
  ] as const)('marks %s as wrong', (_, change, wrong) => {
    const checked = checkPrescription({ ...squatLine, ...change });

    expect(checked.prescription).toBeNull();
    expect(checked).toMatchObject({
      setsWrong: wrong === 'setsWrong',
      amountWrong: wrong === 'amountWrong',
      weightWrong: wrong === 'weightWrong',
    });
  });

  it('measures a line by its own measure, not by its exercise’s current one', () => {
    expect(checkPrescription({ ...plankLine, amount: '3600' }).amountWrong).toBe(false);
    expect(checkPrescription({ ...plankLine, amount: '3601' }).amountWrong).toBe(true);
  });
});

describe('schemaDraftReducer', () => {
  it.each<[string, SchemaDraftAction]>([
    ['renameWorkout', { type: 'renameWorkout', key: key(1), name: 'Upper' }],
    ['toggleWeekday', { type: 'toggleWeekday', key: key(1), weekday: 2 }],
    ['moveBlock', { type: 'moveBlock', key: key(12), direction: 'up' }],
    ['removeBlock', { type: 'removeBlock', key: key(11) }],
    ['addLine', { type: 'addLine', blockKey: key(12), key: key(123), exercise: bridgeExercise }],
    ['moveLine', { type: 'moveLine', key: key(122), direction: 'up' }],
    ['setPrescription', { type: 'setPrescription', key: key(121), field: 'sets', text: '5' }],
  ])('leaves the draft it is given as it was on %s', (_, action) => {
    const before = structuredClone(opened);

    schemaDraftReducer(opened, action);

    expect(opened).toEqual(before);
  });
});

/** The line of `schema` under `lineKey`, to change in a copy of a view. */
function viewLineOf(schema: SchemaView, lineKey: string) {
  const line = schema.workouts
    .flatMap((workout) => workout.blocks.flatMap((block) => block.lines))
    .find((item) => item.key === lineKey);
  if (line === undefined) {
    throw new Error(`No line ${lineKey} in the view.`);
  }
  return line;
}

describe('refreshExercises', () => {
  const birdDogExercise: LineExercise = {
    id: key(106),
    name: 'Bird dog',
    archived: false,
    measure: 'repetitions',
  };
  const edited = apply(
    opened,
    { type: 'setPrescription', key: key(121), field: 'amount', text: '12' },
    { type: 'addLine', blockKey: key(21), key: key(212), exercise: catCowExercise },
    { type: 'addLine', blockKey: key(21), key: key(213), exercise: birdDogExercise },
  );

  /**
   * The schema read again after a `conflict`: a colleague renamed the first workout; the squat was
   * since renamed, archived and measured in repetitions; cat-cow is measured in seconds; line 111
   * holds another measure; and key 122 holds another exercise, the plank no longer in the schema.
   */
  const reloaded = structuredClone(view);
  const [firstWorkout] = reloaded.workouts;
  if (firstWorkout === undefined) {
    throw new Error('The view has no workout.');
  }
  firstWorkout.name = 'Upper body, by a colleague';
  Object.assign(viewLineOf(reloaded, key(121)).exercise, {
    name: 'Goblet squat, heels raised',
    archived: true,
    measure: 'repetitions',
  });
  viewLineOf(reloaded, key(111)).measure = 'seconds';
  Object.assign(viewLineOf(reloaded, key(211)).exercise, { measure: 'seconds' });
  Object.assign(viewLineOf(reloaded, key(122)), {
    exerciseId: bridgeExercise.id,
    exercise: bridgeExercise,
  });

  const editedBefore = structuredClone(edited);
  const refreshed = apply(edited, { type: 'refreshExercises', view: reloaded });

  it('leaves the draft it is given as it was', () => {
    expect(edited).toEqual(editedBefore);
  });

  it('gives a kept line its exercise as the library has it now and its measure as the view holds it, and keeps what was typed', () => {
    expect(lineOf(refreshed, key(121))).toEqual({
      ...lineOf(edited, key(121)),
      exercise: {
        id: squatExercise.id,
        name: 'Goblet squat, heels raised',
        archived: true,
        measure: 'repetitions',
      },
      measure: 'weighted_repetitions',
      amount: '12',
    });
    expect(lineOf(refreshed, key(111))).toEqual({
      ...lineOf(edited, key(111)),
      measure: 'seconds',
    });
    expect(lineOf(refreshed, key(211))).toEqual({
      ...lineOf(edited, key(211)),
      exercise: { ...catCowExercise, measure: 'seconds' },
      measure: 'repetitions',
    });
  });

  it('gives an added line whose exercise the view shows that exercise’s current measure, as the save will', () => {
    expect(lineOf(refreshed, key(212))).toEqual({
      ...lineOf(edited, key(212)),
      exercise: { ...catCowExercise, measure: 'seconds' },
      measure: 'seconds',
    });
    expect(toInput(refreshed, 5)?.workouts[1]?.blocks[0]?.lines[1]).toEqual({
      key: key(212),
      exerciseId: catCowExercise.id,
      sets: 3,
      amount: 10,
      weightKg: null,
    });
  });

  it('leaves a line as it is when the view shows nothing of its exercise, also under a key the view gives another exercise', () => {
    expect(lineOf(refreshed, key(213))).toEqual(lineOf(edited, key(213)));
    expect(lineOf(refreshed, key(122))).toEqual(lineOf(edited, key(122)));
  });

  it('leaves the names, weekdays and order of the draft as they are', () => {
    expect(refreshed.workouts.map((workout) => workout.name)).toEqual(['Upper body', 'Mobility']);
    expect(
      refreshed.workouts.map((workout) => [
        workout.key,
        workout.weekdays,
        workout.blocks.map((block) => [block.key, block.name, keysOf(block.lines)]),
      ]),
    ).toEqual(
      edited.workouts.map((workout) => [
        workout.key,
        workout.weekdays,
        workout.blocks.map((block) => [block.key, block.name, keysOf(block.lines)]),
      ]),
    );
  });
});

describe('saveProblems', () => {
  let nextKey = 1000;

  /** A draft of named workouts, blocks and lines that fit, in the numbers given. */
  function sized(workouts: number, blocks: number, lines: number): SchemaDraft {
    const line = (): SchemaDraftLine => ({ ...lineOf(opened, key(111)), key: key(nextKey++) });
    return {
      workouts: Array.from({ length: workouts }, () => ({
        key: key(nextKey++),
        name: 'Workout',
        weekdays: [],
        blocks: Array.from({ length: blocks }, () => ({
          key: key(nextKey++),
          name: 'Block',
          lines: Array.from({ length: lines }, line),
        })),
      })),
    };
  }

  it('finds nothing in a draft that saves', () => {
    expect(saveProblems(opened)).toEqual([]);
    expect(saveProblems(small)).toEqual([]);
  });

  it('names a draft with no workouts', () => {
    expect(saveProblems(empty)).toEqual([{ kind: 'noWorkouts', key: null }]);
  });

  it('names each workout, block and line that keeps the draft from being saved, by its key, in the order of the draft', () => {
    const draft = apply(
      opened,
      { type: 'renameWorkout', key: key(1), name: '   ' },
      { type: 'renameBlock', key: key(12), name: 'Strength\u202E' },
      { type: 'setPrescription', key: key(121), field: 'weightKg', text: '' },
      { type: 'setPrescription', key: key(122), field: 'sets', text: '0' },
      { type: 'renameBlock', key: key(11), name: '' },
      { type: 'removeLine', key: key(111) },
      { type: 'addWorkout', key: key(3) },
      { type: 'renameWorkout', key: key(3), name: 'Core' },
    );

    expect(saveProblems(draft)).toEqual<SaveProblem[]>([
      { kind: 'nameMissing', key: key(1) },
      { kind: 'nameMissing', key: key(11) },
      { kind: 'noLines', key: key(11) },
      { kind: 'nameRefused', key: key(12) },
      { kind: 'prescription', key: key(121) },
      { kind: 'prescription', key: key(122) },
      { kind: 'noBlocks', key: key(3) },
    ]);
    expect(toInput(draft, 4)).toBeNull();
  });

  it('names a workout’s own problems before those of its blocks, and before those of the next workout', () => {
    const [crowded] = sized(1, 11, 1).workouts;
    if (crowded === undefined) {
      throw new Error('No workout was made.');
    }
    const [firstBlock] = crowded.blocks;
    if (firstBlock === undefined) {
      throw new Error('No block was made.');
    }
    const draft = apply(
      { workouts: [crowded] },
      { type: 'renameWorkout', key: crowded.key, name: '' },
      { type: 'renameBlock', key: firstBlock.key, name: ' ' },
      { type: 'addWorkout', key: key(4) },
    );

    expect(saveProblems(draft)).toEqual<SaveProblem[]>([
      { kind: 'nameMissing', key: crowded.key },
      { kind: 'tooMany', limit: 'blocksInWorkout', max: 10, key: crowded.key },
      { kind: 'nameMissing', key: firstBlock.key },
      { kind: 'nameMissing', key: key(4) },
      { kind: 'noBlocks', key: key(4) },
    ]);
  });

  it('names too many lines in the schema before the problems of its workouts', () => {
    const draft = sized(3, 4, 25);
    const second = draft.workouts[1];
    if (second === undefined) {
      throw new Error('No second workout was made.');
    }

    expect(
      saveProblems(apply(draft, { type: 'renameWorkout', key: second.key, name: '' })),
    ).toEqual<SaveProblem[]>([
      { kind: 'tooMany', limit: 'linesInSchema', max: 200, key: null },
      { kind: 'nameMissing', key: second.key },
    ]);
  });

  it.each([
    ['80 letters', 'x'.repeat(80)],
    ['40 characters of two UTF-16 units each', '\u{1F600}'.repeat(40)],
  ])('accepts a name of exactly 80 units: %s', (_, name) => {
    const draft = apply(small, { type: 'renameBlock', key: key(51), name });

    expect(saveProblems(draft)).toEqual([]);
    expect(toInput(draft, null)).not.toBeNull();
  });

  it('names a name over 80 units as refused', () => {
    const draft = apply(small, { type: 'renameBlock', key: key(51), name: 'x'.repeat(81) });

    expect(saveProblems(draft)).toEqual([{ kind: 'nameRefused', key: key(51) }]);
  });

  it.each([
    ['workouts', () => sized(15, 1, 1), 'workouts', 14, 'none'],
    ['blocks in a workout', () => sized(1, 11, 1), 'blocksInWorkout', 10, 'workout'],
    ['lines in a block', () => sized(1, 1, 31), 'linesInBlock', 30, 'block'],
    ['lines in a workout', () => sized(1, 4, 26), 'linesInWorkout', 100, 'workout'],
    ['lines in the schema', () => sized(3, 4, 25), 'linesInSchema', 200, 'none'],
  ] as const)('names too many %s, as the shared schema refuses them', (_, make, limit, max, of) => {
    // The workout over its limit comes second, after one that fits, so its key is the one named.
    const draft = { workouts: [...small.workouts, ...make().workouts] };
    const workout = draft.workouts[1];
    const about = { none: null, workout: workout?.key, block: workout?.blocks[0]?.key }[of];

    expect(saveProblems(draft)).toEqual([{ kind: 'tooMany', limit, max, key: about }]);
    expect(toInput(draft, null)).toBeNull();
  });

  it.each([
    ['workouts', () => sized(14, 1, 1)],
    ['blocks in a workout', () => sized(1, 10, 1)],
    ['lines in a block', () => sized(1, 1, 30)],
    ['lines in a workout and in the schema', () => sized(2, 4, 25)],
  ])('finds nothing at the most %s the shared schema takes', (_, make) => {
    const draft = make();

    expect(saveProblems(draft)).toEqual([]);
    expect(toInput(draft, null)).not.toBeNull();
  });
});
