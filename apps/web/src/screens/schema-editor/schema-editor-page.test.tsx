import {
  type ClientSummaryResponse,
  createTranslator,
  type ExerciseListResponse,
  type Language,
  type Measure,
  type MeResponse,
  type SchemaInput,
  type SchemaView,
  schemaInputSchema,
} from '@herstelcoach/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientSummaryAnswer,
  errorOf,
  exerciseListAnswer,
  fakeApi,
  meAnswer,
  pendingAnswer,
  quietClientPageAnswers,
  requestsTo,
  schemaViewAnswer,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import { momentOf } from '../client-home/when.ts';

/** A key in the database's form, fixed so that the tests read the same each run. */
function key(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const me: MeResponse = {
  id: key(900),
  name: 'Sam Proef',
  role: 'practitioner',
  isOwner: false,
  language: 'nl',
};
const sam = { id: me.id, name: me.name };
const kees = { id: key(901), name: 'Kees Kracht' };
const ina = { id: key(902), name: 'Ina Collega' };

const clientId = key(800);
const client: ClientSummaryResponse = { name: 'Chris Cliënt', state: 'active', team: [] };
const address = `/clients/${clientId}/schema`;
const schemaPath = `/api${address}`;

const bridge = {
  id: key(101),
  name: 'Glute bridge',
  archived: false,
  measure: 'repetitions',
} as const;
const squat = {
  id: key(102),
  name: 'Goblet squat',
  archived: false,
  measure: 'weighted_repetitions',
} as const;
const plank = { id: key(103), name: 'Plank', archived: true, measure: 'seconds' } as const;
// Stored as repetitions; the library has since moved it to seconds.
const sidePlank = {
  id: key(104),
  name: 'Side plank',
  archived: false,
  measure: 'seconds',
} as const;
const catCow = { id: key(105), name: 'Cat-cow', archived: false, measure: 'repetitions' } as const;
const deadBug = {
  id: key(106),
  name: 'Dead bug',
  archived: false,
  measure: 'repetitions',
} as const;

const savedAt = '2026-12-17T09:30:00.000Z';
const newerAt = '2026-12-18T07:15:00.000Z';
const mineAt = '2026-12-18T08:00:00.000Z';

/**
 * Version 4, saved by Kees: "Training A" on Monday and Thursday, with a warm-up of one bridge and a
 * strength block of a weighed squat, an archived plank and a side plank whose measure has changed
 * since; and "Mobiliteit" on no day, one cat-cow.
 */
const version4: SchemaView = {
  version: { number: 4, savedBy: kees, savedAt },
  workouts: [
    {
      key: key(1),
      name: 'Training A',
      weekdays: [1, 4],
      blocks: [
        {
          key: key(11),
          name: 'Warming-up',
          lines: [
            {
              key: key(111),
              exerciseId: bridge.id,
              measure: 'repetitions',
              sets: 2,
              amount: 12,
              weightKg: null,
              exercise: bridge,
            },
          ],
        },
        {
          key: key(12),
          name: 'Kracht',
          lines: [
            {
              key: key(121),
              exerciseId: squat.id,
              measure: 'weighted_repetitions',
              sets: 3,
              amount: 10,
              weightKg: 12.5,
              exercise: squat,
            },
            {
              key: key(122),
              exerciseId: plank.id,
              measure: 'seconds',
              sets: 2,
              amount: 30,
              weightKg: null,
              exercise: plank,
            },
            {
              key: key(123),
              exerciseId: sidePlank.id,
              measure: 'repetitions',
              sets: 3,
              amount: 10,
              weightKg: null,
              exercise: sidePlank,
            },
          ],
        },
      ],
    },
    {
      key: key(2),
      name: 'Mobiliteit',
      weekdays: [],
      blocks: [
        {
          key: key(21),
          name: 'Vloer',
          lines: [
            {
              key: key(211),
              exerciseId: catCow.id,
              measure: 'repetitions',
              sets: 1,
              amount: 8,
              weightKg: null,
              exercise: catCow,
            },
          ],
        },
      ],
    },
  ],
};

/** The input that saves `view`'s workouts unchanged, based on `basedOn`. */
function inputOf(view: SchemaView, basedOn: number | null): SchemaInput {
  return {
    basedOn,
    workouts: view.workouts.map((workout) => ({
      key: workout.key,
      name: workout.name,
      weekdays: workout.weekdays,
      blocks: workout.blocks.map((block) => ({
        key: block.key,
        name: block.name,
        lines: block.lines.map(({ key: lineKey, exerciseId, sets, amount, weightKg }) => ({
          key: lineKey,
          exerciseId,
          sets,
          amount,
          weightKg,
        })),
      })),
    })),
  };
}

/** `view` saved as version `number` by `by` at `at`. */
function savedAs(
  view: SchemaView,
  number: number,
  by: { id: string; name: string },
  at: string,
): SchemaView {
  return { ...view, version: { number, savedBy: by, savedAt: at } };
}

/** An exercise as the library lists it: by Kees, and not a favourite, unless told otherwise. */
type Listed = { id: string; name: string; measure: Measure; favourite?: boolean; creator?: string };

/** The library's list of `exercises`, unarchived, as `GET /api/exercises` answers it. */
function listOf(...exercises: Listed[]): ExerciseListResponse {
  return {
    exercises: exercises.map(({ id, name, measure, favourite = false, creator = kees.name }) => ({
      id,
      name,
      measure,
      creatorName: creator,
      video: 'none',
      favourite,
      archived: false,
    })),
  };
}

/**
 * The picker's two answers to one search: the library's unarchived exercises that hold it, and
 * Sam's own among them, which Sam made.
 */
function found(all: Listed[], own: Listed[] = []): Answer[] {
  return [
    exerciseListAnswer(listOf(...all)),
    exerciseListAnswer(listOf(...own.map((exercise) => ({ ...exercise, creator: sam.name })))),
  ];
}

const library = new Map(
  [bridge, squat, plank, sidePlank, catCow, deadBug].map((exercise) => [exercise.id, exercise]),
);
const storedMeasures = new Map(
  version4.workouts
    .flatMap((workout) => workout.blocks.flatMap((block) => block.lines))
    .map((line) => [line.key, line.measure]),
);

/**
 * The server's answer to a save: what was sent, saved by Sam as version `number` at `at`, a kept
 * line with its stored measure and a new one with its exercise's.
 */
function savedAnswer(number: number, at: string): Answer {
  return async (input, init) => {
    const sent = schemaInputSchema.parse(JSON.parse(String(init?.body)));
    const view: SchemaView = {
      version: { number, savedBy: sam, savedAt: at },
      workouts: sent.workouts.map((workout) => ({
        ...workout,
        blocks: workout.blocks.map((block) => ({
          ...block,
          lines: block.lines.map((line) => {
            const exercise = library.get(line.exerciseId);
            if (exercise === undefined) {
              throw new Error(`The test's library has no exercise ${line.exerciseId}`);
            }
            return {
              ...line,
              measure: storedMeasures.get(line.key) ?? exercise.measure,
              exercise,
            };
          }),
        })),
      })),
    };
    return schemaViewAnswer(view)(input, init);
  };
}

/**
 * The editor of the client's schema, opened by Sam in `language` (the browser preferring the other
 * one), on `view`, with the client's name; `more` answers what the editor asks after them.
 */
async function editorOf(language: Language, view: SchemaView, ...more: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer({ ...me, language }),
    schemaViewAnswer(view),
    clientSummaryAnswer(client),
    ...more,
  );
  const { router } = renderApp(address, { preferred: language === 'nl' ? 'en' : 'nl' });
  const { t } = createTranslator(language);
  const main = await screen.findByRole('main');
  await within(main).findByRole('heading', {
    level: 1,
    name: t('schemaEditor.headingOf', { name: client.name }),
  });
  // The schema is shown once it was read.
  await within(main).findByText(t('schemaEditor.clientSeesOnSave'));
  return { fake, router, main, t, user: userEvent.setup() };
}

