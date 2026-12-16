import { randomUUID } from 'node:crypto';
import { videoLinkSchema } from '@herstelcoach/shared';
import { type SQL, sql } from 'drizzle-orm';
import { escapeIdentifier } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  inOrganisation,
  ownerRow,
  refusal,
  workerAppPool,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  type Exercise,
  makeAccount,
  makeExercise,
  makeFavourite,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import type { Transaction } from './database.ts';
import { exerciseFavourites, exercises } from './schema.ts';

const start = new Date('2026-12-16T09:00:00.000Z');
const later = new Date('2026-12-16T10:00:00.000Z');

/** Runs `fn` as the application role, bound to `organisation`. */
function asApplication<T>(
  organisation: Organisation,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return inOrganisation(organisation, ({ tx }) => fn(tx));
}

/** The owner and a second practitioner of `organisation`. */
async function people(organisation: Organisation) {
  return {
    owner: await makeAccount(organisation, { role: 'practitioner', isOwner: true }),
    practitioner: await makeAccount(organisation, { role: 'practitioner' }),
  };
}

type ExerciseValues = typeof exercises.$inferInsert;

function exerciseValues(creator: Account, fields: Partial<ExerciseValues> = {}): ExerciseValues {
  return {
    organisationId: creator.organisationId,
    name: 'Kniebuiging op één been',
    measure: 'repetitions',
    createdBy: creator.id,
    createdAt: start,
    ...fields,
  };
}

function insertExercise(tx: Transaction, values: ExerciseValues) {
  return tx.insert(exercises).values(values).returning();
}

/** Inserts an exercise of `creator` as the application role, and returns what was refused. */
function refusedExercise(
  creator: Account,
  organisation: Organisation,
  fields: Partial<ExerciseValues>,
) {
  return refusal(
    asApplication(organisation, (tx) => insertExercise(tx, exerciseValues(creator, fields))),
  );
}

/** Every row of one organisation in one of the two tables, read through the owner role. */
async function ownerRowsOf(
  table: 'exercises' | 'exercise_favourites',
  organisation: { readonly id: string },
): Promise<Record<string, unknown>[]> {
  const { rows } = await workerOwnerPool().query(
    `select * from ${escapeIdentifier(table)} where organisation_id = $1 order by 1, 2, 3`,
    [organisation.id],
  );
  return rows;
}

/** The ids of the exercises a favourite row names, as the transaction can read them. */
async function keysIn(tx: Transaction, table: 'exercises' | 'exercise_favourites') {
  const key = table === 'exercises' ? 'id' : 'exercise_id';
  const { rows } = await tx.execute<{ key: string }>(
    sql`select ${sql.identifier(key)} as key from ${sql.identifier(table)} order by 1`,
  );
  return rows.map((row) => row.key);
}

/** For each of the two tables: a row made through the owner role, its key, and an insert. */
const libraryTables = [
  {
    table: 'exercises' as const,
    make: async (organisation: Organisation) => {
      const { practitioner } = await people(organisation);
      return (await makeExercise(practitioner)).id;
    },
    insert: async (tx: Transaction, organisation: Organisation): Promise<unknown> => {
      const { practitioner } = await people(organisation);
      return insertExercise(tx, exerciseValues(practitioner));
    },
  },
  {
    table: 'exercise_favourites' as const,
    make: async (organisation: Organisation) => {
      const { practitioner } = await people(organisation);
      const exercise = await makeExercise(practitioner);
      return (await makeFavourite(exercise, practitioner)).exerciseId;
    },
    insert: async (tx: Transaction, organisation: Organisation): Promise<unknown> => {
      const { practitioner } = await people(organisation);
      const exercise = await makeExercise(practitioner);
      return tx.insert(exerciseFavourites).values({
        organisationId: organisation.id,
        exerciseId: exercise.id,
        practitionerAccountId: practitioner.id,
        createdAt: start,
      });
    },
  },
];

