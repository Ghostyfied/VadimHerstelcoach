import { randomUUID } from 'node:crypto';
import {
  type Measure,
  type SchemaInput,
  type SchemaView,
  schemaViewSchema,
} from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { type TestClock, testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRow,
  ownerRows,
  refusedInAFailedTransaction,
  untilALockIsAwaited,
} from '../../test-support/databases.ts';
import {
  type Exercise,
  makeAccount,
  makeExercise,
  makeMembership,
  twoOrganisations,
} from '../../test-support/factories.ts';
import {
  appWithRecordingMailer,
  bothOf,
  expectNoAuditEntryAfterEachTest,
  expectRefused,
} from '../../test-support/route-tests.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { saveSchema, schemaView } from './client-schema.service.ts';

// No route of this file writes to the audit log.
expectNoAuditEntryAfterEachTest();

const moment = new Date('2026-12-17T09:00:00.000Z');
const archivedAt = new Date('2026-11-01T09:00:00.000Z');
const hour = 60 * 60_000;
// The largest number the database's `integer` column holds, which a version number may reach.
const largestVersionNumber = 2_147_483_647;

/**
 * Two organisations. In the first: Robin, a client, signed in, whose team has two members, Bo and
 * Cor, signed in; Olle, a practitioner on no team; the owner, on no team; Ab, another client. Bo
 * made four exercises: a squat counted in repetitions, a leg press with weight, a plank in seconds,
 * and an archived push-up. In the second: Els, a practitioner, a member of Eva's team, with an
 * exercise of her own.
 */
async function practice(clock: TestClock) {
  const [first, second] = await twoOrganisations();
  const self = await signInAs(first, 'client', { clock, account: { name: 'Robin Cliënt' } });
  const member = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Bo Lid' },
  });
  const colleague = await signInAs(first, 'practitioner', {
    clock,
    memberOf: self.account,
    account: { name: 'Cor Collega' },
  });
  const outsider = await signInAs(first, 'practitioner', {
    clock,
    account: { name: 'Olle Buiten' },
  });
  const owner = await signInAs(first, 'owner', {
    clock,
    secondStepAt: moment,
    account: { name: 'Olga Eigenaar' },
  });
  const anotherClient = await signInAs(first, 'client', { clock, account: { name: 'Ab Ander' } });
  const squat = await makeExercise(member.account, { name: 'Kniebuiging' });
  const press = await makeExercise(member.account, {
    name: 'Beenpers',
    measure: 'weighted_repetitions',
  });
  const plank = await makeExercise(member.account, { name: 'Plank', measure: 'seconds' });
  const archived = await makeExercise(member.account, { name: 'Opdrukken', archivedAt });
  const elsewhereClient = await makeAccount(second, { role: 'client', name: 'Eva Elders' });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: elsewhereClient,
    account: { name: 'Els Elders' },
  });
  const elsewhereExercise = await makeExercise(elsewhere.account, { name: 'Opstappen' });
  return {
    first,
    second,
    self,
    member,
    colleague,
    outsider,
    owner,
    anotherClient,
    squat,
    press,
    plank,
    archived,
    elsewhereClient,
    elsewhere,
    elsewhereExercise,
  };
}

type World = Awaited<ReturnType<typeof practice>>;
type Line = SchemaInput['workouts'][number]['blocks'][number]['lines'][number];

const setUp = (clock: TestClock) => appWithRecordingMailer(clock);

const schemaOf = (clientId: string): string => `/api/clients/${clientId}/schema`;

/** A line of `exercise`: 3 × 10, with 20 kg when the exercise is weighed; a new key. */
const lineOf = (exercise: Pick<Exercise, 'id' | 'measure'>, fields: Partial<Line> = {}): Line => ({
  key: randomUUID(),
  exerciseId: exercise.id,
  sets: 3,
  amount: 10,
  weightKg: exercise.measure === 'weighted_repetitions' ? 20 : null,
  ...fields,
});

/** A schema of one workout, on Monday and Thursday, of one block holding `lines`; new keys. */
const inputOf = (basedOn: number | null, lines: Line[]): SchemaInput => ({
  basedOn,
  workouts: [
    {
      key: randomUUID(),
      name: 'Training A',
      weekdays: [1, 4],
      blocks: [{ key: randomUUID(), name: 'Kracht', lines }],
    },
  ],
});

