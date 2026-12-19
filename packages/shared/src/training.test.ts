import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { MAX_VERSION_NUMBER } from './client-schema.ts';
import {
  BODY_LIMIT_BYTES,
  changedAt,
  describeStrictShapes,
  id,
  MARGIN_BYTES,
  type Path,
  type StrictShapeCase,
  utf8Bytes,
} from './schema-test-support.ts';
import {
  clientVideoSchema,
  NOTE_MAX_LENGTH,
  pains,
  plainNote,
  todayViewSchema,
  trainingEditSchema,
  trainingInputSchema,
  trainingListSchema,
  trainingSummarySchema,
  trainingViewSchema,
  updatesSeenInputSchema,
  workoutForTrainingSchema,
} from './training.ts';

describe('plainNote', () => {
  it.each([
    ['a note with Dutch and French letters', 'Cliënt één café'],
    ['a note holding the line separator, which a name refuses', 'Fine\u2028thanks'],
    ['a note holding the paragraph separator', 'Fine\u2029thanks'],
    ['a note holding the right-to-left override, which a name refuses', 'Fine \u202Esknaht'],
    ['a note holding a direction isolate, which a name refuses', 'Fine \u2066thanks\u2069'],
    ['a note with the character before the delete character', 'Fine~'],
    ['a note with the first character after the C1 controls', 'Fine\u00A0thanks'],
    ['an empty note', ''],
    ['a note with line breaks', 'Knee felt fine.\nLast set heavy.\n'],
    ['a note with spaces around it, kept as typed', '  Fine  '],
    ['a note of 2,000 characters', 'n'.repeat(2000)],
    ['a note of 2,000 three-byte characters', '€'.repeat(2000)],
    ['a note with a letter outside the Latin alphabet', 'Goed – ŝ 🏋'],
  ])('accepts %s as it is', (_case, text) => {
    expect(plainNote.parse(text)).toBe(text);
  });

  it.each([
    ['a note of 2,001 characters', 'n'.repeat(2001)],
    ['a note of 1,001 emoji, 2,002 UTF-16 units', '🏋'.repeat(1001)],
    ['a note holding a null character', 'Fine\u0000'],
    ['a note holding half of a surrogate pair', 'Fine \uDE00'],
    ['a note holding a tab', 'Fine\tthanks'],
    ['a note holding a carriage return', 'Fine\r\nthanks'],
    ['a note holding a vertical tab', 'Fine\u000Bthanks'],
    ['a note holding an escape', 'Fine\u001B[31m'],
    ['a note holding the delete character', 'Fine\u007F'],
    ['a note holding the next-line character', 'Fine\u0085'],
    ['a note holding the last C1 control character', 'Fine\u009F'],
    ['a note that is not a text', 7],
  ])('refuses %s', (_case, text) => {
    expect(plainNote.safeParse(text).success).toBe(false);
  });
});

const trainingLine = {
  lineKey: id(3),
  effort: 6,
  pain: 'same',
  sets: [
    { amount: 10, weightKg: 12.5, done: true },
    { amount: null, weightKg: null, done: false },
  ],
};

/** `count` lines like `trainingLine`, each with a key of its own and these sets. */
function linesOf(count: number, sets: unknown[]) {
  return Array.from({ length: count }, (_line, n) => ({
    ...trainingLine,
    lineKey: id(100 + n),
    sets,
  }));
}

const trainingInput = {
  requestId: id(1),
  versionNumber: 3,
  workoutKey: id(2),
  note: 'Knee felt fine.\nLast set heavy.',
  lines: [trainingLine],
};

const trainingEdit = {
  basedOnEditedAt: '2026-12-16T10:00:00.000Z',
  note: null,
  lines: [trainingLine],
};

function withLine(body: unknown, change: Record<string, unknown>) {
  return changedAt(body, ['lines', 0], (line) => {
    Object.assign(line, change);
  });
}

function withSet(body: unknown, change: Record<string, unknown>) {
  return changedAt(body, ['lines', 0, 'sets', 0], (set) => {
    Object.assign(set, change);
  });
}