/** What the editor asked for after it opened: the schema and the client's name. */
function afterOpening(fake: ReturnType<typeof fakeApi>): Array<[string, string]> {
  return requestsTo(fake)
    .slice(4)
    .map(({ method, path }) => [method, path]);
}

/** The schemas the editor sent, in order, each parsed with the shared schema. */
function savesIn(fake: ReturnType<typeof fakeApi>): SchemaInput[] {
  return requestsTo(fake)
    .filter(({ path, method }) => path === schemaPath && method === 'PUT')
    .map(({ body }) => schemaInputSchema.parse(body));
}

/** The table row of the line whose sets field is named for `exercise`. */
function rowOf(main: HTMLElement, exercise: string, t: ReturnType<typeof createTranslator>['t']) {
  const sets = within(main).getByRole('textbox', {
    name: t('schemaEditor.fields.sets', { name: exercise }),
  });
  const row = sets.closest('tr');
  if (row === null) {
    throw new Error(`No row holds the sets of ${exercise}`);
  }
  return row;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Clicks the button named `name` in `within`. */
async function press(
  user: ReturnType<typeof userEvent.setup>,
  scope: HTMLElement,
  name: string,
): Promise<void> {
  await user.click(within(scope).getByRole('button', { name }));
}

describe('the "Schema" entry', () => {
  it('opens the editor of the client from the client’s summary', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      clientSummaryAnswer(client),
      ...quietClientPageAnswers(),
      schemaViewAnswer(version4),
      clientSummaryAnswer(client),
    );
    const { router } = renderApp(`/clients/${clientId}`);
    const { t } = createTranslator('nl');
    const main = await screen.findByRole('main');
    await within(main).findByRole('heading', { level: 1, name: client.name });

    await userEvent
      .setup()
      .click(within(main).getByRole('link', { name: t('clientSummary.schema') }));

    expect(await within(main).findByRole('region', { name: 'Training A' })).toBeVisible();
    expect(router.state.location.pathname).toBe(address);
    expect(
      requestsTo(fake)
        .slice(5)
        .map(({ method, path }) => [method, path]),
    ).toEqual([
      ['GET', schemaPath],
      ['GET', `/api/clients/${clientId}`],
    ]);
  });
});