/** Robin's schema of a squat, a leg press of 22.5 kg and a plank of 45 seconds. */
const threeLines = (w: World, basedOn: number | null = null): SchemaInput =>
  inputOf(basedOn, [
    lineOf(w.squat),
    lineOf(w.press, { weightKg: 22.5 }),
    lineOf(w.plank, { amount: 45 }),
  ]);

/** `input` as saved on top of `basedOn` instead. */
const rebased = (input: SchemaInput, basedOn: number | null): SchemaInput => ({
  ...input,
  basedOn,
});

/**
 * The workouts of `input` as the view answers them: each line with the measure it was saved with —
 * its exercise's now, unless `saved` names another — and its exercise as the library holds it now.
 */
function workoutsOf(
  input: SchemaInput,
  library: readonly Pick<Exercise, 'id' | 'name' | 'measure' | 'archivedAt'>[],
  saved: Readonly<Record<string, Measure>> = {},
): SchemaView['workouts'] {
  const now = new Map(library.map((exercise) => [exercise.id, exercise]));
  return input.workouts.map((workout) => ({
    ...workout,
    blocks: workout.blocks.map((block) => ({
      ...block,
      lines: block.lines.map((line) => {
        const exercise = now.get(line.exerciseId);
        if (exercise === undefined) {
          throw new Error('The test names an exercise it did not give.');
        }
        return {
          ...line,
          measure: saved[line.key] ?? exercise.measure,
          exercise: {
            id: exercise.id,
            name: exercise.name,
            archived: exercise.archivedAt !== null,
            measure: exercise.measure,
          },
        };
      }),
    })),
  }));
}

/** The document stored for `workouts`: the view's lines without their exercise. */
const documentOf = (workouts: SchemaView['workouts']) => ({
  workouts: workouts.map((workout) => ({
    ...workout,
    blocks: workout.blocks.map((block) => ({
      ...block,
      lines: block.lines.map(({ exercise: _exercise, ...line }) => line),
    })),
  })),
});

/** The response's body, parsed with the shared view schema; the status must be 200. */
async function viewIn(response: Response): Promise<SchemaView> {
  expect(response.status).toBe(200);
  return schemaViewSchema.parse(await response.json());
}

/** Robin's versions, by number, as the owner role sees them. */
const versionsOfRobin = async (w: World) =>
  (await ownerRows('schema_versions', w.first))
    .filter((row) => row.client_account_id === w.self.account.id)
    .sort((one, other) => Number(one.number) - Number(other.number));

type Caller = readonly [string, number, string, (w: World) => string | undefined];

// Kind B, about Robin: callers 2, 3, 6 and 7 of the matrix, and any other client.
const kindBRefused: readonly Caller[] = [
  [
    'a practitioner of the organisation not on the team',
    404,
    'not_found',
    (w) => w.outsider.cookie,
  ],
  ['a practitioner of another organisation', 404, 'not_found', (w) => w.elsewhere.cookie],
  ['a client who is not Robin', 404, 'not_found', (w) => w.anotherClient.cookie],
  ['nobody signed in', 401, 'not_signed_in', () => undefined],
  ['the owner, not on the team', 404, 'not_found', (w) => w.owner.cookie],
];