describe.each(libraryTables)('$table, with two organisations', (spec) => {
  it('gives the application role no row outside an organisation context', async () => {
    const [first, second] = await twoOrganisations();
    await spec.make(first);
    await spec.make(second);

    const { rows } = await workerAppPool().query(`select * from ${escapeIdentifier(spec.table)}`);

    expect(rows).toEqual([]);
  });

  it("gives the application role inside one organisation's context that organisation's rows only", async () => {
    const [first, second] = await twoOrganisations();
    const own = await spec.make(first);
    await spec.make(second);

    await expect(asApplication(first, (tx) => keysIn(tx, spec.table))).resolves.toEqual([own]);
  });

  it("refuses, by its policy, a row for the other organisation from inside one organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    const before = await ownerRowsOf(spec.table, second);

    const refused = await refusal(asApplication(first, (tx) => spec.insert(tx, second)));

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRowsOf(spec.table, second)).toEqual(before);
  });
});

describe('the library tables, changed by the application role across organisations', () => {
  it("changes, by an update aimed at the other organisation's exercise, nothing, while the same update changes its own", async () => {
    const [first, second] = await twoOrganisations();
    const own = await makeExercise((await people(first)).practitioner);
    const other = await makeExercise((await people(second)).practitioner);
    const before = await ownerRowsOf('exercises', second);

    const archived = await asApplication(first, async (tx) => {
      const archive = async (id: string) =>
        (
          await tx.execute(
            sql`update exercises set archived_at = ${later} where id = ${id} returning id`,
          )
        ).rows;
      return { other: await archive(other.id), own: await archive(own.id) };
    });

    expect(archived).toEqual({ other: [], own: [{ id: own.id }] });
    expect(await ownerRowsOf('exercises', second)).toEqual(before);
  });

  it("removes, by a delete aimed at the other organisation's favourite, nothing, while the same delete removes its own", async () => {
    const [first, second] = await twoOrganisations();
    const ownPractitioner = (await people(first)).practitioner;
    const own = await makeFavourite(await makeExercise(ownPractitioner), ownPractitioner);
    const otherPractitioner = (await people(second)).practitioner;
    const other = await makeFavourite(await makeExercise(otherPractitioner), otherPractitioner);
    const before = await ownerRowsOf('exercise_favourites', second);

    const removed = await asApplication(first, async (tx) => {
      const remove = async (exerciseId: string) =>
        (
          await tx.execute(
            sql`delete from exercise_favourites where exercise_id = ${exerciseId} returning exercise_id`,
          )
        ).rows;
      return { other: await remove(other.exerciseId), own: await remove(own.exerciseId) };
    });

    expect(removed).toEqual({ other: [], own: [{ exercise_id: own.exerciseId }] });
    expect(await ownerRowsOf('exercise_favourites', second)).toEqual(before);
    expect(await ownerRowsOf('exercise_favourites', first)).toEqual([]);
  });

  it("refuses an exercise whose creator is the other organisation's account", async () => {
    const [first, second] = await twoOrganisations();
    const own = (await people(first)).practitioner;
    const other = (await people(second)).practitioner;

    const refused = await refusedExercise(own, first, { createdBy: other.id });

    expect(refused).toMatchObject({ code: '23503', constraint: 'exercises_created_by_fk' });
    expect(await ownerRowsOf('exercises', first)).toEqual([]);
  });

  it.each([
    ['exercise', 'exercise_favourites_exercise_fk'],
    ['practitioner', 'exercise_favourites_practitioner_fk'],
  ] as const)(
    "refuses a favourite of one organisation whose %s is the other organisation's",
    async (what, constraint) => {
      const [first, second] = await twoOrganisations();
      const own = (await people(first)).practitioner;
      const ownExercise = await makeExercise(own);
      const other = (await people(second)).practitioner;
      const otherExercise = await makeExercise(other);

      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.insert(exerciseFavourites).values({
            organisationId: first.id,
            exerciseId: (what === 'exercise' ? otherExercise : ownExercise).id,
            practitionerAccountId: (what === 'practitioner' ? other : own).id,
            createdAt: start,
          }),
        ),
      );

      expect(refused).toMatchObject({ code: '23503', constraint });
      expect(await ownerRowsOf('exercise_favourites', first)).toEqual([]);
    },
  );
});