describe.each<[string, z.ZodType, unknown]>([
  ['trainingInputSchema', trainingInputSchema, trainingInput],
  ['trainingEditSchema', trainingEditSchema, trainingEdit],
])('the lines of %s', (_name, schema, body) => {
  it.each<[string, unknown]>([
    ['no effort and no pain', withLine(body, { effort: null, pain: null })],
    ['an effort of 0', withLine(body, { effort: 0 })],
    ['an effort of 10', withLine(body, { effort: 10 })],
    ...pains.map((pain): [string, unknown] => [`pain ${pain}`, withLine(body, { pain })]),
    ['a set with no amount and no weight', withSet(body, { amount: null, weightKg: null })],
    ['a set done with no amount', withSet(body, { amount: null, done: true })],
    ['an amount of one', withSet(body, { amount: 1 })],
    ['an amount of 3,600', withSet(body, { amount: 3600 })],
    ['a weight of nothing', withSet(body, { weightKg: 0 })],
    ['a weight of 500 kg', withSet(body, { weightKg: 500 })],
    ['a weight of 0.5 kg', withSet(body, { weightKg: 0.5 })],
    ['a note of 2,000 characters', { ...(body as object), note: 'n'.repeat(2000) }],
    ['no note', { ...(body as object), note: null }],
  ])('accepts %s', (_case, changed) => {
    expect(schema.parse(changed)).toEqual(changed);
  });

  it.each<[string, unknown]>([
    ['an effort below 0', withLine(body, { effort: -1 })],
    ['an effort over 10', withLine(body, { effort: 11 })],
    ['an effort with a fraction', withLine(body, { effort: 5.5 })],
    ['an effort as a text', withLine(body, { effort: '6' })],
    ['an unknown pain', withLine(body, { pain: 'worse' })],
    ['an empty pain', withLine(body, { pain: '' })],
    ['a note of 2,001 characters', { ...(body as object), note: 'n'.repeat(2001) }],
    ['a note holding a tab', { ...(body as object), note: 'Fine\tthanks' }],
    ['a note holding a null character', { ...(body as object), note: 'Fine\u0000' }],
    ['an amount of nothing', withSet(body, { amount: 0 })],
    ['an amount over 3,600', withSet(body, { amount: 3601 })],
    ['an amount with a fraction', withSet(body, { amount: 10.5 })],
    ['an amount as a text', withSet(body, { amount: '10' })],
    ['a weight below nothing', withSet(body, { weightKg: -0.5 })],
    ['a weight over 500 kg', withSet(body, { weightKg: 500.5 })],
    ['a weight not a multiple of 0.5', withSet(body, { weightKg: 12.3 })],
    ['a done mark that is not a boolean', withSet(body, { done: 'yes' })],
    ['a set marked as prescribed, which the server decides', withSet(body, { asPrescribed: true })],
    ['no lines', { ...(body as object), lines: [] }],
    ['a line with no sets', withLine(body, { sets: [] })],
    [
      'a line with 11 sets',
      withLine(body, { sets: Array.from({ length: 11 }, () => trainingLine.sets[0]) }),
    ],
    ['101 lines', { ...(body as object), lines: linesOf(101, trainingLine.sets) }],
    ['one line sent twice', { ...(body as object), lines: [trainingLine, trainingLine] }],
    [
      'one line sent twice among others',
      {
        ...(body as object),
        lines: [...linesOf(3, trainingLine.sets), ...linesOf(1, trainingLine.sets)],
      },
    ],
  ])('refuses %s', (_case, changed) => {
    expect(schema.safeParse(changed).success).toBe(false);
  });

  it('accepts three lines, each sent once', () => {
    const changed = { ...(body as object), lines: linesOf(3, trainingLine.sets) };

    expect(schema.safeParse(changed).success).toBe(true);
  });

  it('accepts 100 lines of 10 sets', () => {
    const sets = Array.from({ length: 10 }, () => trainingLine.sets[0]);
    const changed = { ...(body as object), lines: linesOf(100, sets) };

    expect(schema.safeParse(changed).success).toBe(true);
  });
});

