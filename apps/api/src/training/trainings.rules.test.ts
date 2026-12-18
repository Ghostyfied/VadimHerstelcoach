import { randomUUID } from 'node:crypto';
import type { Measure, SchemaDocument, TrainingEdit, TrainingInput } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { AppError, InvalidInputError, NotFoundError } from '../errors.ts';
import type { LocalDay } from './today.rules.ts';
import {
  applyEdit,
  buildTraining,
  type ExerciseNames,
  type StoredTraining,
} from './trainings.rules.ts';

type Workout = SchemaDocument['workouts'][number];
type DocumentLine = Workout['blocks'][number]['lines'][number];
type PerformedLine = TrainingInput['lines'][number];
type PerformedSet = PerformedLine['sets'][number];

function documentLine(
  measure: Measure,
  sets: number,
  amount: number,
  weightKg: number | null,
): DocumentLine {
  return { key: randomUUID(), exerciseId: randomUUID(), measure, sets, amount, weightKg };
}

const squat = documentLine('repetitions', 3, 10, null);
const lunge = documentLine('weighted_repetitions', 2, 8, 12.5);
const plank = documentLine('seconds', 2, 45, null);
const bridge = documentLine('repetitions', 1, 15, null);

const monday: Workout = {
  key: randomUUID(),
  name: 'Maandag',
  weekdays: [1],
  blocks: [
    { key: randomUUID(), name: 'Kracht', lines: [squat, lunge] },
    { key: randomUUID(), name: 'Core', lines: [plank] },
  ],
};

const friday: Workout = {
  key: randomUUID(),
  name: 'Vrijdag',
  weekdays: [5],
  blocks: [{ key: randomUUID(), name: 'Rug', lines: [bridge] }],
};

const document: SchemaDocument = { workouts: [monday, friday] };

const names: ExerciseNames = new Map([
  [squat.exerciseId, { name: 'Squat' }],
  [lunge.exerciseId, { name: 'Lunge met dumbbells' }],
  [plank.exerciseId, { name: 'Plank' }],
  [bridge.exerciseId, { name: 'Brug' }],
]);

/** Past midnight in Amsterdam, still the day before in UTC. */
const now = new Date('2026-12-16T23:30:00.000Z');
const today: LocalDay = { date: '2026-12-17', weekday: 4 };

/** Every line of `workout` sent with each set done as prescribed, nothing else reported. */
function asPrescribedInput(workout: Workout = monday): TrainingInput {
  return {
    requestId: randomUUID(),
    versionNumber: 3,
    workoutKey: workout.key,
    note: null,
    lines: workout.blocks
      .flatMap((block) => block.lines)
      .map((line) => ({
        lineKey: line.key,
        effort: null,
        pain: null,
        sets: Array.from({ length: line.sets }, () => ({
          amount: line.amount,
          weightKg: line.weightKg,
          done: true,
        })),
      })),
  };
}

/** `input` with the line of `lineKey` changed by `change`. */
function withLine<T extends { lines: PerformedLine[] }>(
  input: T,
  lineKey: string,
  change: (line: PerformedLine) => PerformedLine,
): T {
  return {
    ...input,
    lines: input.lines.map((line) => (line.lineKey === lineKey ? change(line) : line)),
  };
}

/** `input` with set `index` of the line of `lineKey` replaced by `set`. */
function withSet<T extends { lines: PerformedLine[] }>(
  input: T,
  lineKey: string,
  index: number,
  set: PerformedSet,
): T {
  return withLine(input, lineKey, (line) => ({
    ...line,
    sets: line.sets.map((each, at) => (at === index ? set : each)),
  }));
}

function build(input: TrainingInput, workoutKey = monday.key) {
  return buildTraining(document, workoutKey, input, names, today, now);
}

/** The sets stored for the line of `lineKey`. */
function setsOf(training: ReturnType<typeof build>, lineKey: string) {
  return training.lines.find((line) => line.lineKey === lineKey)?.sets;
}

function prescribedSets(count: number, amount: number, weightKg: number | null) {
  return Array.from({ length: count }, (_, index) => ({
    position: index + 1,
    amount,
    weightKg,
    done: true,
    asPrescribed: true,
  }));
}