describe('exercises, written by the application role', () => {
  it('stores an exercise without a video, one with a link, one with a link and a key, and one with an uploaded video', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);
    const videoId = randomUUID();

    const stored = await asApplication(first, async (tx) => [
      ...(await insertExercise(
        tx,
        exerciseValues(practitioner, { instructions: 'Langzaam zakken.' }),
      )),
      ...(await insertExercise(
        tx,
        exerciseValues(practitioner, { videoSite: 'youtube', videoRef: 'dQw4w9WgXcQ' }),
      )),
      ...(await insertExercise(
        tx,
        exerciseValues(practitioner, {
          videoSite: 'vimeo',
          videoRef: '76979871',
          videoKey: '8272103f6e',
        }),
      )),
      ...(await insertExercise(
        tx,
        exerciseValues(practitioner, {
          measure: 'seconds',
          videoId,
          videoState: 'being_prepared',
          videoUploadedAt: start,
        }),
      )),
    ]);

    expect(stored).toEqual([
      expect.objectContaining({
        name: 'Kniebuiging op één been',
        measure: 'repetitions',
        instructions: 'Langzaam zakken.',
        createdBy: practitioner.id,
        createdAt: start,
        archivedAt: null,
        videoSite: null,
        videoRef: null,
        videoKey: null,
        videoId: null,
        videoState: null,
        videoUploadedAt: null,
      }),
      expect.objectContaining({ videoSite: 'youtube', videoRef: 'dQw4w9WgXcQ', videoKey: null }),
      expect.objectContaining({ videoSite: 'vimeo', videoRef: '76979871', videoKey: '8272103f6e' }),
      expect.objectContaining({
        measure: 'seconds',
        videoId,
        videoState: 'being_prepared',
        videoUploadedAt: start,
      }),
    ]);
  });

  it('refuses a link and an uploaded video together', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);

    const refused = await refusedExercise(practitioner, first, {
      videoSite: 'youtube',
      videoRef: 'dQw4w9WgXcQ',
      videoId: randomUUID(),
      videoState: 'ready',
      videoUploadedAt: start,
    });

    expect(refused).toMatchObject({ code: '23514', constraint: 'exercises_one_video' });
    expect(await ownerRowsOf('exercises', first)).toEqual([]);
  });

  it.each([
    ['a site without a video', { videoSite: 'youtube' }],
    ['a video without a site', { videoRef: '76979871' }],
    ['a key without a site or a video', { videoKey: '8272103f6e' }],
    [
      'a key on a YouTube video',
      { videoSite: 'youtube', videoRef: 'dQw4w9WgXcQ', videoKey: 'abc' },
    ],
    ['a key and a site without a video', { videoSite: 'vimeo', videoKey: '8272103f6e' }],
  ] as const)('refuses link columns that do not agree: %s', async (_what, fields) => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);

    const refused = await refusedExercise(practitioner, first, fields);

    expect(refused).toMatchObject({ code: '23514', constraint: 'exercises_video_link_complete' });
  });

  it.each([
    ['an id without a state or a time', { videoId: randomUUID() }],
    ['an id and a state without a time', { videoId: randomUUID(), videoState: 'ready' }],
    ['an id and a time without a state', { videoId: randomUUID(), videoUploadedAt: start }],
    ['a state without an id', { videoState: 'ready', videoUploadedAt: start }],
    ['a time without an id or a state', { videoUploadedAt: start }],
  ] as const)('refuses upload columns that do not agree: %s', async (_what, fields) => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);

    const refused = await refusedExercise(practitioner, first, fields);

    expect(refused).toMatchObject({ code: '23514', constraint: 'exercises_video_upload_complete' });
  });

  // Each link as the database judges it beside the verdict of `videoLinkSchema`, which the web
  // app and the server parse every link with: the two must agree on every case.
  it.each([
    ['a YouTube id', 'youtube', 'dQw4w9WgXcQ', undefined, true],
    ['a YouTube id with - and _', 'youtube', 'a-_Z09bcdef', undefined, true],
    ['a YouTube id of 10 characters', 'youtube', 'dQw4w9WgXc', undefined, false],
    ['a YouTube id of 12 characters', 'youtube', 'dQw4w9WgXcQQ', undefined, false],
    ['a YouTube id with a trailing newline', 'youtube', 'dQw4w9WgXcQ\n', undefined, false],
    ['a YouTube id with a leading newline', 'youtube', '\ndQw4w9WgXcQ', undefined, false],
    ['a YouTube id with a dot', 'youtube', 'dQw4w9WgX.Q', undefined, false],
    ['a YouTube id with a letter beyond A to Z', 'youtube', 'dQw4w9WgXcé', undefined, false],
    ['an empty video', 'youtube', '', undefined, false],
    ['a Vimeo id of one digit', 'vimeo', '7', undefined, true],
    ['a Vimeo id of 12 digits', 'vimeo', '123456789012', undefined, true],
    ['a Vimeo id of 13 digits', 'vimeo', '1234567890123', undefined, false],
    ['a Vimeo id with a trailing newline', 'vimeo', '76979871\n', undefined, false],
    ['a Vimeo id with a letter', 'vimeo', '7697987a', undefined, false],
    ['a Vimeo id with a digit beyond 0 to 9', 'vimeo', '7697987٣', undefined, false],
    ['a Vimeo key of 32 characters', 'vimeo', '76979871', 'a1'.repeat(16), true],
    ['a Vimeo key of 33 characters', 'vimeo', '76979871', `${'a1'.repeat(16)}b`, false],
    ['an empty Vimeo key', 'vimeo', '76979871', '', false],
    ['a Vimeo key with a capital', 'vimeo', '76979871', '8272103F6e', false],
    ['a Vimeo key with a trailing newline', 'vimeo', '76979871', '8272103f6e\n', false],
    // Each site has its own pattern: an id the other site's pattern takes is refused.
    ['a YouTube id on a Vimeo video', 'vimeo', 'dQw4w9WgXcQ', undefined, false],
    ['an 11-digit Vimeo id on a YouTube video', 'youtube', '12345678901', undefined, true],
    ['a YouTube id with an ampersand', 'youtube', 'dQw4w9W&XcQ', undefined, false],
    ['a YouTube id with a space', 'youtube', 'dQw4w9W XcQ', undefined, false],
    ['a Vimeo key with a hyphen', 'vimeo', '76979871', 'abc-def', false],
    ['a Vimeo key with an ampersand and an equals sign', 'vimeo', '76979871', 'ab&c=1', false],
    ['a Vimeo key with a dot', 'vimeo', '76979871', 'ab.c', false],
    ['a Vimeo key with a space', 'vimeo', '76979871', 'ab c', false],
  ] as const)('judges %s as videoLinkSchema does', async (_what, site, ref, key, accepted) => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);
    const link = key === undefined ? { site, ref } : { site, ref, key };

    const refused = await refusedExercise(practitioner, first, {
      videoSite: site,
      videoRef: ref,
      videoKey: key ?? null,
    }).catch(() => undefined);

    expect(videoLinkSchema.safeParse(link).success).toBe(accepted);
    if (accepted) {
      expect(refused).toBeUndefined();
    } else {
      expect(refused).toMatchObject({ code: '23514' });
      expect(['exercises_video_ref_pattern', 'exercises_video_key_pattern']).toContain(
        refused?.constraint,
      );
    }
  });

  it.each([
    [
      'a site other than the two',
      { videoSite: 'dailymotion', videoRef: '76979871' },
      'exercises_video_ref_pattern',
    ],
    ['a measure other than the three', { measure: 'meters' }, 'exercises_measure_values'],
    [
      'a video state other than the three',
      { videoId: randomUUID(), videoState: 'converting', videoUploadedAt: start },
      'exercises_video_state_values',
    ],
  ])('refuses %s', async (_what, fields, constraint) => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);

    const refused = await refusedExercise(
      practitioner,
      first,
      fields as unknown as Partial<ExerciseValues>,
    );

    expect(refused).toMatchObject({ code: '23514', constraint });
  });

  it('refuses a name of 0 or 101 characters, and accepts one of 1 and one of 100 characters', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);

    for (const name of ['', 'é'.repeat(101)]) {
      await expect(refusedExercise(practitioner, first, { name }), name).resolves.toMatchObject({
        code: '23514',
        constraint: 'exercises_name_length',
      });
    }
    const stored = await asApplication(first, async (tx) => [
      ...(await insertExercise(tx, exerciseValues(practitioner, { name: 'a' }))),
      ...(await insertExercise(tx, exerciseValues(practitioner, { name: 'é'.repeat(100) }))),
    ]);

    expect(stored.map((row) => row.name.length)).toEqual([1, 100]);
  });

  it('refuses instructions of 0 or 2,001 characters, and accepts none and ones of 2,000 characters', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);

    for (const instructions of ['', 'é'.repeat(2001)]) {
      await expect(refusedExercise(practitioner, first, { instructions })).resolves.toMatchObject({
        code: '23514',
        constraint: 'exercises_instructions_length',
      });
    }
    const stored = await asApplication(first, async (tx) => [
      ...(await insertExercise(tx, exerciseValues(practitioner, { instructions: null }))),
      ...(await insertExercise(
        tx,
        exerciseValues(practitioner, { instructions: 'é'.repeat(2000) }),
      )),
    ]);

    expect(stored.map((row) => row.instructions?.length ?? null)).toEqual([null, 2000]);
  });

  it('refuses a second exercise with the same uploaded video, also in another organisation', async () => {
    const [first, second] = await twoOrganisations();
    const own = (await people(first)).practitioner;
    const videoId = randomUUID();
    await makeExercise(own, { videoId, videoState: 'ready', videoUploadedAt: start });
    const other = (await people(second)).practitioner;
    const upload = { videoId, videoState: 'ready', videoUploadedAt: start } as const;

    for (const [creator, organisation] of [
      [own, first],
      [other, second],
    ] as const) {
      await expect(refusedExercise(creator, organisation, upload)).resolves.toMatchObject({
        code: '23505',
        constraint: 'exercises_video_id_unique',
      });
    }
  });

  it.each([
    ['name', 'name'],
    ['measure', 'measure'],
    ['createdBy', 'created_by'],
    ['createdAt', 'created_at'],
  ] as const)('refuses an exercise with no %s', async (key, column) => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);
    const { [key]: _left, ...values } = exerciseValues(practitioner);

    const refused = await refusal(
      asApplication(first, (tx) => insertExercise(tx, values as ExerciseValues)),
    );

    expect(refused).toMatchObject({ code: '23502', table: 'exercises', column });
  });

  it('updates every column its grants name', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);
    const exercise = await makeExercise(practitioner, {
      videoSite: 'youtube',
      videoRef: 'dQw4w9WgXcQ',
    });
    const videoId = randomUUID();

    await asApplication(first, (tx) =>
      tx.execute(
        sql`update exercises
               set name = 'Brug', measure = 'seconds', instructions = 'Heupen omhoog.',
                   archived_at = ${later}, video_site = null, video_ref = null, video_key = null,
                   video_id = ${videoId}, video_state = 'failed', video_uploaded_at = ${later}
             where id = ${exercise.id}`,
      ),
    );

    expect(await ownerRow('exercises', exercise.id)).toMatchObject({
      name: 'Brug',
      measure: 'seconds',
      instructions: 'Heupen omhoog.',
      archived_at: later,
      video_site: null,
      video_id: videoId,
      video_state: 'failed',
      video_uploaded_at: later,
      created_by: practitioner.id,
      created_at: exercise.createdAt,
    });
  });

  it.each([
    ['created_by', (who: Account) => sql`created_by = ${who.id}`],
    ['created_at', (_who: Account) => sql`created_at = ${later}`],
    ['organisation_id', (who: Account) => sql`organisation_id = ${who.organisationId}`],
    ['id', (_who: Account) => sql`id = ${randomUUID()}`],
  ])('cannot update %s', async (_column, assignment: (who: Account) => SQL) => {
    const [first] = await twoOrganisations();
    const { owner, practitioner } = await people(first);
    const exercise = await makeExercise(practitioner);
    const before = await ownerRow('exercises', exercise.id);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(sql`update exercises set ${assignment(owner)} where id = ${exercise.id}`),
      ),
    );

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRow('exercises', exercise.id)).toEqual(before);
  });

  it.each([
    ['an exercise', null],
    ['an archived exercise', later],
  ])('cannot delete %s', async (_what, archivedAt) => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);
    const exercise = await makeExercise(practitioner, { archivedAt });

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.execute(sql`delete from exercises where id = ${exercise.id}`),
      ),
    );

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRow('exercises', exercise.id)).toBeDefined();
  });
});