describe('the schema editor', () => {
  it.each([
    ['nl', '12,5'],
    ['en', '12.5'],
  ] as const)(
    'shows, in %s, under the client’s name, the workouts as sections with their days, the blocks and each line’s sets, amount with its unit and kg or a dash, and who saved the version',
    async (language, weight) => {
      const { main, t } = await editorOf(language, version4);

      expect(within(main).getByRole('heading', { level: 1 })).toHaveTextContent(
        t('schemaEditor.headingOf', { name: 'Chris Cliënt' }),
      );
      const first = within(main).getByRole('region', { name: 'Training A' });
      expect(
        within(first).getByRole('textbox', { name: t('schemaEditor.workoutName') }),
      ).toHaveValue('Training A');
      const days = within(first).getByRole('group', { name: t('schemaEditor.trainingDays') });
      expect(
        within(days)
          .getAllByRole('button', { pressed: true })
          .map((day) => day.getAttribute('aria-label')),
      ).toEqual([t('schemaEditor.weekdayNames.1'), t('schemaEditor.weekdayNames.4')]);
      expect(within(days).getAllByRole('button')).toHaveLength(7);
      const strength = within(first).getByRole('region', { name: 'Kracht' });
      expect(within(strength).getByText(t('schemaEditor.exercises', { count: 3 }))).toBeVisible();
      expect(within(main).getByRole('region', { name: 'Mobiliteit' })).toBeVisible();

      const squatRow = rowOf(main, 'Goblet squat', t);
      expect(
        within(squatRow).getByRole('textbox', {
          name: t('schemaEditor.fields.sets', { name: 'Goblet squat' }),
        }),
      ).toHaveValue('3');
      expect(
        within(squatRow).getByRole('textbox', {
          name: t('schemaEditor.fields.repetitions', { name: 'Goblet squat' }),
        }),
      ).toHaveValue('10');
      expect(within(squatRow).getByText(t('schemaEditor.units.repetitions'))).toBeVisible();
      expect(
        within(squatRow).getByRole('textbox', {
          name: t('schemaEditor.fields.kg', { name: 'Goblet squat' }),
        }),
      ).toHaveValue(weight);

      const plankRow = rowOf(main, 'Plank', t);
      expect(
        within(plankRow).getByRole('textbox', {
          name: t('schemaEditor.fields.seconds', { name: 'Plank' }),
        }),
      ).toHaveValue('30');
      expect(within(plankRow).getByText(t('schemaEditor.units.seconds'))).toBeVisible();
      expect(within(plankRow).queryByRole('textbox', { name: /kg|kilo/i })).toBeNull();
      expect(within(plankRow).getByText(t('schemaEditor.noWeight'))).toBeInTheDocument();
      expect(within(plankRow).getByText(t('schemaEditor.noWeightMark'))).toBeVisible();

      expect(
        within(main).getByText(
          t('schemaEditor.savedBy', { name: kees.name, when: momentOf(savedAt, language) }),
        ),
      ).toBeVisible();
    },
  );

  it('marks a line whose exercise is archived, and only that one', async () => {
    const { main, t } = await editorOf('nl', version4);

    expect(within(rowOf(main, 'Plank', t)).getByText(t('schemaEditor.archived'))).toBeVisible();
    for (const exercise of ['Glute bridge', 'Goblet squat', 'Side plank', 'Cat-cow']) {
      expect(within(rowOf(main, exercise, t)).queryByText(t('schemaEditor.archived'))).toBeNull();
    }
  });

  it('marks a line whose measure differs from its exercise’s, and not one whose measure matches', async () => {
    const { main, t } = await editorOf('nl', version4);

    expect(
      within(rowOf(main, 'Side plank', t)).getByText(t('schemaEditor.measureChanged')),
    ).toBeVisible();
    for (const exercise of ['Glute bridge', 'Goblet squat', 'Plank', 'Cat-cow']) {
      expect(
        within(rowOf(main, exercise, t)).queryByText(t('schemaEditor.measureChanged')),
      ).toBeNull();
    }
  });

  it('says a client with no schema has none, and a save of nothing asks for a workout', async () => {
    const { main, fake, t, user } = await editorOf('nl', { version: null, workouts: [] });

    expect(within(main).getByText(t('schemaEditor.noSchema'))).toBeVisible();
    await press(user, main, t('schemaEditor.save'));

    expect(within(main).getByText(t('schemaEditor.problems.noWorkouts'))).toBeVisible();
    expect(savesIn(fake)).toEqual([]);
  });

  it('offers nothing to save while the draft sends what the version holds, a weight written otherwise included', async () => {
    const { main, t, user } = await editorOf('nl', version4);
    const save = within(main).getByRole('button', { name: t('schemaEditor.save') });
    const kg = within(main).getByRole('textbox', {
      name: t('schemaEditor.fields.kg', { name: 'Goblet squat' }),
    });
    expect(save).toBeDisabled();
    expect(within(main).getByText(t('schemaEditor.unchanged'))).toBeVisible();

    await user.clear(kg);
    await user.type(kg, '12.50');
    expect(save).toBeDisabled();

    await user.clear(kg);
    await user.type(kg, '13');
    expect(save).toBeEnabled();
    expect(within(main).queryByText(t('schemaEditor.unchanged'))).toBeNull();
  });

  it('shows the not-found text for a client the practitioner does not reach', async () => {
    fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      errorOf('not_found'),
      errorOf('not_found'),
    );
    renderApp(address);
    const { t } = createTranslator('nl');

    expect(await screen.findByText(t('errors.not_found'))).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('schemaEditor.heading'));
    expect(screen.queryByRole('region', { name: 'Training A' })).toBeNull();
  });

  it('shows a failed reading of the schema with "try again", which reads it again', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      errorOf('unexpected'),
      clientSummaryAnswer(client),
      schemaViewAnswer(version4),
    );
    renderApp(address);
    const { t } = createTranslator('nl');
    const main = await screen.findByRole('main');

    await userEvent
      .setup()
      .click(await within(main).findByRole('button', { name: t('schemaEditor.retry') }));

    expect(await within(main).findByRole('region', { name: 'Training A' })).toBeVisible();
    expect(within(main).queryByText(t('errors.unexpected'))).toBeNull();
    expect(requestsTo(fake).filter(({ path }) => path === schemaPath)).toHaveLength(2);
  });
});

