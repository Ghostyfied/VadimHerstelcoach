import { randomUUID } from 'node:crypto';
import type { Measure, SchemaDocument, SchemaInput } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors.ts';
import { exerciseCount, settleLines } from './client-schema.rules.ts';

type InputLine = SchemaInput['workouts'][number]['blocks'][number]['lines'][number];
type DocumentLine = SchemaDocument['workouts'][number]['blocks'][number]['lines'][number];
type Exercises = Map<string, { measure: Measure; archived: boolean }>;

function inputLine(fields: Partial<InputLine> = {}): InputLine {
  return {
    key: randomUUID(),
    exerciseId: randomUUID(),
    sets: 3,
    amount: 10,
    weightKg: null,
    ...fields,
  };
}

/** A schema input of one workout with one block holding `lines`. */
function inputOf(...lines: InputLine[]): SchemaInput {
  return {
    basedOn: null,
    workouts: [
      {
        key: randomUUID(),
        name: 'Maandag',
        weekdays: [1],
        blocks: [{ key: randomUUID(), name: 'Kracht', lines }],
      },
    ],
  };
}

/** A stored version of one workout with one block holding `lines`. */
function documentOf(...lines: DocumentLine[]): SchemaDocument {
  return {
    workouts: [
      {
        key: randomUUID(),
        name: 'Maandag',
        weekdays: [1],
        blocks: [{ key: randomUUID(), name: 'Kracht', lines }],
      },
    ],
  };
}

/** The settled lines, in order. */
function linesOf(document: SchemaDocument): DocumentLine[] {
  return document.workouts.flatMap((workout) => workout.blocks.flatMap((block) => block.lines));
}

function exercisesOf(...entries: [string, Measure, boolean?][]): Exercises {
  return new Map(entries.map(([id, measure, archived = false]) => [id, { measure, archived }]));
}

