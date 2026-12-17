import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  idSchema,
  PLAIN_NAME_MAX_LENGTH,
  plainName,
  type SchemaInput,
  schemaDocumentSchema,
  schemaInputSchema,
  schemaViewSchema,
} from './client-schema.ts';

/** A distinct id in the database's own form for each number. */
function id(n: number): string {
  return `7c9e6679-7425-40de-944b-${n.toString(16).padStart(12, '0')}`;
}

type Path = (string | number)[];
type Node = Record<string | number, unknown>;

/** The object at `path` in `value`. */
function at(value: unknown, path: Path): Node {
  return path.reduce<unknown>((target, step) => (target as Node)[step], value) as Node;
}

/** The path of every object in a value, the value itself first. */
function objectPaths(value: unknown, path: Path = []): Path[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => objectPaths(item, [...path, index]));
  }
  if (typeof value === 'object' && value !== null) {
    return [path, ...Object.entries(value).flatMap(([k, v]) => objectPaths(v, [...path, k]))];
  }
  return [];
}

/** Each key of each object in a value: its dotted name, the object's path and the key. */
function keyPaths(value: unknown): [string, Path, string][] {
  return objectPaths(value).flatMap((path) =>
    Object.keys(at(value, path)).map((key): [string, Path, string] => [
      [...path, key].join('.'),
      path,
      key,
    ]),
  );
}

/** A deep copy of `value` with `change` made to the object at `path`. */
function changedAt(value: unknown, path: Path, change: (target: Node) => void): unknown {
  const copy: unknown = JSON.parse(JSON.stringify(value));
  change(at(copy, path));
  return copy;
}

describe('plainName', () => {
  it('allows 80 characters', () => {
    expect(PLAIN_NAME_MAX_LENGTH).toBe(80);
  });

  it.each([
    ['a name of one character', 'L', 'L'],
    ['a name of 80 characters', 'n'.repeat(80), 'n'.repeat(80)],
    ['a name of 80 three-byte characters', '€'.repeat(80), '€'.repeat(80)],
    ['a name with spaces around it, trimmed', '  Legs and core ', 'Legs and core'],
    ['a name of 80 characters once trimmed', ` ${'n'.repeat(80)} `, 'n'.repeat(80)],
    ['a name with a letter outside the Latin alphabet', 'Ochtend – ŝ 🏋', 'Ochtend – ŝ 🏋'],
  ])('accepts %s', (_case, text, kept) => {
    expect(plainName.parse(text)).toBe(kept);
  });

  it.each([
    ['an empty name', ''],
    ['a name of spaces only', '   '],
    ['a name of 81 characters', 'n'.repeat(81)],
    ['a name of 81 characters with a space inside', `${'n'.repeat(40)} ${'n'.repeat(40)}`],
    ['a name holding a null character', 'Legs\u0000'],
    ['a name holding half of a surrogate pair', 'Legs \uD83D'],
    ['a name holding a tab', 'Legs\tcore'],
    ['a name ending in a tab', 'Legs\t'],
    ['a name holding a line break', 'Legs\ncore'],
    ['a name holding a carriage return', 'Legs\rcore'],
    ['a name holding an escape', 'Legs\u001B[31m'],
    ['a name holding the unit separator', 'Legs\u001F'],
    ['a name holding the delete character', 'Legs\u007F'],
    ['a name holding the next-line character', 'Legs\u0085'],
    ['a name holding the last C1 control character', 'Legs\u009F'],
    ['a name that is not a text', 7],
  ])('refuses %s', (_case, text) => {
    expect(plainName.safeParse(text).success).toBe(false);
  });

  it('accepts the first character after the control characters', () => {
    expect(plainName.parse('Legs core')).toBe('Legs core');
  });
});

describe('idSchema', () => {
  it('keeps an id as it was sent', () => {
    expect(idSchema.parse(id(1))).toBe(id(1));
  });

  it('refuses an id in upper case', () => {
    expect(idSchema.safeParse(id(1).toUpperCase()).success).toBe(false);
  });
});

/** A line of an input; its key and its exercise are made from `n`. */
function inputLine(n: number) {
  return { key: id(1000 + n), exerciseId: id(5000 + n), sets: 3, amount: 10, weightKg: 12.5 };
}

/**
 * An input of one workout per entry of `shape`, each of one block per entry of its list, each of
 * that many lines. Every key is distinct.
 */
function schemaOf(shape: number[][]): SchemaInput {
  let next = 0;
  return {
    basedOn: null,
    workouts: shape.map((blocks, w) => ({
      key: id(100 + w),
      name: `Workout ${w}`,
      weekdays: [],
      blocks: blocks.map((lines, b) => ({
        key: id(200 + w * 20 + b),
        name: `Block ${b}`,
        lines: Array.from({ length: lines }, () => inputLine(next++)),
      })),
    })),
  };
}