describe('an edit of the schema', () => {
  it('adds, renames, reorders and removes, sends nothing until "save", then sends the whole schema once and shows it as saved by you', async () => {
    const { main, fake, t, user } = await editorOf(
      'nl',
      version4,
      ...found([bridge, squat]),
      ...found([squat]),
    );
    const first = within(main).getByRole('region', { name: 'Training A' });

    // Renamed, the warm-up moved below the strength block, the plank removed.
    const name = within(first).getByRole('textbox', { name: t('schemaEditor.workoutName') });
    await user.clear(name);
    await user.type(name, 'Training B');
    await press(user, main, t('schemaEditor.moveUp', { name: 'Kracht' }));
    await press(user, main, t('schemaEditor.remove', { name: 'Plank' }));
    // The second workout moved above the first.
    await press(user, main, t('schemaEditor.moveUp', { name: 'Mobiliteit' }));

    // A third workout, named, on Saturday, with a block holding a squat picked by a search.
    await press(user, main, t('schemaEditor.addWorkout'));
    const third = within(main).getByRole('region', {
      name: t('schemaEditor.workout', { number: 3 }),
    });
    await user.type(
      within(third).getByRole('textbox', { name: t('schemaEditor.workoutName') }),
      'Thuis',
    );
    await press(user, third, t('schemaEditor.weekdayNames.6'));
    await press(user, third, t('schemaEditor.addBlock'));
    await user.type(
      within(third).getByRole('textbox', { name: t('schemaEditor.blockName') }),
      'Kern',
    );
    await press(user, third, t('schemaEditor.addExercise'));
    const picker = await within(main).findByRole('dialog', {
      name: t('schemaEditor.picker.heading', { block: 'Kern' }),
    });
    await within(picker).findByRole('button', {
      name: t('schemaEditor.picker.add', { name: 'Glute bridge' }),
    });
    await user.click(within(picker).getByRole('searchbox', { name: t('library.search') }));
    await user.paste('squat');
    await waitFor(() =>
      expect(
        within(picker).queryByRole('button', {
          name: t('schemaEditor.picker.add', { name: 'Glute bridge' }),
        }),
      ).toBeNull(),
    );
    await press(user, picker, t('schemaEditor.picker.add', { name: 'Goblet squat' }));
    expect(within(main).queryByRole('dialog')).toBeNull();

    // The picked squat takes its measure: weighed, so it has a weight, at the editor's defaults.
    const kg = within(third).getByRole('textbox', {
      name: t('schemaEditor.fields.kg', { name: 'Goblet squat' }),
    });
    expect(kg).toHaveValue('2');
    const sets = within(third).getByRole('textbox', {
      name: t('schemaEditor.fields.sets', { name: 'Goblet squat' }),
    });
    await user.clear(sets);
    await user.type(sets, '4');
    await user.clear(kg);
    await user.type(kg, '7,5');

    expect(savesIn(fake)).toEqual([]);
    expect(requestsTo(fake).map(({ method }) => method)).not.toContain('PUT');

    const [training, mobility] = version4.workouts;
    const [warmUp, strength] = training.blocks;
    const kept = inputOf(
      {
        version: null,
        workouts: [
          mobility,
          {
            ...training,
            name: 'Training B',
            blocks: [
              { ...strength, lines: strength.lines.filter((line) => line.exercise !== plank) },
              warmUp,
            ],
          },
        ],
      },
      4,
    );
    const sent = {
      ...kept,
      workouts: [
        ...kept.workouts,
        {
          key: expect.any(String),
          name: 'Thuis',
          weekdays: [6],
          blocks: [
            {
              key: expect.any(String),
              name: 'Kern',
              lines: [
                {
                  key: expect.any(String),
                  exerciseId: squat.id,
                  sets: 4,
                  amount: 10,
                  weightKg: 7.5,
                },
              ],
            },
          ],
        },
      ],
    };
    fake.mockImplementationOnce(savedAnswer(5, mineAt));

    await press(user, main, t('schemaEditor.save'));

    expect(
      await within(main).findByText(t('schemaEditor.savedByYou', { when: momentOf(mineAt, 'nl') })),
    ).toBeVisible();
    expect(savesIn(fake)).toEqual([sent]);
    // The keys made for the new workout, block and line are three, and new.
    const [, , made] = savesIn(fake)[0].workouts;
    const keys = new Set([made.key, made.blocks[0].key, made.blocks[0].lines[0].key]);
    expect(keys.size).toBe(3);
    // The editor shows the version just saved as opened: nothing left to save.
    expect(within(main).getByRole('button', { name: t('schemaEditor.save') })).toBeDisabled();
    expect(within(main).getByRole('region', { name: 'Training B' })).toBeVisible();
    expect(within(main).getByRole('region', { name: 'Thuis' })).toBeVisible();
  });

  it('moves a workout down, moves a line, removes a block and turns a day off, and sends that', async () => {
    const { main, fake, t, user } = await editorOf('nl', version4, savedAnswer(5, mineAt));

    await press(user, main, t('schemaEditor.moveDown', { name: 'Training A' }));
    await press(user, main, t('schemaEditor.moveDown', { name: 'Goblet squat' }));
    await press(user, main, t('schemaEditor.remove', { name: 'Warming-up' }));
    await press(
      user,
      within(main).getByRole('region', { name: 'Training A' }),
      t('schemaEditor.weekdayNames.1'),
    );
    await press(user, main, t('schemaEditor.save'));

    await within(main).findByText(t('schemaEditor.savedByYou', { when: momentOf(mineAt, 'nl') }));
    const [training, mobility] = version4.workouts;
    const [, strength] = training.blocks;
    const [squatLine, plankLine, sidePlankLine] = strength.lines;
    expect(savesIn(fake)).toEqual([
      inputOf(
        {
          version: null,
          workouts: [
            mobility,
            {
              ...training,
              weekdays: [4],
              blocks: [{ ...strength, lines: [plankLine, squatLine, sidePlankLine] }],
            },
          ],
        },
        4,
      ),
    ]);
  });

  it('removes a workout, and sends the schema without it', async () => {
    const { main, fake, t, user } = await editorOf('nl', version4, savedAnswer(5, mineAt));

    await press(user, main, t('schemaEditor.remove', { name: 'Mobiliteit' }));
    expect(within(main).queryByRole('region', { name: 'Mobiliteit' })).toBeNull();
    await press(user, main, t('schemaEditor.save'));

    await within(main).findByText(t('schemaEditor.savedByYou', { when: momentOf(mineAt, 'nl') }));
    const [training] = version4.workouts;
    expect(savesIn(fake)).toEqual([inputOf({ version: null, workouts: [training] }, 4)]);
  });

  it('sends one save when "save" is pressed twice', async () => {
    const { main, fake, t, user } = await editorOf('nl', version4, pendingAnswer);
    const sets = within(main).getByRole('textbox', {
      name: t('schemaEditor.fields.sets', { name: 'Glute bridge' }),
    });
    await user.clear(sets);
    await user.type(sets, '3');

    await user.dblClick(within(main).getByRole('button', { name: t('schemaEditor.save') }));

    expect(within(main).getByRole('button', { name: t('schemaEditor.saving') })).toBeDisabled();
    expect(savesIn(fake)).toHaveLength(1);
  });

  it('does not send a schema that cannot be saved, and says why at each place', async () => {
    const { main, fake, t, user } = await editorOf('nl', version4);
    const first = within(main).getByRole('region', { name: 'Training A' });

    await user.clear(within(first).getByRole('textbox', { name: t('schemaEditor.workoutName') }));
    await press(user, main, t('schemaEditor.remove', { name: 'Glute bridge' }));
    const field = (kind: string) =>
      within(main).getByRole('textbox', {
        name: t(`schemaEditor.fields.${kind}`, { name: 'Goblet squat' }),
      });
    for (const [kind, text] of [
      ['sets', '11'],
      ['repetitions', '0'],
      ['kg', '0,3'],
    ]) {
      await user.clear(field(kind));
      await user.type(field(kind), text);
    }
    await press(user, main, t('schemaEditor.addWorkout'));

    await press(user, main, t('schemaEditor.save'));

    expect(within(main).getByText(t('schemaEditor.notSaved'))).toBeVisible();
    const unnamed = within(main).getByRole('region', {
      name: t('schemaEditor.workout', { number: 1 }),
    });
    expect(within(unnamed).getAllByText(t('schemaEditor.problems.nameMissing'))).toHaveLength(1);
    expect(
      within(unnamed).getByRole('textbox', { name: t('schemaEditor.workoutName') }),
    ).toHaveAttribute('aria-invalid', 'true');
    const warmUp = within(unnamed).getByRole('region', { name: 'Warming-up' });
    expect(within(warmUp).getByText(t('schemaEditor.problems.noLines'))).toBeVisible();
    const squatRow = rowOf(main, 'Goblet squat', t);
    expect(within(squatRow).getByText(t('schemaEditor.problems.prescription'))).toBeVisible();
    for (const kind of ['sets', 'repetitions', 'kg']) {
      expect(field(kind)).toHaveAttribute('aria-invalid', 'true');
    }
    const plankRow = rowOf(main, 'Plank', t);
    expect(within(plankRow).queryByText(t('schemaEditor.problems.prescription'))).toBeNull();
    const added = within(main).getByRole('region', {
      name: t('schemaEditor.workout', { number: 3 }),
    });
    expect(within(added).getByText(t('schemaEditor.problems.nameMissing'))).toBeVisible();
    expect(within(added).getByText(t('schemaEditor.problems.noBlocks'))).toBeVisible();
    // Mobility has nothing wrong.
    const mobility = within(main).getByRole('region', { name: 'Mobiliteit' });
    for (const problem of ['nameMissing', 'noBlocks', 'noLines', 'prescription']) {
      expect(within(mobility).queryByText(t(`schemaEditor.problems.${problem}`))).toBeNull();
    }
    expect(
      within(mobility)
        .getAllByRole('textbox')
        .filter((input) => input.getAttribute('aria-invalid') === 'true'),
    ).toEqual([]);
    expect(savesIn(fake)).toEqual([]);
  });

  it('refuses a workout’s and a block’s name over 80 characters, and a block with no name, each at its place', async () => {
    const { main, fake, t, user } = await editorOf('nl', version4);
    const long = 'x'.repeat(81);
    const mobility = within(main).getByRole('region', { name: 'Mobiliteit' });
    const floor = within(mobility).getByRole('region', { name: 'Vloer' });
    await user.click(within(floor).getByRole('textbox', { name: t('schemaEditor.blockName') }));
    await user.paste(long);
    const workoutName = within(mobility).getByRole('textbox', {
      name: t('schemaEditor.workoutName'),
    });
    await user.click(workoutName);
    await user.paste(long);
    const strength = within(main).getByRole('region', { name: 'Kracht' });
    await user.clear(within(strength).getByRole('textbox', { name: t('schemaEditor.blockName') }));

    await press(user, main, t('schemaEditor.save'));

    // The workout's own name, and its block's.
    expect(within(mobility).getAllByText(t('schemaEditor.problems.nameRefused'))).toHaveLength(2);
    expect(within(floor).getAllByText(t('schemaEditor.problems.nameRefused'))).toHaveLength(1);
    expect(workoutName).toHaveAttribute('aria-invalid', 'true');
    expect(
      within(floor).getByRole('textbox', { name: t('schemaEditor.blockName') }),
    ).toHaveAttribute('aria-invalid', 'true');
    expect(within(strength).getByText(t('schemaEditor.problems.nameMissing'))).toBeVisible();
    expect(strength).toHaveAccessibleName(t('schemaEditor.block', { number: 2 }));
    expect(savesIn(fake)).toEqual([]);
  });

  it('says a limit was passed at the workout, the block and the schema it concerns', async () => {
    const big = bigView();
    const { main, fake, t, user } = await editorOf('nl', big, ...found([bridge]));
    const large = within(main).getByRole('region', { name: 'Groot' });
    const thirty = within(main).getByRole('region', { name: 'Dertig' });

    await press(user, large, t('schemaEditor.addBlock'));
    await press(user, thirty, t('schemaEditor.addExercise'));
    const picker = await within(main).findByRole('dialog');
    await user.click(
      await within(picker).findByRole('button', {
        name: t('schemaEditor.picker.add', { name: 'Glute bridge' }),
      }),
    );
    await press(user, main, t('schemaEditor.addWorkout'));
    await press(user, main, t('schemaEditor.save'));

    expect(
      within(large).getByText(t('schemaEditor.problems.tooMany.blocksInWorkout', { max: 10 })),
    ).toBeVisible();
    expect(
      within(thirty).getByText(t('schemaEditor.problems.tooMany.linesInBlock', { max: 30 })),
    ).toBeVisible();
    const schemaLimit = within(main).getByText(
      t('schemaEditor.problems.tooMany.workouts', { max: 14 }),
    );
    expect(schemaLimit.closest('section')).toBeNull();
    expect(savesIn(fake)).toEqual([]);
  }, 30_000);

  it('answers values the server refused with the hint, with no "try again"', async () => {
    const { main, fake, t, user } = await editorOf('nl', version4, errorOf('invalid_input'));
    const sets = within(main).getByRole('textbox', {
      name: t('schemaEditor.fields.sets', { name: 'Glute bridge' }),
    });
    await user.clear(sets);
    await user.type(sets, '3');

    await press(user, main, t('schemaEditor.save'));

    expect(await within(main).findByText(t('schemaEditor.notAccepted'))).toBeVisible();
    expect(within(main).queryByRole('button', { name: t('schemaEditor.tryAgain') })).toBeNull();
    expect(sets).toHaveValue('3');
    expect(savesIn(fake)).toHaveLength(1);
  });

  it('offers "try again" when no answer came, which sends the same schema again', async () => {
    const { main, fake, t, user } = await editorOf(
      'nl',
      version4,
      errorOf('unexpected'),
      savedAnswer(5, mineAt),
    );
    const sets = within(main).getByRole('textbox', {
      name: t('schemaEditor.fields.sets', { name: 'Glute bridge' }),
    });
    await user.clear(sets);
    await user.type(sets, '3');
    await press(user, main, t('schemaEditor.save'));

    await user.click(await within(main).findByRole('button', { name: t('schemaEditor.tryAgain') }));

    expect(
      await within(main).findByText(t('schemaEditor.savedByYou', { when: momentOf(mineAt, 'nl') })),
    ).toBeVisible();
    const [one, two] = savesIn(fake);
    expect(two).toEqual(one);
    expect(one.workouts[0].blocks[0].lines[0].sets).toBe(3);
  });
});

