import { describe, expect, it } from 'vitest';
import {
  checkSet,
  type DraftSet,
  draftLineOf,
  fieldText,
  type Prescription,
  performedLine,
  prescribedTexts,
  weightText,
  withLineNotDone,
} from './training-draft.ts';

const squat: Prescription = {
  measure: 'weighted_repetitions',
  sets: 3,
  amount: 10,
  weightKg: 12.5,
};
const bridge: Prescription = { measure: 'repetitions', sets: 2, amount: 12, weightKg: null };
const plank: Prescription = { measure: 'seconds', sets: 2, amount: 30, weightKg: null };

const untouched: DraftSet = { amount: null, weightKg: null, done: true };

/** `checkSet` with the prescription shown as a Dutch screen shows it. */
function check(set: DraftSet, prescription: Prescription) {
  return checkSet(set, prescription, prescribedTexts(prescription, 'nl'));
}

describe('weightText and prescribedTexts', () => {
  it('write a weight with the decimal sign of the language, and no weight for a line without one', () => {
    expect(weightText(12.5, 'nl')).toBe('12,5');
    expect(weightText(12.5, 'en')).toBe('12.5');
    expect(prescribedTexts(squat, 'nl')).toEqual({ amount: '10', weightKg: '12,5' });
    expect(prescribedTexts(plank, 'en')).toEqual({ amount: '30', weightKg: '' });
  });
});

describe('fieldText', () => {
  it.each([
    ['what the client typed', { ...untouched, amount: '8' }, '8'],
    [
      'what the client typed, also on a set not done',
      { amount: '6', weightKg: null, done: false },
      '6',
    ],
    ['what the client emptied', { ...untouched, amount: '' }, ''],
    ['the prescription on a done set left alone', untouched, '10'],
    ['nothing on a set not done left alone', { ...untouched, done: false }, ''],
  ] as const)('holds %s', (_, set, text) => {
    expect(fieldText(set, 'amount', '10')).toBe(text);
  });
});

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
      'a weight is read with a decimal point too',
      squat,
      { ...untouched, weightKg: '17.5' },
      { amount: 10, weightKg: 17.5, done: true },
    ],
    [
      'a weight of 500 kg',
      squat,
      { ...untouched, weightKg: '500' },
      { amount: 10, weightKg: 500, done: true },
    ],
    [
      'a weight of 0 kg',
      squat,
      { ...untouched, weightKg: '0' },
      { amount: 10, weightKg: 0, done: true },
    ],
    [
      '300 repetitions',
      bridge,
      { ...untouched, amount: '300' },
      { amount: 300, weightKg: null, done: true },
    ],
    [
      '300 weighed repetitions',
      squat,
      { ...untouched, amount: '300' },
      { amount: 300, weightKg: 12.5, done: true },
    ],
    [
      '3600 seconds',
      plank,
      { ...untouched, amount: '3600' },
      { amount: 3600, weightKg: null, done: true },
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
  ] as const)('accepts %s', (_, prescription, set, performed) => {
    expect(check(set, prescription)).toEqual({ performed, amountWrong: false, weightWrong: false });
  });

  it.each([
    ['no number', squat, { ...untouched, amount: 'tien' }, true, false],
    ['a fraction', squat, { ...untouched, amount: '10,5' }, true, false],
    ['nothing, on a done set', squat, { ...untouched, amount: '' }, true, false],
    ['zero', squat, { ...untouched, amount: '0' }, true, false],
    ['301 repetitions', bridge, { ...untouched, amount: '301' }, true, false],
    ['301 weighed repetitions', squat, { ...untouched, amount: '301' }, true, false],
    ['3601 seconds', plank, { ...untouched, amount: '3601' }, true, false],
    ['a weight off the half-kilo steps', squat, { ...untouched, weightKg: '12,3' }, false, true],
    ['a weight above 500 kg', squat, { ...untouched, weightKg: '500,5' }, false, true],
    ['a weight with two decimal signs', squat, { ...untouched, weightKg: '1,2,3' }, false, true],
    ['a weight below zero', squat, { ...untouched, weightKg: '-1' }, false, true],
    ['a weight with no whole part', squat, { ...untouched, weightKg: ',5' }, false, true],
    [
      'no weight, on a done set of a weighed line',
      squat,
      { ...untouched, weightKg: ' ' },
      false,
      true,
    ],
    [
      'no number, on a set not done',
      squat,
      { amount: 'x', weightKg: null, done: false },
      true,
      false,
    ],
  ] as const)('refuses %s', (_, prescription, set, amountWrong, weightWrong) => {
    expect(check(set, prescription)).toEqual({ performed: null, amountWrong, weightWrong });
  });
});

describe('performedLine', () => {
  const sent = { amount: 30, weightKg: null, done: true };

  it('sends a line with the effort and pain the client set', () => {
    const line = { ...draftLineOf(plank), effort: 8, pain: 'less' as const };

    expect(performedLine('k', line, plank, prescribedTexts(plank, 'nl'))).toEqual({
      lineKey: 'k',
      effort: 8,
      pain: 'less',
      sets: [sent, sent],
    });
  });

  it('sends a line whose effort and pain the client left unset with neither', () => {
    expect(performedLine('k', draftLineOf(plank), plank, prescribedTexts(plank, 'nl'))).toEqual({
      lineKey: 'k',
      effort: null,
      pain: null,
      sets: [sent, sent],
    });
  });

  it('sends nothing while a set of the line is wrong', () => {
    const line = { ...draftLineOf(plank), sets: [untouched, { ...untouched, amount: '' }] };

    expect(performedLine('k', line, plank, prescribedTexts(plank, 'nl'))).toBeNull();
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