describe('the schema routes, for the callers of kind B', () => {
  it.each(
    kindBRefused.flatMap(([who, status, code, cookieOf]) =>
      (['GET', 'PUT'] as const).map((method) => ({ method, who, status, code, cookieOf })),
    ),
  )(
    "answers $method of Robin's schema for $who with $status $code, naming nothing of it and changing nothing",
    async ({ method, status, code, cookieOf }) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      await viewIn(
        await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, threeLines(w)),
      );
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        method,
        schemaOf(w.self.account.id),
        cookieOf(w),
        threeLines(w, 1),
      );

      await expectRefused(response.clone(), status, code);
      const text = await response.text();
      for (const name of ['Training A', 'Kracht', 'Kniebuiging', 'Bo Lid']) {
        expect(text).not.toContain(name);
      }
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The route is there: a member is served by it.
      expect(
        (await routes.call(method, schemaOf(w.self.account.id), w.member.cookie, threeLines(w, 1)))
          .status,
      ).toBe(200);
    },
  );

  it.each(['GET', 'PUT'] as const)(
    'answers %s not_allowed to the client about their own schema, and not_found to them for a text that is no id, changing nothing',
    async (method) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call(method, schemaOf(w.self.account.id), w.self.cookie, threeLines(w)),
        403,
        'not_allowed',
      );
      await expectRefused(
        await routes.call(method, schemaOf('abc'), w.self.cookie, threeLines(w)),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );

  it('answers the access check before the body: not_found to a practitioner not on the team and not_allowed to the client, each sending a body that is not JSON or not a schema', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    for (const body of ['not json', { basedOn: 'one' }]) {
      await expectRefused(
        await routes.call('PUT', schemaOf(w.self.account.id), w.outsider.cookie, body),
        404,
        'not_found',
      );
      await expectRefused(
        await routes.call('PUT', schemaOf(w.self.account.id), w.self.cookie, body),
        403,
        'not_allowed',
      );
    }
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it.each([
    ['abc, a text that is not an id', () => 'abc'],
    ["Robin's id in upper case", (w: World) => w.self.account.id.toUpperCase()],
    ['an unknown id', () => randomUUID()],
    ["another organisation's client", (w: World) => w.elsewhereClient.id],
    ['a practitioner of the organisation', (w: World) => w.colleague.account.id],
  ])(
    'answers not_found to a member for %s in the path, reading and saving, changing nothing',
    async (_what, idOf) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      await expectRefused(
        await routes.call('GET', schemaOf(idOf(w)), w.member.cookie),
        404,
        'not_found',
      );
      await expectRefused(
        await routes.call('PUT', schemaOf(idOf(w)), w.member.cookie, threeLines(w)),
        404,
        'not_found',
      );
      expect(await bothOf(w.first, w.second)).toEqual(before);
    },
  );
});

describe('GET /api/clients/:clientId/schema', () => {
  it('answers a client with no schema no version and no workouts, though another client of the organisation has one', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const other = await makeAccount(w.first, { role: 'client', name: 'Ola Ander' });
    await makeMembership(other, w.member.account);
    const routes = await setUp(clock);
    await viewIn(await routes.call('PUT', schemaOf(other.id), w.member.cookie, threeLines(w)));
    const before = await bothOf(w.first, w.second);

    const view = await viewIn(
      await routes.call('GET', schemaOf(w.self.account.id), w.member.cookie),
    );

    expect(view).toEqual({ version: null, workouts: [] });
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it("answers the newest version after a later save, with its saver's name and time, leaving the earlier version's row as it was", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const firstInput = threeLines(w);
    await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, firstInput),
    );
    const [firstRow] = await versionsOfRobin(w);
    clock.advance(hour);
    const secondInput = inputOf(1, [lineOf(w.plank, { sets: 2, amount: 60 })]);
    await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.colleague.cookie, secondInput),
    );

    const view = await viewIn(
      await routes.call('GET', schemaOf(w.self.account.id), w.member.cookie),
    );

    expect(view).toEqual({
      version: {
        number: 2,
        savedBy: { id: w.colleague.account.id, name: 'Cor Collega' },
        savedAt: new Date(moment.getTime() + hour).toISOString(),
      },
      workouts: workoutsOf(secondInput, [w.plank]),
    });
    expect(await ownerRow('schema_versions', String(firstRow?.id))).toEqual(firstRow);
  });
});

