import { describe, expect, it } from 'vitest';
import {
  checkSet,
  type DraftSet,
  draftLineOf,
  type Prescription,
  performedLine,
  withLineNotDone,
} from './training-draft.ts';

const squat: Prescription = {
  measure: 'weighted_repetitions',
  sets: 3,
  amount: 10,
  weightKg: 12.5,
};
const plank: Prescription = { measure: 'seconds', sets: 2, amount: 30, weightKg: null };

const untouched: DraftSet = { amount: null, weightKg: null, done: true };

describe('checkSet', () => {
  it.each([
    [
      'a done set left alone sends the prescription',
      squat,
      untouched,
      { amount: 10, weightKg: 12.5, done: true },
    ],
    [
      'a set not done left alone sends no amount or weight',
      squat,
      { ...untouched, done: false },
      { amount: null, weightKg: null, done: false },
    ],
    [
      'a set not done sends what was typed',
      squat,
      { amount: ' 6 ', weightKg: '7,5', done: false },
      { amount: 6, weightKg: 7.5, done: false },
    ],
    [
      'a weight is read with a decimal comma or point',
      squat,
      { ...untouched, weightKg: '17.5' },
      { amount: 10, weightKg: 17.5, done: true },
    ],
    [
      'a line not weighed sends no weight',
      plank,
      { ...untouched, amount: '45' },
      { amount: 45, weightKg: null, done: true },
    ],
    [
      'a set not done whose typed field was emptied sends nothing for it',
      plank,
      { amount: '', weightKg: null, done: false },
      { amount: null, weightKg: null, done: false },
    ],
  ] as const)('%s', (_, prescription, set, performed) => {
    expect(checkSet(set, prescription)).toEqual({
      performed,
      amountWrong: false,
      weightWrong: false,
    });
  });

  it.each([
    ['no number', { ...untouched, amount: 'tien' }, true, false],
    ['a fraction', { ...untouched, amount: '10,5' }, true, false],
    ['nothing, on a done set', { ...untouched, amount: '' }, true, false],
    ['zero', { ...untouched, amount: '0' }, true, false],
    ['more than any amount the schema takes', { ...untouched, amount: '3601' }, true, false],
    ['a weight off the half-kilo steps', { ...untouched, weightKg: '12,3' }, false, true],
    ['a weight above 500 kg', { ...untouched, weightKg: '500,5' }, false, true],
    ['no weight, on a done set of a weighed line', { ...untouched, weightKg: ' ' }, false, true],
    ['no number, on a set not done', { amount: 'x', weightKg: null, done: false }, true, false],
  ] as const)('refuses %s', (_, set, amountWrong, weightWrong) => {
    expect(checkSet(set, squat)).toEqual({ performed: null, amountWrong, weightWrong });
  });
});

describe('performedLine', () => {
  it('sends a line with its effort and pain, or nothing while a set of it is wrong', () => {
    const line = { ...draftLineOf(plank), effort: 8, pain: 'less' as const };

    expect(performedLine('k', line, plank)).toEqual({
      lineKey: 'k',
      effort: 8,
      pain: 'less',
      sets: [
        { amount: 30, weightKg: null, done: true },
        { amount: 30, weightKg: null, done: true },
      ],
    });
    expect(
      performedLine('k', { ...line, sets: [untouched, { ...untouched, amount: '' }] }, plank),
    ).toBeNull();
  });
});

describe('withLineNotDone', () => {
  it('marks every set not done, unless all already are: then every set is done again', () => {
    const line = draftLineOf(plank);
    const partly = { ...line, sets: [untouched, { ...untouched, done: false }] };

    expect(withLineNotDone(partly).sets.map(({ done }) => done)).toEqual([false, false]);
    expect(withLineNotDone(withLineNotDone(line)).sets.map(({ done }) => done)).toEqual([
      true,
      true,
    ]);
  });
});