const input = {
  basedOn: 2,
  workouts: [
    {
      key: id(1),
      name: 'Legs',
      weekdays: [1, 4],
      blocks: [
        {
          key: id(2),
          name: 'Warm-up',
          lines: [
            { key: id(3), exerciseId: id(4), sets: 3, amount: 10, weightKg: 12.5 },
            { key: id(5), exerciseId: id(4), sets: 2, amount: 30, weightKg: null },
          ],
        },
      ],
    },
  ],
};

function withLine(change: Record<string, unknown>) {
  return changedAt(input, ['workouts', 0, 'blocks', 0, 'lines', 0], (line) => {
    Object.assign(line, change);
  });
}

function withWorkout(change: Record<string, unknown>) {
  return changedAt(input, ['workouts', 0], (workout) => {
    Object.assign(workout, change);
  });
}

function withBlock(change: Record<string, unknown>) {
  return changedAt(input, ['workouts', 0, 'blocks', 0], (block) => {
    Object.assign(block, change);
  });
}

describe('schemaInputSchema', () => {
  it('accepts its documented shape as it is', () => {
    expect(schemaInputSchema.parse(input)).toEqual(input);
  });

  it('trims the names of a workout and a block', () => {
    const parsed = schemaInputSchema.parse(
      changedAt(withWorkout({ name: '  Legs ' }), ['workouts', 0, 'blocks', 0], (block) => {
        block.name = ' Warm-up  ';
      }),
    );

    expect(parsed.workouts[0]?.name).toBe('Legs');
    expect(parsed.workouts[0]?.blocks[0]?.name).toBe('Warm-up');
  });

  it.each<[string, unknown]>([
    ['a first schema, based on no version', { ...input, basedOn: null }],
    ['a workout on no weekday', withWorkout({ weekdays: [] })],
    ['a workout on every weekday', withWorkout({ weekdays: [7, 6, 5, 4, 3, 2, 1] })],
    ['one set', withLine({ sets: 1 })],
    ['ten sets', withLine({ sets: 10 })],
    ['a weight of nothing', withLine({ weightKg: 0 })],
    ['a weight of 500 kg', withLine({ weightKg: 500 })],
    ['a weight of 0.5 kg', withLine({ weightKg: 0.5 })],
    ['an amount of 3,600', withLine({ amount: 3600 })],
    ['an amount of one', withLine({ amount: 1 })],
    ['14 workouts', schemaOf(Array.from({ length: 14 }, () => [1]))],
    ['10 blocks in a workout', schemaOf([Array.from({ length: 10 }, () => 1)])],
    ['30 lines in a block', schemaOf([[30]])],
    ['100 lines in a workout', schemaOf([[30, 30, 30, 10]])],
    [
      '200 lines in the schema',
      schemaOf([
        [30, 30, 30, 10],
        [30, 30, 30, 10],
      ]),
    ],
    ['one exercise on several lines', withLine({ exerciseId: id(4) })],
  ])('accepts %s', (_case, body) => {
    expect(schemaInputSchema.safeParse(body).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ['an empty name of a workout', withWorkout({ name: '' })],
    ['a name of a workout of spaces only', withWorkout({ name: '  ' })],
    ['a name of a workout of 81 characters', withWorkout({ name: 'n'.repeat(81) })],
    ['a name of a workout holding a tab', withWorkout({ name: 'Legs\tcore' })],
    ['an empty name of a block', withBlock({ name: '' })],
    ['a name of a block of 81 characters', withBlock({ name: 'n'.repeat(81) })],
    ['a name of a block holding a null character', withBlock({ name: 'Warm\u0000up' })],
    ['a weekday repeated', withWorkout({ weekdays: [1, 4, 1] })],
    ['a weekday of 0', withWorkout({ weekdays: [0] })],
    ['a weekday of 8', withWorkout({ weekdays: [8] })],
    ['a weekday with a fraction', withWorkout({ weekdays: [1.5] })],
    ['a weekday as a text', withWorkout({ weekdays: ['monday'] })],
    ['no workouts', { ...input, workouts: [] }],
    ['a workout with no blocks', withWorkout({ blocks: [] })],
    ['a block with no lines', withBlock({ lines: [] })],
    ['15 workouts', schemaOf(Array.from({ length: 15 }, () => [1]))],
    ['11 blocks in a workout', schemaOf([Array.from({ length: 11 }, () => 1)])],
    ['31 lines in a block', schemaOf([[31]])],
    ['101 lines in a workout', schemaOf([[30, 30, 30, 11]])],
    ['201 lines in the schema', schemaOf([[30, 30, 30, 10], [30, 30, 30, 10], [1]])],
    ['no sets', withLine({ sets: 0 })],
    ['11 sets', withLine({ sets: 11 })],
    ['sets with a fraction', withLine({ sets: 2.5 })],
    ['an amount with a fraction', withLine({ amount: 10.5 })],
    ['an amount of nothing', withLine({ amount: 0 })],
    ['an amount over 3,600', withLine({ amount: 3601 })],
    ['an amount as a text', withLine({ amount: '10' })],
    ['no amount', withLine({ amount: null })],
    ['a weight below nothing', withLine({ weightKg: -0.5 })],
    ['a weight over 500 kg', withLine({ weightKg: 500.5 })],
    ['a weight not a multiple of 0.5', withLine({ weightKg: 12.3 })],
    ['a weight as a text', withLine({ weightKg: '12.5' })],
    ['a version of 0 to be based on', { ...input, basedOn: 0 }],
    ['a version with a fraction to be based on', { ...input, basedOn: 1.5 }],
    ['a version as a text to be based on', { ...input, basedOn: '2' }],
    ['a measure on a line, which the server sets', withLine({ measure: 'repetitions' })],
  ])('refuses %s', (_case, body) => {
    expect(schemaInputSchema.safeParse(body).success).toBe(false);
  });

  describe('a key used twice anywhere in the document', () => {
    const twoWorkouts = schemaOf([[2, 1], [1]]);

    it('is not the case in the document the cases change', () => {
      expect(schemaInputSchema.safeParse(twoWorkouts).success).toBe(true);
    });

    it.each<[string, Path, Path]>([
      ['two workouts', ['workouts', 0], ['workouts', 1]],
      ['two blocks of one workout', ['workouts', 0, 'blocks', 0], ['workouts', 0, 'blocks', 1]],
      ['two blocks of two workouts', ['workouts', 0, 'blocks', 0], ['workouts', 1, 'blocks', 0]],
      [
        'two lines of one block',
        ['workouts', 0, 'blocks', 0, 'lines', 0],
        ['workouts', 0, 'blocks', 0, 'lines', 1],
      ],
      [
        'two lines of two workouts',
        ['workouts', 0, 'blocks', 0, 'lines', 0],
        ['workouts', 1, 'blocks', 0, 'lines', 0],
      ],
      ['a workout and a line', ['workouts', 0], ['workouts', 1, 'blocks', 0, 'lines', 0]],
      [
        'a block and a line',
        ['workouts', 0, 'blocks', 1],
        ['workouts', 0, 'blocks', 0, 'lines', 1],
      ],
    ])('is refused for %s', (_case, from, to) => {
      const body = changedAt(twoWorkouts, to, (target) => {
        target.key = at(twoWorkouts, from).key;
      });

      expect(schemaInputSchema.safeParse(body).success).toBe(false);
    });
  });

  it('places the issue of a workout over 100 lines at that workout', () => {
    const result = schemaInputSchema.safeParse(schemaOf([[1], [30, 30, 30, 11]]));

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['workouts', 1]]);
  });
});