describe('PUT /api/clients/:clientId/schema', () => {
  it("saves a first schema as version 1, saved by the member now, each line with its exercise's measure, and answers it as GET reads it", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);
    const input = threeLines(w);

    const view = await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, input),
    );

    const workouts = workoutsOf(input, [w.squat, w.press, w.plank]);
    expect(view).toEqual({
      version: {
        number: 1,
        savedBy: { id: w.member.account.id, name: 'Bo Lid' },
        savedAt: moment.toISOString(),
      },
      workouts,
    });
    const rows = await versionsOfRobin(w);
    expect(rows).toEqual([
      expect.objectContaining({
        organisation_id: w.first.id,
        client_account_id: w.self.account.id,
        number: 1,
        document: documentOf(workouts),
        saved_by: w.member.account.id,
        saved_at: moment,
      }),
    ]);
    // The one row added; nothing else of either organisation changed.
    expect(await bothOf(w.first, w.second)).toEqual({
      ...before,
      first: { ...before.first, schema_versions: rows },
    });
    expect(
      await viewIn(await routes.call('GET', schemaOf(w.self.account.id), w.member.cookie)),
    ).toEqual(view);
  });

  it('saves a later version on the newest as its next number, keeping a kept line and adding a new one', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const first = threeLines(w);
    await viewIn(await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, first));
    clock.advance(hour);
    const [workout] = first.workouts;
    const [block] = workout?.blocks ?? [];
    const [squatLine] = block?.lines ?? [];
    if (workout === undefined || block === undefined || squatLine === undefined) {
      throw new Error('The first schema has its workout, block and line.');
    }
    const second: SchemaInput = {
      basedOn: 1,
      workouts: [
        {
          ...workout,
          name: 'Training B',
          blocks: [{ ...block, lines: [{ ...squatLine, amount: 12 }, lineOf(w.squat)] }],
        },
      ],
    };

    const view = await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.colleague.cookie, second),
    );

    expect(view).toEqual({
      version: {
        number: 2,
        savedBy: { id: w.colleague.account.id, name: 'Cor Collega' },
        savedAt: new Date(moment.getTime() + hour).toISOString(),
      },
      workouts: workoutsOf(second, [w.squat]),
    });
    expect((await versionsOfRobin(w)).map((row) => row.number)).toEqual([1, 2]);
  });

  it.each([
    ['basedOn null, though version 1 is there', 1, null],
    ['basedOn 1, older than the newest', 2, 1],
    ['basedOn 3, past the newest', 2, 3],
    ['basedOn 2,147,483,647, the largest number, past the newest', 2, largestVersionNumber],
    ['basedOn 1, with no version yet', 0, 1],
  ] as const)('answers conflict for %s, storing nothing', async (_what, versions, basedOn) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    for (let number = 1; number <= versions; number += 1) {
      await viewIn(
        await routes.call(
          'PUT',
          schemaOf(w.self.account.id),
          w.member.cookie,
          threeLines(w, number === 1 ? null : number - 1),
        ),
      );
    }
    const before = await bothOf(w.first, w.second);

    const response = await routes.call(
      'PUT',
      schemaOf(w.self.account.id),
      w.member.cookie,
      threeLines(w, basedOn),
    );

    await expectRefused(response, 409, 'conflict');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('answers one of two members saving on the same version at the same moment, and the other conflict: one version 2 is stored', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, threeLines(w)),
    );

    const answers = await Promise.all(
      [w.member, w.colleague].map((who) =>
        routes.call('PUT', schemaOf(w.self.account.id), who.cookie, threeLines(w, 1)),
      ),
    );

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const refused = answers.find((answer) => answer.status === 409);
    await expectRefused(refused ?? new Response(), 409, 'conflict');
    const rows = await versionsOfRobin(w);
    expect(rows.map((row) => row.number)).toEqual([1, 2]);
    const winner = answers.findIndex((answer) => answer.status === 200);
    expect(rows[1]?.saved_by).toBe([w.member, w.colleague][winner]?.account.id);
  });

  it('answers conflict to a save that read the same newest version as one not yet committed: it waits for that insert, then stores nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, threeLines(w)),
    );
    let settled = false;

    const { answer, waited } = await inOrganisation(w.first, async (ctx) => {
      // The colleague's save of version 2 is inserted and held open while the member's save,
      // based on the same version 1, reads version 1 as the newest and tries to insert 2 as well.
      const scope = await authorise.clientAsPractitioner(
        ctx,
        actorOf(w.colleague),
        w.self.account.id,
      );
      await saveSchema(ctx, scope, threeLines(w, 1), clock);
      const sending = Promise.resolve(
        routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, threeLines(w, 1)),
      ).finally(() => {
        settled = true;
      });
      // A send that fails is reported where it is awaited below, not as an unhandled rejection.
      sending.catch(() => {});
      await untilALockIsAwaited(() => settled);
      return { answer: sending, waited: !settled };
    });

    expect(waited).toBe(true);
    await expectRefused(await answer, 409, 'conflict');
    const rows = await versionsOfRobin(w);
    expect(rows.map((row) => row.number)).toEqual([1, 2]);
    expect(rows[1]?.saved_by).toBe(w.colleague.account.id);
  });

  it('answers conflict for an added line of an archived exercise, also in place of a kept line, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const first = threeLines(w);
    await viewIn(await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, first));
    const before = await bothOf(w.first, w.second);
    const squatLine = first.workouts[0]?.blocks[0]?.lines[0];
    if (squatLine === undefined) {
      throw new Error('The first schema has its squat line.');
    }
    const replaced: SchemaInput = {
      ...first,
      basedOn: 1,
      workouts: first.workouts.map((workout) => ({
        ...workout,
        blocks: workout.blocks.map((block) => ({
          ...block,
          lines: block.lines.map((line) =>
            line.key === squatLine.key ? { ...line, exerciseId: w.archived.id } : line,
          ),
        })),
      })),
    };

    await expectRefused(
      await routes.call(
        'PUT',
        schemaOf(w.self.account.id),
        w.member.cookie,
        inputOf(1, [lineOf(w.squat), lineOf(w.archived)]),
      ),
      409,
      'conflict',
    );
    await expectRefused(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, replaced),
      409,
      'conflict',
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  it('keeps a kept line whose exercise was archived after it was added, and reads it back marked archived', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const first = threeLines(w);
    await viewIn(await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, first));
    expect(
      (await routes.call('POST', `/api/exercises/${w.squat.id}/archive`, w.member.cookie)).status,
    ).toBe(204);
    const archivedSquat = { ...w.squat, archivedAt: moment };

    const view = await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, rebased(first, 1)),
    );

    const workouts = workoutsOf(first, [archivedSquat, w.press, w.plank]);
    expect(view.workouts).toEqual(workouts);
    expect(view.workouts[0]?.blocks[0]?.lines[0]?.exercise.archived).toBe(true);
    expect(
      await viewIn(await routes.call('GET', schemaOf(w.self.account.id), w.member.cookie)),
    ).toEqual(view);
  });

  it("answers each line's exercise with its current measure beside the line's own: after the library changes the measure, a kept line keeps its own, and a line added again takes the new one", async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const first = inputOf(null, [lineOf(w.squat)]);
    await viewIn(await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, first));
    expect(
      (
        await routes.call('PUT', `/api/exercises/${w.squat.id}`, w.member.cookie, {
          name: 'Kniebuiging',
          measure: 'seconds',
          instructions: '',
        })
      ).status,
    ).toBe(204);
    const changedSquat = { ...w.squat, measure: 'seconds' as const };
    const squatLine = first.workouts[0]?.blocks[0]?.lines[0];
    if (squatLine === undefined) {
      throw new Error('The first schema has its squat line.');
    }
    const keptAsRepetitions = { [squatLine.key]: 'repetitions' as const };

    const read = await viewIn(
      await routes.call('GET', schemaOf(w.self.account.id), w.member.cookie),
    );
    const kept = await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, rebased(first, 1)),
    );
    const addedAgain = rebased(first, 2);
    const workout = addedAgain.workouts[0];
    const block = workout?.blocks[0];
    if (workout === undefined || block === undefined) {
      throw new Error('The first schema has its workout and block.');
    }
    const withNewLine: SchemaInput = {
      ...addedAgain,
      workouts: [
        {
          ...workout,
          blocks: [{ ...block, lines: [{ ...squatLine, key: randomUUID(), amount: 30 }] }],
        },
      ],
    };
    const added = await viewIn(
      await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, withNewLine),
    );

    expect(read.workouts).toEqual(workoutsOf(first, [changedSquat], keptAsRepetitions));
    expect(read.workouts[0]?.blocks[0]?.lines[0]).toMatchObject({
      measure: 'repetitions',
      exercise: { measure: 'seconds' },
    });
    expect(kept.workouts).toEqual(workoutsOf(first, [changedSquat], keptAsRepetitions));
    expect(added.workouts).toEqual(workoutsOf(withNewLine, [changedSquat]));
  });

  it.each([
    ['an exercise of another organisation', (w: World) => w.elsewhereExercise.id],
    ['an unknown exercise', () => randomUUID()],
  ])('answers not_found for an added line of %s, storing nothing', async (_what, idOf) => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const routes = await setUp(clock);
    const before = await bothOf(w.first, w.second);

    const response = await routes.call(
      'PUT',
      schemaOf(w.self.account.id),
      w.member.cookie,
      inputOf(null, [lineOf(w.squat), lineOf({ id: idOf(w), measure: 'repetitions' })]),
    );

    await expectRefused(response, 404, 'not_found');
    expect(await bothOf(w.first, w.second)).toEqual(before);
  });

  /** `input` with its one line changed by `change`. */
  const lineChanged =
    (change: (line: Line) => Record<string, unknown>, at = 0) =>
    (input: SchemaInput) => ({
      ...input,
      workouts: input.workouts.map((workout) => ({
        ...workout,
        blocks: workout.blocks.map((block) => ({
          ...block,
          lines: block.lines.map((line, index) => (index === at ? change(line) : line)),
        })),
      })),
    });

  /** `input` with its one workout changed by `change`. */
  const workoutChanged =
    (change: (workout: SchemaInput['workouts'][number]) => Record<string, unknown>) =>
    (input: SchemaInput) => ({ ...input, workouts: input.workouts.map(change) });

  /** `count` workouts, each of one block of `lines` lines of `exercise`, every key new. */
  const workoutsOfLines = (exercise: Exercise, count: number, lines: number) =>
    Array.from({ length: count }, () => ({
      key: randomUUID(),
      name: 'Training',
      weekdays: [],
      blocks: Array.from({ length: Math.ceil(lines / 30) }, (_, index) => ({
        key: randomUUID(),
        name: 'Blok',
        lines: Array.from({ length: Math.min(30, lines - index * 30) }, () => lineOf(exercise)),
      })),
    }));

  // The squat is the first line, the leg press the second, the plank the third (`threeLines`).
  it.each([
    [
      'a weighted line sent without a weight',
      lineChanged((line) => ({ ...line, weightKg: null }), 1),
    ],
    ['a weight on a line without weight', lineChanged((line) => ({ ...line, weightKg: 10 }))],
    ['a weight on a line in seconds', lineChanged((line) => ({ ...line, weightKg: 0 }), 2)],
    ['a weight of 500.5 kg', lineChanged((line) => ({ ...line, weightKg: 500.5 }), 1)],
    ['a negative weight', lineChanged((line) => ({ ...line, weightKg: -0.5 }), 1)],
    ['a weight not in steps of 0.5 kg', lineChanged((line) => ({ ...line, weightKg: 20.2 }), 1)],
    ['301 repetitions', lineChanged((line) => ({ ...line, amount: 301 }))],
    ['0 repetitions', lineChanged((line) => ({ ...line, amount: 0 }))],
    ['3,601 seconds', lineChanged((line) => ({ ...line, amount: 3601 }), 2)],
    ['an amount that is not whole', lineChanged((line) => ({ ...line, amount: 10.5 }))],
    ['0 sets', lineChanged((line) => ({ ...line, sets: 0 }))],
    ['11 sets', lineChanged((line) => ({ ...line, sets: 11 }))],
    ['a line without its amount', lineChanged(({ amount: _amount, ...line }) => line)],
    [
      'an exercise id in upper case',
      lineChanged((line) => ({ ...line, exerciseId: line.exerciseId.toUpperCase() })),
    ],
    ['a line key that is not an id', lineChanged((line) => ({ ...line, key: 'regel-1' }))],
    ['a workout name of spaces only', workoutChanged((workout) => ({ ...workout, name: '   ' }))],
    [
      'a workout name of 81 characters',
      workoutChanged((workout) => ({ ...workout, name: 'a'.repeat(81) })),
    ],
    [
      'a workout name of 41 emoji, 82 UTF-16 units',
      workoutChanged((workout) => ({ ...workout, name: '💪'.repeat(41) })),
    ],
    [
      'a block name with a control character',
      workoutChanged((workout) => ({
        ...workout,
        blocks: workout.blocks.map((block) => ({
          ...block,
          name: `Kracht${String.fromCharCode(7)}`,
        })),
      })),
    ],
    ['a weekday 8', workoutChanged((workout) => ({ ...workout, weekdays: [8] }))],
    ['a weekday 0', workoutChanged((workout) => ({ ...workout, weekdays: [0] }))],
    ['a weekday twice', workoutChanged((workout) => ({ ...workout, weekdays: [1, 1] }))],
    ['a workout with no block', workoutChanged((workout) => ({ ...workout, blocks: [] }))],
    [
      'a block with no line',
      workoutChanged((workout) => ({
        ...workout,
        blocks: workout.blocks.map((block) => ({ ...block, lines: [] })),
      })),
    ],
    [
      'a key used twice, by a block and a line',
      workoutChanged((workout) => ({
        ...workout,
        blocks: workout.blocks.map((block) => ({
          ...block,
          lines: block.lines.map((line) => ({ ...line, key: block.key })),
        })),
      })),
    ],
    ['no workout', (input: SchemaInput) => ({ ...input, workouts: [] })],
    [
      '15 workouts',
      (input: SchemaInput, w: World) => ({ ...input, workouts: workoutsOfLines(w.squat, 15, 1) }),
    ],
    [
      'a workout of 11 blocks',
      (input: SchemaInput, w: World) => ({
        ...input,
        workouts: [
          {
            key: randomUUID(),
            name: 'Training',
            weekdays: [],
            blocks: Array.from({ length: 11 }, () => ({
              key: randomUUID(),
              name: 'Blok',
              lines: [lineOf(w.squat)],
            })),
          },
        ],
      }),
    ],
    [
      'a block of 31 lines',
      (input: SchemaInput, w: World) => ({
        ...input,
        workouts: [
          {
            key: randomUUID(),
            name: 'Training',
            weekdays: [],
            blocks: [
              {
                key: randomUUID(),
                name: 'Blok',
                lines: Array.from({ length: 31 }, () => lineOf(w.squat)),
              },
            ],
          },
        ],
      }),
    ],
    [
      'a workout of 101 lines',
      (input: SchemaInput, w: World) => ({ ...input, workouts: workoutsOfLines(w.squat, 1, 101) }),
    ],
    [
      'a schema of 201 lines',
      (input: SchemaInput, w: World) => ({
        ...input,
        workouts: [...workoutsOfLines(w.squat, 2, 100), ...workoutsOfLines(w.squat, 1, 1)],
      }),
    ],
    ['a field a schema does not have', (input: SchemaInput) => ({ ...input, note: 'Rustig aan' })],
    ['no basedOn', ({ basedOn: _basedOn, ...input }: SchemaInput) => input],
    ['a basedOn of 0', (input: SchemaInput) => ({ ...input, basedOn: 0 })],
    [
      'a basedOn of 2,147,483,648, past the largest number',
      (input: SchemaInput) => ({ ...input, basedOn: largestVersionNumber + 1 }),
    ],
    ['a body that is not JSON', () => 'not json'],
  ] as const)(
    'answers invalid_input to a member for %s, storing nothing',
    async (_what, bodyOf: (input: SchemaInput, w: World) => unknown) => {
      const clock = testClock(moment);
      const w = await practice(clock);
      const routes = await setUp(clock);
      const before = await bothOf(w.first, w.second);

      const response = await routes.call(
        'PUT',
        schemaOf(w.self.account.id),
        w.member.cookie,
        bodyOf(threeLines(w), w),
      );

      await expectRefused(response, 400, 'invalid_input');
      expect(await bothOf(w.first, w.second)).toEqual(before);
      // The same schema without the fault is saved.
      await viewIn(
        await routes.call('PUT', schemaOf(w.self.account.id), w.member.cookie, threeLines(w)),
      );
    },
  );
});