describe('the exercise picker', () => {
  /** The editor of version 4 with the picker opened for the warm-up, answered by `answers`. */
  async function pickerOf(...answers: Answer[]) {
    const opened = await editorOf('nl', version4, ...answers);
    const { main, t, user } = opened;
    const warmUp = within(main).getByRole('region', { name: 'Warming-up' });
    const add = within(warmUp).getByRole('button', { name: t('schemaEditor.addExercise') });
    await user.click(add);
    const picker = await within(main).findByRole('dialog', {
      name: t('schemaEditor.picker.heading', { block: 'Warming-up' }),
    });
    return { ...opened, warmUp, add, picker };
  }

  it('groups the practitioner’s own exercises and favourites above the organisation’s, naming a colleague as the maker', async () => {
    const { picker, t } = await pickerOf(
      ...found(
        [{ ...bridge, creator: sam.name }, { ...squat, favourite: true }, deadBug],
        [bridge],
      ),
    );

    const mine = await within(picker).findByRole('list', { name: t('schemaEditor.picker.mine') });
    const organisation = within(picker).getByRole('list', {
      name: t('schemaEditor.picker.organisation'),
    });
    expect(
      within(mine)
        .getAllByRole('button')
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual([
      t('schemaEditor.picker.add', { name: 'Glute bridge' }),
      t('schemaEditor.picker.add', { name: 'Goblet squat' }),
    ]);
    expect(within(mine).getByText(t('measures.repetitions'))).toBeVisible();
    expect(
      within(mine).getByText(
        t('schemaEditor.picker.detail', {
          measure: t('measures.weighted_repetitions'),
          creator: kees.name,
        }),
      ),
    ).toBeVisible();
    expect(within(organisation).getAllByRole('button')).toHaveLength(1);
    expect(
      within(organisation).getByText(
        t('schemaEditor.picker.detail', { measure: t('measures.repetitions'), creator: kees.name }),
      ),
    ).toBeVisible();
  });

  it('asks for what is typed in the search, encoded, among all and among the practitioner’s own', async () => {
    const { picker, fake, t, user } = await pickerOf(...found([bridge]), ...found([]));
    await within(picker).findByRole('button', {
      name: t('schemaEditor.picker.add', { name: 'Glute bridge' }),
    });
    expect(within(picker).getByRole('searchbox', { name: t('library.search') })).toHaveFocus();
    // Sam made none of them and marked none a favourite: the organisation's alone.
    expect(within(picker).queryByRole('list', { name: t('schemaEditor.picker.mine') })).toBeNull();
    expect(
      within(picker).getByRole('list', { name: t('schemaEditor.picker.organisation') }),
    ).toBeVisible();

    await user.click(within(picker).getByRole('searchbox', { name: t('library.search') }));
    await user.paste('a b');

    expect(await within(picker).findByText(t('library.empty'))).toBeVisible();
    expect(afterOpening(fake)).toEqual([
      ['GET', '/api/exercises?filter=all'],
      ['GET', '/api/exercises?filter=mine'],
      ['GET', '/api/exercises?filter=all&search=a%20b'],
      ['GET', '/api/exercises?filter=mine&search=a%20b'],
    ]);
  });

  it.each([
    ['"close"', 'close'],
    ['Escape', 'escape'],
  ] as const)(
    'is left by %s with the draft as it was, the focus back on "add exercise"',
    async (_, how) => {
      const { main, picker, warmUp, add, t, user } = await pickerOf(...found([bridge, squat]));
      await within(picker).findByRole('button', {
        name: t('schemaEditor.picker.add', { name: 'Goblet squat' }),
      });

      if (how === 'close') {
        await press(user, picker, t('schemaEditor.picker.close'));
      } else {
        await user.keyboard('{Escape}');
      }

      expect(within(main).queryByRole('dialog')).toBeNull();
      expect(add).toHaveFocus();
      expect(within(warmUp).getByText(t('schemaEditor.exercises', { count: 1 }))).toBeVisible();
      expect(within(main).getByRole('button', { name: t('schemaEditor.save') })).toBeDisabled();
    },
  );

  it('shows a failed load with "try again", which asks again', async () => {
    const { picker, t, user } = await pickerOf(
      errorOf('unexpected'),
      exerciseListAnswer(listOf()),
      ...found([bridge]),
    );

    await user.click(await within(picker).findByRole('button', { name: t('library.retry') }));

    expect(
      await within(picker).findByRole('button', {
        name: t('schemaEditor.picker.add', { name: 'Glute bridge' }),
      }),
    ).toBeVisible();
  });
});

describe('a save that meets a newer version', () => {
  /**
   * Version 5 as Ina saved it: the plank unarchived, and the squat moved to plain repetitions in
   * the library since; the workout renamed and the squat's weight 10.
   */
  const version5: SchemaView = (() => {
    const [training, mobility] = version4.workouts;
    const [warmUp, strength] = training.blocks;
    const [squatLine, plankLine, sidePlankLine] = strength.lines;
    return savedAs(
      {
        version: null,
        workouts: [
          {
            ...training,
            name: 'Training A (Ina)',
            blocks: [
              warmUp,
              {
                ...strength,
                lines: [
                  {
                    ...squatLine,
                    weightKg: 10,
                    exercise: { ...squat, measure: 'repetitions' },
                  },
                  { ...plankLine, exercise: { ...plank, archived: false } },
                  sidePlankLine,
                ],
              },
            ],
          },
          mobility,
        ],
      },
      5,
      ina,
      newerAt,
    );
  })();

  /** The editor of version 4 with the squat's weight changed to 15, saved, meeting `reread`. */
  async function savedOnto(reread: Answer, ...more: Answer[]) {
    const opened = await editorOf('nl', version4, errorOf('conflict'), reread, ...more);
    const { main, t, user } = opened;
    const kg = within(main).getByRole('textbox', {
      name: t('schemaEditor.fields.kg', { name: 'Goblet squat' }),
    });
    await user.clear(kg);
    await user.type(kg, '15');
    await press(user, main, t('schemaEditor.save'));
    return { ...opened, kg };
  }

  /** As `savedOnto`, the schema read again holding version 5. */
  async function conflicted(...more: Answer[]) {
    const opened = await savedOnto(schemaViewAnswer(version5), ...more);
    await within(opened.main).findByText(
      opened.t('schemaEditor.conflictNewer', { name: ina.name, when: momentOf(newerAt, 'nl') }),
    );
    return opened;
  }

  it('keeps the draft, reads the schema again, and names who saved the newer version and when', async () => {
    const { main, fake, t, kg } = await conflicted();

    expect(kg).toHaveValue('15');
    expect(within(main).getByRole('region', { name: 'Training A' })).toBeVisible();
    expect(within(main).queryByRole('region', { name: 'Training A (Ina)' })).toBeNull();
    expect(afterOpening(fake)).toEqual([
      ['PUT', schemaPath],
      ['GET', schemaPath],
    ]);
    expect(
      within(main).getByRole('button', { name: t('schemaEditor.saveMineOver') }),
    ).toBeVisible();
    expect(within(main).getByRole('button', { name: t('schemaEditor.discardMine') })).toBeVisible();
  });

  it('keeps the draft on screen when the schema cannot be read again, and "try again" then brings the choices', async () => {
    const { main, t, user, kg } = await savedOnto(
      errorOf('unexpected'),
      schemaViewAnswer(version5),
    );

    const retry = await within(main).findByRole('button', { name: t('schemaEditor.retry') });
    expect(within(main).getByText(t('errors.unexpected'))).toBeVisible();
    expect(within(main).getByText(t('schemaEditor.conflictUnread'))).toBeVisible();
    expect(kg).toBeVisible();
    expect(kg).toHaveValue('15');

    await user.click(retry);

    expect(
      await within(main).findByText(
        t('schemaEditor.conflictNewer', { name: ina.name, when: momentOf(newerAt, 'nl') }),
      ),
    ).toBeVisible();
    expect(kg).toHaveValue('15');
    expect(within(main).queryByText(t('errors.unexpected'))).toBeNull();
    expect(within(main).queryByText(t('schemaEditor.conflictUnread'))).toBeNull();
  });

  it('brings the archived and "measure changed" marks up to the copy read again', async () => {
    const { main, t } = await conflicted();

    expect(within(rowOf(main, 'Plank', t)).queryByText(t('schemaEditor.archived'))).toBeNull();
    expect(
      within(rowOf(main, 'Goblet squat', t)).getByText(t('schemaEditor.measureChanged')),
    ).toBeVisible();
  });

  it('"save mine over it" sends the same draft based on the newer number, and shows it saved', async () => {
    const { main, fake, t, user } = await conflicted(savedAnswer(6, mineAt));

    await press(user, main, t('schemaEditor.saveMineOver'));

    expect(
      await within(main).findByText(t('schemaEditor.savedByYou', { when: momentOf(mineAt, 'nl') })),
    ).toBeVisible();
    const [first, second] = savesIn(fake);
    expect(first.basedOn).toBe(4);
    expect(second).toEqual({ ...first, basedOn: 5 });
    expect(second.workouts[0].blocks[1].lines[0].weightKg).toBe(15);
    expect(within(main).queryByRole('button', { name: t('schemaEditor.saveMineOver') })).toBeNull();
  });

  it('offers the choices again when "save mine over it" meets a third version, and then sends over that one', async () => {
    const { main, fake, t, user } = await conflicted(
      errorOf('conflict'),
      schemaViewAnswer(savedAs(version5, 6, kees, mineAt)),
      savedAnswer(7, mineAt),
    );

    await press(user, main, t('schemaEditor.saveMineOver'));
    await within(main).findByText(
      t('schemaEditor.conflictNewer', { name: kees.name, when: momentOf(mineAt, 'nl') }),
    );
    await press(user, main, t('schemaEditor.saveMineOver'));

    expect(
      await within(main).findByText(t('schemaEditor.savedByYou', { when: momentOf(mineAt, 'nl') })),
    ).toBeVisible();
    expect(savesIn(fake).map(({ basedOn }) => basedOn)).toEqual([4, 5, 6]);
    expect(within(main).queryByText(t('schemaEditor.conflictArchived'))).toBeNull();
  });

  it('"discard mine and open the newest" opens the newer version and sends nothing', async () => {
    const { main, fake, t, user } = await conflicted();

    await press(user, main, t('schemaEditor.discardMine'));

    expect(
      within(main).getByRole('textbox', {
        name: t('schemaEditor.fields.kg', { name: 'Goblet squat' }),
      }),
    ).toHaveValue('10');
    expect(within(main).getByRole('region', { name: 'Training A (Ina)' })).toBeVisible();
    expect(
      within(main).getByText(
        t('schemaEditor.savedBy', { name: ina.name, when: momentOf(newerAt, 'nl') }),
      ),
    ).toBeVisible();
    expect(within(main).queryByRole('button', { name: t('schemaEditor.saveMineOver') })).toBeNull();
    expect(within(main).getByRole('button', { name: t('schemaEditor.save') })).toBeDisabled();
    expect(savesIn(fake)).toHaveLength(1);
  });
});

describe('a save that meets an exercise archived after it was picked', () => {
  /** Version 4 with a dead bug added to the warm-up, saved, meeting `conflict` and version 4 again. */
  async function savedWithDeadBug(library: Answer, ...more: Answer[]) {
    const opened = await editorOf(
      'nl',
      version4,
      ...found([bridge, deadBug]),
      errorOf('conflict'),
      schemaViewAnswer(version4),
      library,
      ...more,
    );
    const { main, t, user } = opened;
    const warmUp = within(main).getByRole('region', { name: 'Warming-up' });
    await press(user, warmUp, t('schemaEditor.addExercise'));
    const picker = await within(main).findByRole('dialog');
    await user.click(
      await within(picker).findByRole('button', {
        name: t('schemaEditor.picker.add', { name: 'Dead bug' }),
      }),
    );
    expect(within(rowOf(main, 'Dead bug', t)).queryByText(t('schemaEditor.archived'))).toBeNull();
    await press(user, main, t('schemaEditor.save'));
    return opened;
  }

  it('reads the library again and marks each added line whose exercise is no longer in it', async () => {
    const { main, fake, t } = await savedWithDeadBug(
      exerciseListAnswer(listOf(bridge, squat, sidePlank, catCow)),
    );

    expect(await within(main).findByText(t('schemaEditor.conflictArchived'))).toBeVisible();
    await waitFor(() =>
      expect(
        within(rowOf(main, 'Dead bug', t)).getByText(t('schemaEditor.archived')),
      ).toBeVisible(),
    );
    expect(
      within(rowOf(main, 'Glute bridge', t)).queryByText(t('schemaEditor.archived')),
    ).toBeNull();
    expect(within(main).queryByRole('button', { name: t('schemaEditor.saveMineOver') })).toBeNull();
    expect(afterOpening(fake)).toEqual([
      ['GET', '/api/exercises?filter=all'],
      ['GET', '/api/exercises?filter=mine'],
      ['PUT', schemaPath],
      ['GET', schemaPath],
      ['GET', '/api/exercises?filter=all'],
    ]);
  });

  it('takes no notice of the library’s answer once a later save was made', async () => {
    let answerLibrary: (response: Response) => void = () => {};
    const held: Answer = () =>
      new Promise<Response>((resolve) => {
        answerLibrary = resolve;
      });
    const { main, t, user } = await savedWithDeadBug(held, savedAnswer(5, mineAt));
    await within(main).findByText(t('schemaEditor.conflictArchived'));

    await press(user, main, t('schemaEditor.save'));
    await within(main).findByText(t('schemaEditor.savedByYou', { when: momentOf(mineAt, 'nl') }));
    const late = await exerciseListAnswer(listOf(bridge, squat, sidePlank, catCow))();
    await act(async () => {
      answerLibrary(late);
    });

    expect(within(main).queryByText(t('schemaEditor.conflictArchived'))).toBeNull();
    expect(within(rowOf(main, 'Dead bug', t)).queryByText(t('schemaEditor.archived'))).toBeNull();
  });

  it('says so when the library cannot be read again, and marks nothing it cannot know', async () => {
    const { main, t } = await savedWithDeadBug(errorOf('unexpected'));

    expect(await within(main).findByText(t('errors.unexpected'))).toBeVisible();
    expect(within(main).getByText(t('schemaEditor.conflictArchived'))).toBeVisible();
    expect(within(rowOf(main, 'Dead bug', t)).queryByText(t('schemaEditor.archived'))).toBeNull();
    expect(within(main).getByRole('button', { name: t('schemaEditor.save') })).toBeEnabled();
  });
});

/**
 * A schema at its limits, each line a bridge: "Groot", ten blocks of ten lines; "Lang", a block
 * "Dertig" of thirty lines and five of ten; and twelve workouts of one line; 192 lines in all.
 */
function bigView(): SchemaView {
  let next = 10_000;
  const line = () => ({
    key: key(next++),
    exerciseId: bridge.id,
    measure: 'repetitions' as const,
    sets: 1,
    amount: 10,
    weightKg: null,
    exercise: bridge,
  });
  const block = (name: string, lines: number) => ({
    key: key(next++),
    name,
    lines: Array.from({ length: lines }, line),
  });
  const workout = (name: string, blocks: ReturnType<typeof block>[]) => ({
    key: key(next++),
    name,
    weekdays: [],
    blocks,
  });
  return {
    version: { number: 1, savedBy: kees, savedAt },
    workouts: [
      workout(
        'Groot',
        Array.from({ length: 10 }, (_, n) => block(`Deel ${n + 1}`, 10)),
      ),
      workout('Lang', [
        block('Dertig', 30),
        ...Array.from({ length: 5 }, (_, n) => block(`Stuk ${n + 1}`, 10)),
      ]),
      ...Array.from({ length: 12 }, (_, n) => workout(`Kort ${n + 1}`, [block('Enig', 1)])),
    ],
  };
}