describe('trainingInputSchema', () => {
  it.each<[string, unknown]>([
    ['the largest version number', { ...trainingInput, versionNumber: MAX_VERSION_NUMBER }],
    ['version 1', { ...trainingInput, versionNumber: 1 }],
  ])('accepts %s', (_case, body) => {
    expect(trainingInputSchema.safeParse(body).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ['a version of 0', { ...trainingInput, versionNumber: 0 }],
    ['a version with a fraction', { ...trainingInput, versionNumber: 1.5 }],
    ['a version as a text', { ...trainingInput, versionNumber: '3' }],
    ['a version past what the database holds', { ...trainingInput, versionNumber: 2 ** 31 }],
    ['a request id that is not one', { ...trainingInput, requestId: 'abc' }],
    ['a request id without hyphens', { ...trainingInput, requestId: id(1).replaceAll('-', '') }],
    ['a workout key that is not one', { ...trainingInput, workoutKey: 'abc' }],
    ['a workout key as a number', { ...trainingInput, workoutKey: 7 }],
  ])('refuses %s', (_case, body) => {
    expect(trainingInputSchema.safeParse(body).success).toBe(false);
  });
});

describe('trainingEditSchema', () => {
  it('accepts an edit of a training never edited before', () => {
    const body = { ...trainingEdit, basedOnEditedAt: null };

    expect(trainingEditSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['a time that is not one', 'yesterday'],
    ['a date without a time', '2026-12-16'],
    ['a time as a number', 1_765_872_000_000],
  ])('refuses an edit based on %s', (_case, basedOnEditedAt) => {
    expect(trainingEditSchema.safeParse({ ...trainingEdit, basedOnEditedAt }).success).toBe(false);
  });
});

describe('updatesSeenInputSchema', () => {
  it('accepts the time of the newest update shown', () => {
    const body = { upTo: '2026-12-16T09:30:00.000Z' };

    expect(updatesSeenInputSchema.parse(body)).toEqual(body);
  });

  it.each<[string, unknown]>([
    ['no time', {}],
    ['no time at all', { upTo: null }],
    ['a time that is not one', { upTo: 'now' }],
    ['an extra field', { upTo: '2026-12-16T09:30:00.000Z', kind: 'schema' }],
  ])('refuses %s', (_case, body) => {
    expect(updatesSeenInputSchema.safeParse(body).success).toBe(false);
  });
});

const youtubeLink = { kind: 'link', site: 'youtube', ref: 'aB3_-xY9zQ0' };

const todayView = {
  date: '2026-12-17',
  weekday: 4,
  schema: {
    versionNumber: 3,
    workouts: [
      {
        key: id(2),
        name: 'Legs',
        weekdays: [1, 4],
        exerciseCount: 5,
        today: true,
        loggedTodayAt: '2026-12-17T08:15:00.000Z',
      },
    ],
  },
  nextTrainingDate: '2026-12-21',
  updates: [
    { kind: 'schema', savedAt: '2026-12-16T09:30:00.000Z', savedBy: { name: 'Sanne de Vries' } },
  ],
  trajectory: {
    state: 'running',
    startDate: '2026-12-07',
    endDate: '2027-02-28',
    week: { number: 2, of: 12 },
  },
};

const workoutForTraining = {
  versionNumber: 3,
  workout: {
    key: id(2),
    name: 'Legs',
    blocks: [
      {
        key: id(4),
        name: 'Warm-up',
        lines: [
          {
            key: id(3),
            exercise: {
              id: id(5),
              name: 'Squat to box',
              instructions: 'Feet flat.\nKnees out.',
              video: youtubeLink,
            },
            measure: 'weighted_repetitions',
            sets: 3,
            amount: 10,
            weightKg: 12.5,
          },
        ],
      },
    ],
  },
};

const trainingView = {
  id: id(6),
  loggedAt: '2026-12-17T08:15:00.000Z',
  loggedOn: '2026-12-17',
  editedAt: '2026-12-17T09:00:00.000Z',
  workoutName: 'Legs',
  note: 'Knee felt fine.',
  lines: [
    {
      lineKey: id(3),
      exerciseName: 'Squat to box',
      measure: 'weighted_repetitions',
      prescribed: { sets: 3, amount: 10, weightKg: 12.5 },
      effort: 6,
      pain: 'less',
      sets: [{ amount: 10, weightKg: 12.5, done: true, asPrescribed: true }],
    },
  ],
};

const trainingSummary = {
  id: id(6),
  loggedAt: '2026-12-17T08:15:00.000Z',
  loggedOn: '2026-12-17',
  workoutName: 'Legs',
  editedAt: null,
};

describe('the schemas of a training', () => {
  describeStrictShapes([
    [
      'trainingInputSchema',
      trainingInputSchema,
      trainingInput,
      [['requestId'], ['workoutKey'], ['lines', 0, 'lineKey']],
    ],
    ['trainingEditSchema', trainingEditSchema, trainingEdit, [['lines', 0, 'lineKey']]],
    ['updatesSeenInputSchema', updatesSeenInputSchema, { upTo: '2026-12-16T09:30:00.000Z' }, []],
    ['todayViewSchema', todayViewSchema, todayView, [['schema', 'workouts', 0, 'key']]],
    [
      'workoutForTrainingSchema',
      workoutForTrainingSchema,
      workoutForTraining,
      [
        ['workout', 'key'],
        ['workout', 'blocks', 0, 'key'],
        ['workout', 'blocks', 0, 'lines', 0, 'key'],
        ['workout', 'blocks', 0, 'lines', 0, 'exercise', 'id'],
      ],
    ],
    ['trainingViewSchema', trainingViewSchema, trainingView, [['id'], ['lines', 0, 'lineKey']]],
    ['trainingSummarySchema', trainingSummarySchema, trainingSummary, [['id']]],
    [
      'trainingListSchema',
      trainingListSchema,
      { trainings: [trainingSummary] },
      [['trainings', 0, 'id']],
    ],
  ] satisfies StrictShapeCase[]);

  it('a client with no schema has no workouts and no next training day', () => {
    const body = { ...todayView, schema: null, nextTrainingDate: null, updates: [] };

    expect(todayViewSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['none', { state: 'none' }],
    ['planned', { state: 'planned', startDate: '2026-12-21', endDate: '2027-03-14' }],
    [
      'ended',
      { state: 'ended', startDate: '2026-09-07', endDate: '2026-11-29', endedOn: '2026-12-02' },
    ],
  ])('a today view takes a trajectory that is %s', (_state, trajectory) => {
    const body = { ...todayView, trajectory };

    expect(todayViewSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['a waiting next one', { state: 'next', startDate: '2027-03-01', endDate: '2027-05-23' }],
    ['a slot', { ...todayView.trajectory, slot: 'current' }],
    ['its author', { ...todayView.trajectory, startedBy: { id: id(9), name: 'Sanne de Vries' } }],
    [
      'a running one without its week',
      { state: 'running', startDate: '2026-12-07', endDate: '2027-02-28' },
    ],
    [
      'an ended one without the day it ended',
      { state: 'ended', startDate: '2026-09-07', endDate: '2026-11-29' },
    ],
  ])('a today view refuses a trajectory with %s', (_case, trajectory) => {
    expect(todayViewSchema.safeParse({ ...todayView, trajectory }).success).toBe(false);
  });

  it('a workout not yet logged today has no time', () => {
    const body = changedAt(todayView, ['schema', 'workouts', 0], (workout) => {
      workout.loggedTodayAt = null;
      workout.today = false;
    });

    expect(todayViewSchema.parse(body)).toEqual(body);
  });

  it.each<[string, Path, string, unknown]>([
    ['a date with a time', [], 'date', '2026-12-17T00:00:00.000Z'],
    ['a weekday of 0', [], 'weekday', 0],
    ['a weekday of 8', [], 'weekday', 8],
    ['a next training day that is not a date', [], 'nextTrainingDate', 'Monday'],
    ['an update of an unknown kind', ['updates', 0], 'kind', 'message'],
    ['an update that tells who saved it by id', ['updates', 0, 'savedBy'], 'id', id(9)],
    ['a version of 0', ['schema'], 'versionNumber', 0],
    ['a negative count of exercises', ['schema', 'workouts', 0], 'exerciseCount', -1],
    ['a weekday repeated in a workout', ['schema', 'workouts', 0], 'weekdays', [1, 4, 1]],
    ['an empty workout name', ['schema', 'workouts', 0], 'name', ''],
    ['a workout name holding a tab', ['schema', 'workouts', 0], 'name', 'Legs\tcore'],
  ])('the today view refuses %s', (_case, path, key, value) => {
    const body = changedAt(todayView, path, (target) => {
      target[key] = value;
    });

    expect(todayViewSchema.safeParse(body).success).toBe(false);
  });

  it('an exercise to train may have no instructions and no video', () => {
    const body = changedAt(
      workoutForTraining,
      ['workout', 'blocks', 0, 'lines', 0, 'exercise'],
      (exercise) => {
        exercise.instructions = null;
        exercise.video = null;
      },
    );

    expect(workoutForTrainingSchema.parse(body)).toEqual(body);
  });

  const lineToTrain: Path = ['workout', 'blocks', 0, 'lines', 0];

  it.each<[string, Path, string, unknown]>([
    ['an empty workout name', ['workout'], 'name', ''],
    ['a block name holding a tab', ['workout', 'blocks', 0], 'name', 'Warm\tup'],
    ['an unknown measure', lineToTrain, 'measure', 'metres'],
    ['a line of no sets', lineToTrain, 'sets', 0],
    ['a line with an amount of nothing', lineToTrain, 'amount', 0],
    ['a line with a weight of 12.3', lineToTrain, 'weightKg', 12.3],
    ['instructions that are not a text', [...lineToTrain, 'exercise'], 'instructions', 7],
    ['a version of 0', [], 'versionNumber', 0],
  ])('the workout to train refuses %s', (_case, path, key, value) => {
    const body = changedAt(workoutForTraining, path, (target) => {
      target[key] = value;
    });

    expect(workoutForTrainingSchema.safeParse(body).success).toBe(false);
  });

  it.each<[string, Path, string, unknown]>([
    ['an empty workout name', [], 'workoutName', ''],
    ['a workout name of 81 characters', [], 'workoutName', 'n'.repeat(81)],
    ['a note holding a tab', [], 'note', 'Fine\tthanks'],
    ['a time logged that is not one', [], 'loggedAt', 'this morning'],
    ['a day logged with a time', [], 'loggedOn', '2026-12-17T08:15:00.000Z'],
    ['an unknown measure', ['lines', 0], 'measure', 'metres'],
    ['a prescription of no sets', ['lines', 0, 'prescribed'], 'sets', 0],
    ['an unknown pain', ['lines', 0], 'pain', 'worse'],
    ['an as-prescribed mark that is not a boolean', ['lines', 0, 'sets', 0], 'asPrescribed', 1],
  ])('the training view refuses %s', (_case, path, key, value) => {
    const body = changedAt(trainingView, path, (target) => {
      target[key] = value;
    });

    expect(trainingViewSchema.safeParse(body).success).toBe(false);
  });

  it('a training view of one never edited, with nothing reported', () => {
    const body = changedAt(
      { ...trainingView, editedAt: null, note: null },
      ['lines', 0],
      (line) => {
        line.effort = null;
        line.pain = null;
      },
    );

    expect(trainingViewSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['an empty workout name', ''],
    ['a workout name holding a tab', 'Legs\tcore'],
  ])('a training summary refuses %s', (_case, workoutName) => {
    expect(trainingSummarySchema.safeParse({ ...trainingSummary, workoutName }).success).toBe(
      false,
    );
  });

  it('the list of trainings may be empty', () => {
    expect(trainingListSchema.parse({ trainings: [] })).toEqual({ trainings: [] });
  });
});

describe('clientVideoSchema', () => {
  it.each<[string, unknown]>([
    ['a YouTube link', youtubeLink],
    ['a Vimeo link', { kind: 'link', site: 'vimeo', ref: '76979871' }],
    [
      'a Vimeo link with a key',
      { kind: 'link', site: 'vimeo', ref: '76979871', key: 'a1b2c3d4e5' },
    ],
    ['a ready upload', { kind: 'upload' }],
  ])('accepts %s', (_case, video) => {
    expect(clientVideoSchema.parse(video)).toEqual(video);
  });

  it.each<[string, unknown]>([
    ['an upload with its state', { kind: 'upload', state: 'ready' }],
    ['an upload with an address', { kind: 'upload', src: '/api/x' }],
    ['a link without its kind', { site: 'youtube', ref: 'aB3_-xY9zQ0' }],
    ['a link with an address', { ...youtubeLink, url: 'https://example.com' }],
    ['a link with a ref the link schema refuses', { ...youtubeLink, ref: '"><script>' }],
    ['a YouTube link with a key', { ...youtubeLink, key: 'a1b2c3d4e5' }],
    ['a link to another site', { kind: 'link', site: 'dailymotion', ref: 'x7tgad0' }],
    ['an unknown kind', { kind: 'file' }],
  ])('refuses %s', (_case, video) => {
    expect(clientVideoSchema.safeParse(video).success).toBe(false);
  });
});

describe('the largest training', () => {
  it('fits the 100 KiB body limit with at least 20,000 bytes to spare', () => {
    const largest = {
      requestId: id(1),
      versionNumber: MAX_VERSION_NUMBER,
      workoutKey: id(2),
      note: '€'.repeat(NOTE_MAX_LENGTH),
      lines: Array.from({ length: 100 }, (_line, n) => ({
        lineKey: id(100 + n),
        effort: 10,
        pain: 'less',
        sets: Array.from({ length: 10 }, () => ({ amount: 3600, weightKg: 499.5, done: false })),
      })),
    };

    const parsed = trainingInputSchema.parse(largest);
    const bytes = utf8Bytes(JSON.stringify(parsed));

    expect(parsed.lines.flatMap((line) => line.sets)).toHaveLength(1000);
    expect(bytes).toBeLessThanOrEqual(BODY_LIMIT_BYTES - MARGIN_BYTES);
  });
});