describe('schemaView and saveSchema, handed a value that is not a real ClientTeamScope', () => {
  it('refuse a copy or a cast of a real scope, and any other scope, before any query, storing nothing', async () => {
    const clock = testClock(moment);
    const w = await practice(clock);
    const real = await inOrganisation(w.first, (ctx) =>
      authorise.clientAsPractitioner(ctx, actorOf(w.member), w.self.account.id),
    );
    const wrong: unknown[] = [
      { ...real },
      Object.freeze({ ...real }),
      Object.create(Object.getPrototypeOf(real), Object.getOwnPropertyDescriptors(real)),
      { clientId: w.self.account.id, practitionerId: w.member.account.id },
      authorise.clientSelf(actorOf(w.self)),
      await inOrganisation(w.first, (ctx) =>
        authorise.client(ctx, actorOf(w.member), w.self.account.id),
      ),
    ];
    const before = await bothOf(w.first, w.second);
    const calls = [
      (ctx: OrganisationContext, value: unknown) => schemaView(ctx, value as ClientTeamScope),
      (ctx: OrganisationContext, value: unknown) =>
        saveSchema(ctx, value as ClientTeamScope, threeLines(w), clock),
    ];

    const refusals: unknown[] = [];
    for (const call of calls) {
      for (const value of wrong) {
        refusals.push(await refusedInAFailedTransaction(w.first, (ctx) => call(ctx, value)));
      }
    }

    expect(refusals).toEqual(
      Array(calls.length * wrong.length).fill(new Error('Not a client team scope.')),
    );
    expect(await bothOf(w.first, w.second)).toEqual(before);
    // The real scope is served.
    await inOrganisation(w.first, (ctx) => saveSchema(ctx, real, threeLines(w), clock));
    expect((await versionsOfRobin(w)).map((row) => row.number)).toEqual([1]);
  });
});