describe('exercise_favourites, written by the application role', () => {
  it('stores one favourite per practitioner and exercise, and refuses a second of the same pair', async () => {
    const [first] = await twoOrganisations();
    const { owner, practitioner } = await people(first);
    const exercise = await makeExercise(practitioner);
    const mark = (who: Account) =>
      asApplication(first, (tx) =>
        tx
          .insert(exerciseFavourites)
          .values({
            organisationId: first.id,
            exerciseId: exercise.id,
            practitionerAccountId: who.id,
            createdAt: start,
          })
          .returning(),
      );

    const stored = [...(await mark(practitioner)), ...(await mark(owner))];
    const refused = await refusal(mark(practitioner));

    expect(stored).toEqual([
      expect.objectContaining({ practitionerAccountId: practitioner.id, createdAt: start }),
      expect.objectContaining({ practitionerAccountId: owner.id, createdAt: start }),
    ]);
    expect(refused).toMatchObject({ code: '23505', constraint: 'exercise_favourites_pk' });
    expect(await ownerRowsOf('exercise_favourites', first)).toHaveLength(2);
  });

  it('cannot update any column of a favourite', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);
    const favourite = await makeFavourite(await makeExercise(practitioner), practitioner);
    const before = await ownerRowsOf('exercise_favourites', first);

    for (const column of [
      'exercise_id',
      'practitioner_account_id',
      'created_at',
      'organisation_id',
    ]) {
      const refused = await refusal(
        asApplication(first, (tx) =>
          tx.execute(
            sql`update exercise_favourites set ${sql.identifier(column)} = ${sql.identifier(column)}
                 where exercise_id = ${favourite.exerciseId}`,
          ),
        ),
      );

      expect(refused, column).toMatchObject({ code: '42501' });
    }
    expect(await ownerRowsOf('exercise_favourites', first)).toEqual(before);
  });
});

describe('the factories of the library tables', () => {
  it('fill what a test leaves out, and keep what it gives', async () => {
    const [first] = await twoOrganisations();
    const { owner, practitioner } = await people(first);

    const plain: Exercise = await makeExercise(practitioner);
    const named = await makeExercise(owner, { name: 'Brug', measure: 'seconds' });
    const favourite = await makeFavourite(named, practitioner, { createdAt: later });

    expect(plain).toMatchObject({
      organisationId: first.id,
      createdBy: practitioner.id,
      measure: 'repetitions',
      archivedAt: null,
      videoSite: null,
      videoId: null,
    });
    expect(plain.name).not.toBe('');
    expect(named).toMatchObject({ name: 'Brug', measure: 'seconds', createdBy: owner.id });
    expect(favourite).toEqual({
      organisationId: first.id,
      exerciseId: named.id,
      practitionerAccountId: practitioner.id,
      createdAt: later,
    });
  });
});