const documentLine = (n: number, measure: string) => ({ ...inputLine(n), measure });

const document = {
  workouts: [
    {
      key: id(1),
      name: 'Legs',
      weekdays: [1, 4],
      blocks: [
        {
          key: id(2),
          name: 'Warm-up',
          lines: [
            { ...documentLine(3, 'weighted_repetitions') },
            { ...documentLine(4, 'seconds'), weightKg: null },
          ],
        },
      ],
    },
  ],
};

const view = {
  version: {
    number: 3,
    savedBy: { id: id(9), name: 'Sanne de Vries' },
    savedAt: '2026-12-16T09:30:00.000Z',
  },
  workouts: [
    {
      key: id(1),
      name: 'Legs',
      weekdays: [1, 4],
      blocks: [
        {
          key: id(2),
          name: 'Warm-up',
          lines: [
            {
              ...documentLine(3, 'weighted_repetitions'),
              exercise: { id: id(5003), name: 'Squat to box', archived: true, measure: 'seconds' },
            },
          ],
        },
      ],
    },
  ],
};

describe('the schemas of a stored schema', () => {
  // Each schema, a body of its documented shape, and the paths of every id and key in it.
  const cases: [string, z.ZodType, unknown, Path[]][] = [
    [
      'schemaInputSchema',
      schemaInputSchema,
      input,
      [
        ['workouts', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'lines', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'lines', 0, 'exerciseId'],
      ],
    ],
    [
      'schemaDocumentSchema',
      schemaDocumentSchema,
      document,
      [
        ['workouts', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'lines', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'lines', 0, 'exerciseId'],
      ],
    ],
    [
      'schemaViewSchema',
      schemaViewSchema,
      view,
      [
        ['version', 'savedBy', 'id'],
        ['workouts', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'lines', 0, 'key'],
        ['workouts', 0, 'blocks', 0, 'lines', 0, 'exerciseId'],
        ['workouts', 0, 'blocks', 0, 'lines', 0, 'exercise', 'id'],
      ],
    ],
  ];

  describe.each(cases)('%s', (_name, schema, valid, idPaths) => {
    it('accepts its documented shape', () => {
      expect(schema.parse(valid)).toEqual(valid);
    });

    it.each(objectPaths(valid).map((path): [string, Path] => [path.join('.') || 'the body', path]))(
      'refuses an unknown key in %s',
      (_where, path) => {
        const body = changedAt(valid, path, (target) => {
          target.extra = 1;
        });

        expect(schema.safeParse(body).success).toBe(false);
      },
    );

    it.each(keyPaths(valid))('refuses a body without %s', (_where, path, key) => {
      const body = changedAt(valid, path, (target) => {
        delete target[key];
      });

      expect(schema.safeParse(body).success).toBe(false);
    });

    it.each(idPaths.map((path): [string, Path] => [path.join('.'), path]))(
      'refuses %s in upper case',
      (_where, path) => {
        const key = String(path[path.length - 1]);
        const body = changedAt(valid, path.slice(0, -1), (target) => {
          target[key] = String(target[key]).toUpperCase();
        });

        expect(schema.safeParse(body).success).toBe(false);
      },
    );
  });

  it.each(['repetitions', 'weighted_repetitions', 'seconds'])(
    'a stored line can be measured in %s',
    (measure) => {
      const body = changedAt(document, ['workouts', 0, 'blocks', 0, 'lines', 0], (line) => {
        line.measure = measure;
      });

      expect(schemaDocumentSchema.parse(body)).toEqual(body);
    },
  );

  it('a stored line refuses an unknown measure', () => {
    const body = changedAt(document, ['workouts', 0, 'blocks', 0, 'lines', 0], (line) => {
      line.measure = 'kilograms';
    });

    expect(schemaDocumentSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    ['30 lines in a block', [30], true],
    ['31 lines in a block', [31], false],
  ])('a stored schema with %s parses: %s', (_case, blocks, parses) => {
    const { basedOn: _basedOn, ...stored } = schemaOf([blocks]);
    for (const line of stored.workouts.flatMap((w) => w.blocks).flatMap((b) => b.lines)) {
      Object.assign(line, { measure: 'repetitions' });
    }

    expect(schemaDocumentSchema.safeParse(stored).success).toBe(parses);
  });

  it('a view of a client with no schema has no version and no workouts', () => {
    const none = { version: null, workouts: [] };

    expect(schemaViewSchema.parse(none)).toEqual(none);
  });

  it('a view refuses an exercise of an unknown measure', () => {
    const body = changedAt(
      view,
      ['workouts', 0, 'blocks', 0, 'lines', 0, 'exercise'],
      (exercise) => {
        exercise.measure = 'metres';
      },
    );

    expect(schemaViewSchema.safeParse(body).success).toBe(false);
  });

  it('a view refuses a time saved that is not one', () => {
    const body = changedAt(view, ['version'], (version) => {
      version.savedAt = 'yesterday';
    });

    expect(schemaViewSchema.safeParse(body).success).toBe(false);
  });
});

/** The bytes of `text` in UTF-8: each byte is one `%XX` of its percent-encoding, or one character. */
function utf8Bytes(text: string): number {
  return encodeURIComponent(text).replace(/%[0-9A-F]{2}/g, '_').length;
}

const BODY_LIMIT_BYTES = 102_400;
const MARGIN_BYTES = 20_000;

describe('the largest schema', () => {
  it('fits the 100 KiB body limit with at least 20,000 bytes to spare', () => {
    const name = '€'.repeat(PLAIN_NAME_MAX_LENGTH);
    let next = 0;
    const key = () => id(next++);
    // 140 blocks hold 200 lines: the first 60 two each, the other 80 one.
    const largest = {
      basedOn: Number.MAX_SAFE_INTEGER,
      workouts: Array.from({ length: 14 }, (_w, w) => ({
        key: key(),
        name,
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        blocks: Array.from({ length: 10 }, (_b, b) => ({
          key: key(),
          name,
          lines: Array.from({ length: w * 10 + b < 60 ? 2 : 1 }, () => ({
            key: key(),
            exerciseId: key(),
            sets: 10,
            amount: 3600,
            weightKg: 499.5,
          })),
        })),
      })),
    };

    const parsed = schemaInputSchema.parse(largest);
    const lines = parsed.workouts.flatMap((w) => w.blocks).flatMap((b) => b.lines);
    const bytes = utf8Bytes(JSON.stringify(parsed));

    expect(parsed.workouts.flatMap((w) => w.blocks)).toHaveLength(140);
    expect(lines).toHaveLength(200);
    expect(bytes).toBeLessThanOrEqual(BODY_LIMIT_BYTES - MARGIN_BYTES);
  });
});