describe('settleLines', () => {
  it('settles the first schema, with no newest version, taking each measure from the library', () => {
    const squat = inputLine();
    const plank = inputLine({ amount: 45 });
    const lunge = inputLine({ amount: 8, weightKg: 12.5 });
    const input = inputOf(squat, plank, lunge);

    const settled = settleLines(
      input,
      null,
      exercisesOf(
        [squat.exerciseId, 'repetitions'],
        [plank.exerciseId, 'seconds'],
        [lunge.exerciseId, 'weighted_repetitions'],
      ),
    );

    expect(settled).toEqual({
      workouts: [
        {
          ...input.workouts[0],
          blocks: [
            {
              ...input.workouts[0]?.blocks[0],
              lines: [
                { ...squat, measure: 'repetitions' },
                { ...plank, measure: 'seconds' },
                { ...lunge, measure: 'weighted_repetitions' },
              ],
            },
          ],
        },
      ],
    });
  });

  it('builds the document from the known fields only, without basedOn', () => {
    const line = inputLine();
    const input = inputOf({ ...line, extra: 'x' } as InputLine);
    (input.workouts[0] as Record<string, unknown>).extra = 'x';
    const settled = settleLines(
      { ...input, basedOn: 4 },
      null,
      exercisesOf([line.exerciseId, 'repetitions']),
    );

    expect(Object.keys(settled)).toEqual(['workouts']);
    expect(Object.keys(settled.workouts[0] ?? {}).sort()).toEqual([
      'blocks',
      'key',
      'name',
      'weekdays',
    ]);
    expect(linesOf(settled)).toEqual([{ ...line, measure: 'repetitions' }]);
  });

  describe('a kept line — the newest version has its key with the same exercise', () => {
    it('keeps the measure it was saved with when the library now gives another', () => {
      const line = inputLine({ amount: 1200 });
      const newest = documentOf({ ...line, amount: 60, measure: 'seconds' });

      const settled = settleLines(
        inputOf(line),
        newest,
        exercisesOf([line.exerciseId, 'repetitions']),
      );

      expect(linesOf(settled)).toEqual([{ ...line, measure: 'seconds' }]);
    });

    it('stays when its exercise has been archived since', () => {
      const line = inputLine();
      const newest = documentOf({ ...line, measure: 'repetitions' });

      const settled = settleLines(
        inputOf(line),
        newest,
        exercisesOf([line.exerciseId, 'repetitions', true]),
      );

      expect(linesOf(settled)).toEqual([{ ...line, measure: 'repetitions' }]);
    });

    it('is not looked up in the library at all', () => {
      const line = inputLine({ amount: 6, weightKg: 20 });
      const newest = documentOf({ ...line, measure: 'weighted_repetitions' });

      const settled = settleLines(inputOf(line), newest, new Map());

      expect(linesOf(settled)).toEqual([{ ...line, measure: 'weighted_repetitions' }]);
    });

    it('keeps the line found anywhere in the newest version, by its key', () => {
      const moved = inputLine({ amount: 30 });
      const added = inputLine();
      const newest: SchemaDocument = {
        workouts: [
          ...documentOf({ ...inputLine(), measure: 'repetitions' }).workouts,
          ...documentOf({ ...moved, amount: 20, measure: 'seconds' }).workouts,
        ],
      };

      const settled = settleLines(
        inputOf(added, moved),
        newest,
        exercisesOf([added.exerciseId, 'repetitions'], [moved.exerciseId, 'repetitions']),
      );

      expect(linesOf(settled)).toEqual([
        { ...added, measure: 'repetitions' },
        { ...moved, measure: 'seconds' },
      ]);
    });
  });

  describe('an added line', () => {
    it('is a line whose key the newest version has with another exercise', () => {
      const line = inputLine({ amount: 90 });
      const newest = documentOf({
        ...line,
        exerciseId: randomUUID(),
        measure: 'repetitions',
      });

      const settled = settleLines(inputOf(line), newest, exercisesOf([line.exerciseId, 'seconds']));

      expect(linesOf(settled)).toEqual([{ ...line, measure: 'seconds' }]);
    });

    it('is a line whose exercise the newest version has under another key', () => {
      const line = inputLine();
      const newest = documentOf({ ...line, key: randomUUID(), measure: 'seconds' });

      const settled = settleLines(
        inputOf(line),
        newest,
        exercisesOf([line.exerciseId, 'repetitions']),
      );

      expect(linesOf(settled)).toEqual([{ ...line, measure: 'repetitions' }]);
    });

    it('answers not found for an exercise that is not in the library', () => {
      const known = inputLine();
      const unknown = inputLine();

      expect(() =>
        settleLines(inputOf(known, unknown), null, exercisesOf([known.exerciseId, 'repetitions'])),
      ).toThrow(NotFoundError);
    });

    it('answers not found when the key is kept but the exercise is another one not in the library', () => {
      const line = inputLine();
      const newest = documentOf({ ...line, exerciseId: randomUUID(), measure: 'repetitions' });

      expect(() => settleLines(inputOf(line), newest, new Map())).toThrow(NotFoundError);
    });

    it('answers conflict for an archived exercise', () => {
      const line = inputLine();

      expect(() =>
        settleLines(inputOf(line), null, exercisesOf([line.exerciseId, 'repetitions', true])),
      ).toThrow(ConflictError);
    });

    it('answers conflict for an archived exercise put on a kept key in place of another', () => {
      const line = inputLine();
      const newest = documentOf({ ...line, exerciseId: randomUUID(), measure: 'repetitions' });

      expect(() =>
        settleLines(inputOf(line), newest, exercisesOf([line.exerciseId, 'repetitions', true])),
      ).toThrow(ConflictError);
    });
  });

  describe('the amount, within its measure’s range', () => {
    it.each<[Measure, number, number | null]>([
      ['repetitions', 1, null],
      ['repetitions', 300, null],
      ['weighted_repetitions', 1, 10],
      ['weighted_repetitions', 300, 10],
      ['seconds', 1, null],
      ['seconds', 3600, null],
    ])('accepts a %s line of %i', (measure, amount, weightKg) => {
      const line = inputLine({ amount, weightKg });

      const settled = settleLines(inputOf(line), null, exercisesOf([line.exerciseId, measure]));

      expect(linesOf(settled)).toEqual([{ ...line, measure }]);
    });

    it.each<[Measure, number, number | null]>([
      ['repetitions', 0, null],
      ['repetitions', 301, null],
      ['weighted_repetitions', 0, 10],
      ['weighted_repetitions', 301, 10],
      ['seconds', 0, null],
      ['seconds', 3601, null],
      ['seconds', Number.NaN, null],
    ])('refuses a %s line of %d', (measure, amount, weightKg) => {
      const line = inputLine({ amount, weightKg });

      expect(() =>
        settleLines(inputOf(line), null, exercisesOf([line.exerciseId, measure])),
      ).toThrow(InvalidInputError);
    });

    it('refuses a kept line’s amount by the measure it was saved with, not the library’s', () => {
      const line = inputLine({ amount: 301 });
      const newest = documentOf({ ...line, amount: 10, measure: 'repetitions' });

      expect(() =>
        settleLines(inputOf(line), newest, exercisesOf([line.exerciseId, 'seconds'])),
      ).toThrow(InvalidInputError);
    });
  });

  describe('the weight', () => {
    it('accepts a weight of 0 kg on a weighted_repetitions line', () => {
      const line = inputLine({ weightKg: 0 });

      const settled = settleLines(
        inputOf(line),
        null,
        exercisesOf([line.exerciseId, 'weighted_repetitions']),
      );

      expect(linesOf(settled)).toEqual([{ ...line, measure: 'weighted_repetitions' }]);
    });

    it.each<[string, unknown]>([
      ['no weight', null],
      ['a weight left out', undefined],
      ['a weight that is not a number', Number.NaN],
      ['a weight as a text', '12.5'],
    ])('refuses a weighted_repetitions line with %s', (_case, weightKg) => {
      const line = { ...inputLine(), weightKg } as unknown as InputLine;

      expect(() =>
        settleLines(inputOf(line), null, exercisesOf([line.exerciseId, 'weighted_repetitions'])),
      ).toThrow(InvalidInputError);
    });

    it('refuses a repetitions line with a weight left out rather than null', () => {
      const line = { ...inputLine(), weightKg: undefined } as unknown as InputLine;

      expect(() =>
        settleLines(inputOf(line), null, exercisesOf([line.exerciseId, 'repetitions'])),
      ).toThrow(InvalidInputError);
    });

    it('checks the exercise before the prescription: an unknown exercise with an amount of 0 is not found', () => {
      const line = inputLine({ amount: 0 });

      expect(() => settleLines(inputOf(line), null, exercisesOf())).toThrow(NotFoundError);
    });

    it.each<[Measure, number]>([
      ['repetitions', 10],
      ['repetitions', 0],
      ['seconds', 5],
    ])('refuses a weight on a %s line (%i kg)', (measure, weightKg) => {
      const line = inputLine({ weightKg });

      expect(() =>
        settleLines(inputOf(line), null, exercisesOf([line.exerciseId, measure])),
      ).toThrow(InvalidInputError);
    });

    it('requires a weight on a kept weighted_repetitions line whose exercise the library now measures in repetitions', () => {
      const line = inputLine({ weightKg: null });
      const newest = documentOf({ ...line, weightKg: 15, measure: 'weighted_repetitions' });

      expect(() =>
        settleLines(inputOf(line), newest, exercisesOf([line.exerciseId, 'repetitions'])),
      ).toThrow(InvalidInputError);
    });
  });

  describe('a key used twice in the document', () => {
    it('refuses two lines with one key', () => {
      const first = inputLine();
      const second = inputLine({ key: first.key });

      expect(() =>
        settleLines(
          inputOf(first, second),
          null,
          exercisesOf([first.exerciseId, 'repetitions'], [second.exerciseId, 'repetitions']),
        ),
      ).toThrow(InvalidInputError);
    });

    it('refuses a line with its block’s key', () => {
      const line = inputLine();
      const input = inputOf(line);
      const block = input.workouts[0]?.blocks[0];
      if (block === undefined) {
        throw new Error('The input has a block.');
      }
      block.key = line.key;

      expect(() => settleLines(input, null, exercisesOf([line.exerciseId, 'repetitions']))).toThrow(
        InvalidInputError,
      );
    });

    it('refuses two workouts with one key', () => {
      const first = inputLine();
      const second = inputLine();
      const input = inputOf(first);
      const other = inputOf(second).workouts[0];
      if (other === undefined || input.workouts[0] === undefined) {
        throw new Error('Each input has a workout.');
      }
      input.workouts.push({ ...other, key: input.workouts[0].key });

      expect(() =>
        settleLines(
          input,
          null,
          exercisesOf([first.exerciseId, 'repetitions'], [second.exerciseId, 'repetitions']),
        ),
      ).toThrow(InvalidInputError);
    });

    it('refuses a repeated key before it looks up any exercise', () => {
      const first = inputLine();
      const second = inputLine({ key: first.key });

      expect(() => settleLines(inputOf(first, second), null, new Map())).toThrow(InvalidInputError);
    });
  });
});

describe('exerciseCount', () => {
  it('counts the lines of all of a workout’s blocks', () => {
    const line = (): DocumentLine => ({ ...inputLine(), measure: 'repetitions' });
    const workout = documentOf(line(), line()).workouts[0];
    if (workout === undefined) {
      throw new Error('The document has a workout.');
    }
    workout.blocks.push({ key: randomUUID(), name: 'Rek', lines: [line(), line(), line()] });

    expect(exerciseCount(workout)).toBe(5);
  });
});