describe('buildTraining', () => {
  describe('an untouched training', () => {
    it('stores the workout’s name, each exercise’s name now, each line’s measure and prescription, and every set as prescribed', () => {
      const input = asPrescribedInput();

      expect(build(input)).toEqual({
        requestId: input.requestId,
        workoutKey: monday.key,
        workoutName: 'Maandag',
        loggedAt: now,
        loggedOn: '2026-12-17',
        note: null,
        lines: [
          {
            position: 1,
            lineKey: squat.key,
            exerciseId: squat.exerciseId,
            exerciseName: 'Squat',
            measure: 'repetitions',
            prescribedSets: 3,
            prescribedAmount: 10,
            prescribedWeightKg: null,
            effort: null,
            pain: null,
            sets: prescribedSets(3, 10, null),
          },
          {
            position: 2,
            lineKey: lunge.key,
            exerciseId: lunge.exerciseId,
            exerciseName: 'Lunge met dumbbells',
            measure: 'weighted_repetitions',
            prescribedSets: 2,
            prescribedAmount: 8,
            prescribedWeightKg: 12.5,
            effort: null,
            pain: null,
            sets: prescribedSets(2, 8, 12.5),
          },
          {
            position: 3,
            lineKey: plank.key,
            exerciseId: plank.exerciseId,
            exerciseName: 'Plank',
            measure: 'seconds',
            prescribedSets: 2,
            prescribedAmount: 45,
            prescribedWeightKg: null,
            effort: null,
            pain: null,
            sets: prescribedSets(2, 45, null),
          },
        ],
      });
    });

    it('dates the training by the day it is given, not by the UTC date of now', () => {
      const training = build(asPrescribedInput());

      expect(training.loggedOn).toBe('2026-12-17');
      expect(now.toISOString().slice(0, 10)).toBe('2026-12-16');
    });

    it('stores the lines in the workout’s order whatever order they are sent in', () => {
      const input = asPrescribedInput();

      const training = build({ ...input, lines: [...input.lines].reverse() });

      expect(training.lines.map((line) => [line.position, line.lineKey])).toEqual([
        [1, squat.key],
        [2, lunge.key],
        [3, plank.key],
      ]);
    });

    it('is built against the workout of the key it is given', () => {
      const training = build(asPrescribedInput(friday), friday.key);

      expect(training.workoutName).toBe('Vrijdag');
      expect(training.lines).toEqual([
        expect.objectContaining({
          lineKey: bridge.key,
          exerciseName: 'Brug',
          prescribedAmount: 15,
        }),
      ]);
    });

    it('takes the prescription from the version it is built against, not from what is sent', () => {
      const workout: Workout = {
        ...friday,
        blocks: [{ key: randomUUID(), name: 'Rug', lines: [{ ...bridge, amount: 12 }] }],
      };

      const training = buildTraining(
        { workouts: [workout] },
        workout.key,
        asPrescribedInput(friday),
        names,
        today,
        now,
      );

      expect(training.lines[0]).toMatchObject({ prescribedAmount: 12 });
      expect(training.lines[0]?.sets).toEqual([
        { position: 1, amount: 15, weightKg: null, done: true, asPrescribed: false },
      ]);
    });
  });

  describe('a done set', () => {
    it('is stored with the amount the client entered, and not as prescribed', () => {
      const input = withSet(asPrescribedInput(), squat.key, 1, {
        amount: 8,
        weightKg: null,
        done: true,
      });

      expect(setsOf(build(input), squat.key)).toEqual([
        { position: 1, amount: 10, weightKg: null, done: true, asPrescribed: true },
        { position: 2, amount: 8, weightKg: null, done: true, asPrescribed: false },
        { position: 3, amount: 10, weightKg: null, done: true, asPrescribed: true },
      ]);
    });

    it('is stored with the weight the client entered, and not as prescribed', () => {
      const input = withSet(asPrescribedInput(), lunge.key, 0, {
        amount: 8,
        weightKg: 15,
        done: true,
      });

      expect(setsOf(build(input), lunge.key)).toEqual([
        { position: 1, amount: 8, weightKg: 15, done: true, asPrescribed: false },
        { position: 2, amount: 8, weightKg: 12.5, done: true, asPrescribed: true },
      ]);
    });

    it.each<[string, string, number]>([
      ['repetitions', squat.key, 300],
      ['weighted_repetitions', lunge.key, 300],
      ['seconds', plank.key, 3600],
    ])('accepts the largest amount of a %s line', (_measure, lineKey, amount) => {
      const weightKg = lineKey === lunge.key ? 12.5 : null;
      const input = withSet(asPrescribedInput(), lineKey, 0, { amount, weightKg, done: true });

      expect(setsOf(build(input), lineKey)?.[0]).toEqual({
        position: 1,
        amount,
        weightKg,
        done: true,
        asPrescribed: false,
      });
    });

    it.each<[string, string, number | null, number | null]>([
      ['repetitions line above 300', squat.key, 301, null],
      ['weighted_repetitions line above 300', lunge.key, 301, 12.5],
      ['seconds line of 0', plank.key, 0, null],
      ['repetitions line with no amount', squat.key, null, null],
      ['seconds line with no amount', plank.key, null, null],
    ])('refuses a %s', (_case, lineKey, amount, weightKg) => {
      const input = withSet(asPrescribedInput(), lineKey, 0, { amount, weightKg, done: true });

      expect(() => build(input)).toThrow(InvalidInputError);
    });

    it('refuses a weighted_repetitions set with no weight', () => {
      const input = withSet(asPrescribedInput(), lunge.key, 0, {
        amount: 8,
        weightKg: null,
        done: true,
      });

      expect(() => build(input)).toThrow(InvalidInputError);
    });

    it.each<[string, string, number]>([
      ['seconds', plank.key, 45],
      ['repetitions', squat.key, 10],
    ])('refuses a weight on a %s line', (_measure, lineKey, amount) => {
      const input = withSet(asPrescribedInput(), lineKey, 0, { amount, weightKg: 5, done: true });

      expect(() => build(input)).toThrow(InvalidInputError);
    });

    it('refuses a weight of 0 kg on a seconds line', () => {
      const input = withSet(asPrescribedInput(), plank.key, 0, {
        amount: 45,
        weightKg: 0,
        done: true,
      });

      expect(() => build(input)).toThrow(InvalidInputError);
    });
  });

  describe('a set that is not done', () => {
    it('is stored with no amount and no weight when the client entered none', () => {
      const input = withSet(asPrescribedInput(), lunge.key, 1, {
        amount: null,
        weightKg: null,
        done: false,
      });

      expect(setsOf(build(input), lunge.key)?.[1]).toEqual({
        position: 2,
        amount: null,
        weightKg: null,
        done: false,
        asPrescribed: false,
      });
    });

    it.each<[string, string, number | null, number | null]>([
      ['an amount on a repetitions line', squat.key, 4, null],
      ['an amount and a weight on a weighted_repetitions line', lunge.key, 3, 10],
      ['only an amount on a weighted_repetitions line', lunge.key, 3, null],
      ['only a weight on a weighted_repetitions line', lunge.key, null, 10],
      ['the largest amount of a seconds line', plank.key, 3600, null],
    ])('is stored with %s the client entered', (_case, lineKey, amount, weightKg) => {
      const input = withSet(asPrescribedInput(), lineKey, 0, { amount, weightKg, done: false });

      expect(setsOf(build(input), lineKey)?.[0]).toEqual({
        position: 1,
        amount,
        weightKg,
        done: false,
        asPrescribed: false,
      });
    });

    it('is not as prescribed even with the prescribed values', () => {
      const input = withSet(asPrescribedInput(), lunge.key, 0, {
        amount: 8,
        weightKg: 12.5,
        done: false,
      });

      expect(setsOf(build(input), lunge.key)?.[0]).toMatchObject({ asPrescribed: false });
    });

    it.each<[string, string, number | null, number | null]>([
      ['a weight on a seconds line', plank.key, null, 5],
      ['a weight and an amount on a seconds line', plank.key, 30, 5],
      ['a weight on a repetitions line', squat.key, null, 5],
      ['an amount above 300 on a repetitions line', squat.key, 301, null],
      ['an amount above 300 on a weighted_repetitions line', lunge.key, 301, null],
      ['an amount of 0 on a seconds line', plank.key, 0, null],
    ])('refuses %s', (_case, lineKey, amount, weightKg) => {
      const input = withSet(asPrescribedInput(), lineKey, 0, { amount, weightKg, done: false });

      expect(() => build(input)).toThrow(InvalidInputError);
    });
  });

  describe('effort, pain and the note', () => {
    it('are kept as sent', () => {
      const note = 'Knie deed pijn\nna de tweede set';
      const input = withLine({ ...asPrescribedInput(), note }, lunge.key, (line) => ({
        ...line,
        effort: 0,
        pain: 'more',
      }));

      const training = build(input);

      expect(training.note).toBe(note);
      expect(training.lines.map((line) => [line.effort, line.pain])).toEqual([
        [null, null],
        [0, 'more'],
        [null, null],
      ]);
    });

    it('stores an empty note as no note', () => {
      expect(build({ ...asPrescribedInput(), note: '' }).note).toBeNull();
    });
  });

  describe('the lines sent', () => {
    it('answers not found for an unknown workout key', () => {
      expect(() => build(asPrescribedInput(), randomUUID())).toThrow(NotFoundError);
    });

    it('answers not found for an extra line not in the workout', () => {
      const input = asPrescribedInput();
      const extra = { ...input.lines[0], lineKey: randomUUID() } as PerformedLine;

      expect(() => build({ ...input, lines: [...input.lines, extra] })).toThrow(NotFoundError);
    });

    it('answers not found for a line of another workout of the version', () => {
      const input = asPrescribedInput();
      const [other] = asPrescribedInput(friday).lines as [PerformedLine];

      expect(() => build({ ...input, lines: [...input.lines, other] })).toThrow(NotFoundError);
    });

    it('refuses a training with a line of the workout missing', () => {
      const input = asPrescribedInput();

      expect(() =>
        build({ ...input, lines: input.lines.filter((line) => line.lineKey !== lunge.key) }),
      ).toThrow(InvalidInputError);
    });

    it('refuses a line sent twice', () => {
      const input = asPrescribedInput();
      const [first] = input.lines as [PerformedLine];

      expect(() => build({ ...input, lines: [...input.lines, first] })).toThrow(InvalidInputError);
    });

    it.each([
      ['fewer', 2],
      ['more', 4],
    ])('refuses a line with %s sets than the workout prescribes', (_case, count) => {
      const input = withLine(asPrescribedInput(), squat.key, (line) => ({
        ...line,
        sets: Array.from({ length: count }, () => ({ amount: 10, weightKg: null, done: true })),
      }));

      expect(() => build(input)).toThrow(InvalidInputError);
    });

    it('is a server fault, not an answer to the client, when an exercise’s name is not given', () => {
      const withoutPlank = new Map([...names].filter(([id]) => id !== plank.exerciseId));

      let thrown: unknown;
      try {
        buildTraining(document, monday.key, asPrescribedInput(), withoutPlank, today, now);
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(Error);
      expect(thrown).not.toBeInstanceOf(AppError);
    });
  });
});

/** A stored training of `monday`: one changed squat set, one squat set not done, effort and pain on the lunge. */
function storedTraining(): StoredTraining {
  return {
    note: 'Zwaar vandaag',
    lines: [
      {
        lineKey: squat.key,
        measure: 'repetitions',
        effort: null,
        pain: null,
        sets: [
          { amount: 10, weightKg: null, done: true, asPrescribed: true },
          { amount: 8, weightKg: null, done: true, asPrescribed: false },
          { amount: null, weightKg: null, done: false, asPrescribed: false },
        ],
      },
      {
        lineKey: lunge.key,
        measure: 'weighted_repetitions',
        effort: 6,
        pain: 'same',
        sets: [
          { amount: 8, weightKg: 12.5, done: true, asPrescribed: true },
          { amount: 8, weightKg: 12.5, done: true, asPrescribed: true },
        ],
      },
      {
        lineKey: plank.key,
        measure: 'seconds',
        effort: null,
        pain: null,
        sets: [
          { amount: 45, weightKg: null, done: true, asPrescribed: true },
          { amount: 45, weightKg: null, done: true, asPrescribed: true },
        ],
      },
    ],
  };
}

/** The edit that sends `stored` back unchanged. */
function untouchedEdit(stored: StoredTraining = storedTraining()): TrainingEdit {
  return {
    basedOnEditedAt: null,
    note: stored.note,
    lines: stored.lines.map((line) => ({
      lineKey: line.lineKey,
      effort: line.effort,
      pain: line.pain,
      sets: line.sets.map(({ amount, weightKg, done }) => ({ amount, weightKg, done })),
    })),
  };
}

const editedAt = new Date('2026-12-18T08:15:00.000Z');

describe('applyEdit', () => {
  it('returns null for an untouched training', () => {
    expect(applyEdit(storedTraining(), untouchedEdit(), editedAt)).toBeNull();
  });

  it('returns null for an untouched training sent with its lines in another order', () => {
    const edit = untouchedEdit();

    expect(
      applyEdit(storedTraining(), { ...edit, lines: [...edit.lines].reverse() }, editedAt),
    ).toBeNull();
  });

  describe('a changed set', () => {
    it('is stored with its new amount and loses as prescribed; the other sets are left alone', () => {
      const edit = withSet(untouchedEdit(), plank.key, 1, {
        amount: 30,
        weightKg: null,
        done: true,
      });

      expect(applyEdit(storedTraining(), edit, editedAt)).toEqual({
        editedAt,
        note: 'Zwaar vandaag',
        lines: [],
        sets: [
          {
            lineKey: plank.key,
            position: 2,
            amount: 30,
            weightKg: null,
            done: true,
            asPrescribed: false,
          },
        ],
      });
    });

    it('loses as prescribed when only its weight changed', () => {
      const edit = withSet(untouchedEdit(), lunge.key, 0, {
        amount: 8,
        weightKg: 10,
        done: true,
      });

      expect(applyEdit(storedTraining(), edit, editedAt)?.sets).toEqual([
        {
          lineKey: lunge.key,
          position: 1,
          amount: 8,
          weightKg: 10,
          done: true,
          asPrescribed: false,
        },
      ]);
    });

    it('does not gain as prescribed when changed back to the prescribed values', () => {
      const edit = withSet(untouchedEdit(), squat.key, 1, {
        amount: 10,
        weightKg: null,
        done: true,
      });

      expect(applyEdit(storedTraining(), edit, editedAt)?.sets).toEqual([
        {
          lineKey: squat.key,
          position: 2,
          amount: 10,
          weightKg: null,
          done: true,
          asPrescribed: false,
        },
      ]);
    });
  });

  describe('edits that toggle done', () => {
    it('a done set marked not done, its values cleared, loses as prescribed', () => {
      const edit = withSet(untouchedEdit(), lunge.key, 1, {
        amount: null,
        weightKg: null,
        done: false,
      });

      expect(applyEdit(storedTraining(), edit, editedAt)?.sets).toEqual([
        {
          lineKey: lunge.key,
          position: 2,
          amount: null,
          weightKg: null,
          done: false,
          asPrescribed: false,
        },
      ]);
    });

    it('a done set marked not done, its values kept, loses as prescribed', () => {
      const edit = withSet(untouchedEdit(), lunge.key, 1, {
        amount: 8,
        weightKg: 12.5,
        done: false,
      });

      expect(applyEdit(storedTraining(), edit, editedAt)?.sets).toEqual([
        {
          lineKey: lunge.key,
          position: 2,
          amount: 8,
          weightKg: 12.5,
          done: false,
          asPrescribed: false,
        },
      ]);
    });

    it('a set not done marked done with the prescribed values does not gain as prescribed', () => {
      const edit = withSet(untouchedEdit(), squat.key, 2, {
        amount: 10,
        weightKg: null,
        done: true,
      });

      expect(applyEdit(storedTraining(), edit, editedAt)?.sets).toEqual([
        {
          lineKey: squat.key,
          position: 3,
          amount: 10,
          weightKg: null,
          done: true,
          asPrescribed: false,
        },
      ]);
    });

    it('a set not done marked done needs an amount', () => {
      const edit = withSet(untouchedEdit(), squat.key, 2, {
        amount: null,
        weightKg: null,
        done: true,
      });

      expect(() => applyEdit(storedTraining(), edit, editedAt)).toThrow(InvalidInputError);
    });
  });

  describe('effort, pain and the note', () => {
    it('stores a line whose effort or pain changed, cleared to null included', () => {
      const edit = withLine(
        withLine(untouchedEdit(), lunge.key, (line) => ({ ...line, effort: null, pain: 'less' })),
        plank.key,
        (line) => ({ ...line, effort: 0 }),
      );

      expect(applyEdit(storedTraining(), edit, editedAt)).toEqual({
        editedAt,
        note: 'Zwaar vandaag',
        lines: [
          { lineKey: lunge.key, effort: null, pain: 'less' },
          { lineKey: plank.key, effort: 0, pain: null },
        ],
        sets: [],
      });
    });

    it.each<[string, 'same' | 'more' | null]>([
      ['raised', 'more'],
      ['cleared', null],
    ])('stores a line whose pain alone was %s', (_case, pain) => {
      const edit = withLine(untouchedEdit(), lunge.key, (line) => ({ ...line, pain }));

      expect(applyEdit(storedTraining(), edit, editedAt)).toEqual({
        editedAt,
        note: 'Zwaar vandaag',
        lines: [{ lineKey: lunge.key, effort: 6, pain }],
        sets: [],
      });
    });

    it.each<[string, string | null, string | null]>([
      ['changed', 'Toch goed gegaan', 'Toch goed gegaan'],
      ['cleared', null, null],
      ['emptied, as no note', '', null],
    ])('stores a note that was %s', (_case, note, stored) => {
      expect(applyEdit(storedTraining(), { ...untouchedEdit(), note }, editedAt)).toEqual({
        editedAt,
        note: stored,
        lines: [],
        sets: [],
      });
    });

    it.each<[string, string | null, string | null]>([
      ['an empty note sent for no note', null, ''],
      ['no note sent for no note', null, null],
    ])('changes nothing for %s', (_case, stored, note) => {
      const edit = { ...untouchedEdit(), note };

      expect(applyEdit({ ...storedTraining(), note: stored }, edit, editedAt)).toBeNull();
    });
  });

  describe('the same rules as a new training', () => {
    it.each<[string, string, number, PerformedSet]>([
      ['a weight on a seconds line', plank.key, 0, { amount: 45, weightKg: 5, done: true }],
      [
        'a weight on a seconds line, on a set not done',
        plank.key,
        0,
        { amount: null, weightKg: 5, done: false },
      ],
      ['a weight on a repetitions line', squat.key, 0, { amount: 10, weightKg: 5, done: true }],
      [
        'a done weighted_repetitions set with no weight',
        lunge.key,
        0,
        { amount: 8, weightKg: null, done: true },
      ],
      [
        'an amount above 300 on a repetitions line, on a set not done',
        squat.key,
        2,
        { amount: 301, weightKg: null, done: false },
      ],
      [
        'an amount above 300 on a weighted_repetitions line',
        lunge.key,
        0,
        { amount: 301, weightKg: 12.5, done: true },
      ],
    ])('refuses %s', (_case, lineKey, index, set) => {
      const edit = withSet(untouchedEdit(), lineKey, index, set);

      expect(() => applyEdit(storedTraining(), edit, editedAt)).toThrow(InvalidInputError);
    });

    it('judges a line by the measure it was stored with', () => {
      const stored = storedTraining();
      const edit = withSet(untouchedEdit(), plank.key, 0, {
        amount: 3600,
        weightKg: null,
        done: true,
      });

      expect(applyEdit(stored, edit, editedAt)?.sets).toEqual([
        {
          lineKey: plank.key,
          position: 1,
          amount: 3600,
          weightKg: null,
          done: true,
          asPrescribed: false,
        },
      ]);
    });

    it('answers not found for a line the training does not have', () => {
      const edit = untouchedEdit();
      const extra = { ...edit.lines[0], lineKey: randomUUID() } as PerformedLine;

      expect(() =>
        applyEdit(storedTraining(), { ...edit, lines: [...edit.lines, extra] }, editedAt),
      ).toThrow(NotFoundError);
    });

    it('refuses an edit with a line of the training missing', () => {
      const edit = untouchedEdit();

      expect(() =>
        applyEdit(
          storedTraining(),
          { ...edit, lines: edit.lines.filter((line) => line.lineKey !== plank.key) },
          editedAt,
        ),
      ).toThrow(InvalidInputError);
    });

    it('refuses a line sent twice', () => {
      const edit = untouchedEdit();
      const [first] = edit.lines as [PerformedLine];

      expect(() =>
        applyEdit(storedTraining(), { ...edit, lines: [...edit.lines, first] }, editedAt),
      ).toThrow(InvalidInputError);
    });

    it.each([
      ['fewer', 1],
      ['more', 3],
    ])('refuses a line with %s sets than stored', (_case, count) => {
      const edit = withLine(untouchedEdit(), lunge.key, (line) => ({
        ...line,
        sets: Array.from({ length: count }, () => ({ amount: 8, weightKg: 12.5, done: true })),
      }));

      expect(() => applyEdit(storedTraining(), edit, editedAt)).toThrow(InvalidInputError);
    });
  });
});
