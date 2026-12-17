import { randomUUID } from 'node:crypto';
import { schemaDocumentSchema } from '@herstelcoach/shared';
import { sql } from 'drizzle-orm';
import { escapeIdentifier } from 'pg';
import { describe, expect, it } from 'vitest';
import { inOrganisation, ownerRows, refusal, workerAppPool } from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeExercise,
  makeSchemaVersion,
  makeTraining,
  makeUpdatesSeen,
  type Organisation,
  type SchemaVersion,
  schemaDocumentWith,
  type TrainingLine,
  type TrainingWithLines,
  twoOrganisations,
} from '../../test-support/factories.ts';
import type { Transaction } from './database.ts';
import {
  clientUpdatesSeen,
  schemaVersions,
  trainingLines,
  trainingSets,
  trainings,
} from './schema.ts';

const start = new Date('2026-12-16T09:00:00.000Z');
const later = new Date('2026-12-16T10:00:00.000Z');

/** Runs `fn` as the application role, bound to `organisation`. */
function asApplication<T>(
  organisation: Organisation,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return inOrganisation(organisation, ({ tx }) => fn(tx));
}

/** A practitioner and two clients of `organisation`. */
async function people(organisation: Organisation) {
  return {
    practitioner: await makeAccount(organisation, { role: 'practitioner' }),
    client: await makeAccount(organisation),
    otherClient: await makeAccount(organisation),
  };
}

/** A client of `organisation` with version 1 of their schema and one training logged on it. */
async function loggedTraining(organisation: Organisation) {
  const { practitioner, client, otherClient } = await people(organisation);
  const version = await makeSchemaVersion(client, practitioner);
  const training = await makeTraining(version);
  return { practitioner, client, otherClient, version, training };
}

function firstLine(training: TrainingWithLines) {
  const [line] = training.lines;
  if (line === undefined) {
    throw new Error('The training has no line.');
  }
  return line;
}

type VersionValues = typeof schemaVersions.$inferInsert;
type TrainingValues = typeof trainings.$inferInsert;
type LineValues = typeof trainingLines.$inferInsert;
type SetValues = typeof trainingSets.$inferInsert;

async function versionValues(
  client: Account,
  practitioner: Account,
  fields: Partial<VersionValues> = {},
): Promise<VersionValues> {
  return {
    organisationId: client.organisationId,
    clientAccountId: client.id,
    number: 1,
    document: schemaDocumentWith(await makeExercise(practitioner)),
    savedBy: practitioner.id,
    savedAt: start,
    ...fields,
  };
}

function trainingValues(
  version: SchemaVersion,
  fields: Partial<TrainingValues> = {},
): TrainingValues {
  return {
    organisationId: version.organisationId,
    clientAccountId: version.clientAccountId,
    requestId: randomUUID(),
    schemaVersionId: version.id,
    workoutKey: randomUUID(),
    workoutName: 'Training A',
    loggedAt: start,
    loggedOn: '2026-12-16',
    ...fields,
  };
}

/** A line of `training` after its last, of the exercise of its first line. */
function lineValues(training: TrainingWithLines, fields: Partial<LineValues> = {}): LineValues {
  const line = firstLine(training);
  return {
    organisationId: training.organisationId,
    clientAccountId: training.clientAccountId,
    trainingId: training.id,
    position: training.lines.length + 1,
    lineKey: randomUUID(),
    exerciseId: line.exerciseId,
    exerciseName: line.exerciseName,
    measure: 'repetitions',
    prescribedSets: 3,
    prescribedAmount: 10,
    prescribedWeightKg: null,
    ...fields,
  };
}

type LineRow = Pick<TrainingLine, 'id' | 'organisationId' | 'clientAccountId'> & {
  readonly sets?: readonly unknown[];
};

/** A set of `line` after its last, done but not as prescribed. */
function setValues(line: LineRow, fields: Partial<SetValues> = {}): SetValues {
  return {
    organisationId: line.organisationId,
    clientAccountId: line.clientAccountId,
    trainingLineId: line.id,
    position: (line.sets?.length ?? 0) + 1,
    amount: 8,
    weightKg: null,
    done: true,
    asPrescribed: false,
    ...fields,
  };
}

type TrainingTable =
  | 'schema_versions'
  | 'trainings'
  | 'training_lines'
  | 'training_sets'
  | 'client_updates_seen';

/** The keys of the rows of `table` the transaction can read, in order. */
async function keysIn(tx: Transaction, table: TrainingTable, key: string) {
  const { rows } = await tx.execute<{ key: string }>(
    sql`select ${sql.identifier(key)} as key from ${sql.identifier(table)} order by 1`,
  );
  return rows.map((row) => row.key);
}

/**
 * For each of the five tables: its key, the keys of the rows the owner role makes for one client,
 * and an insert of a row of a client of `organisation`, made ready by making the rows it refers to.
 */
const fiveTables = [
  {
    table: 'schema_versions' as const,
    key: 'id',
    make: async (organisation: Organisation) => [(await loggedTraining(organisation)).version.id],
    insert: async (organisation: Organisation) => {
      const { practitioner, client } = await people(organisation);
      const values = await versionValues(client, practitioner);
      return (tx: Transaction) => tx.insert(schemaVersions).values(values);
    },
  },
  {
    table: 'trainings' as const,
    key: 'id',
    make: async (organisation: Organisation) => [(await loggedTraining(organisation)).training.id],
    insert: async (organisation: Organisation) => {
      const { version } = await loggedTraining(organisation);
      return (tx: Transaction) => tx.insert(trainings).values(trainingValues(version));
    },
  },
  {
    table: 'training_lines' as const,
    key: 'id',
    make: async (organisation: Organisation) => [
      firstLine((await loggedTraining(organisation)).training).id,
    ],
    insert: async (organisation: Organisation) => {
      const { training } = await loggedTraining(organisation);
      return (tx: Transaction) => tx.insert(trainingLines).values(lineValues(training));
    },
  },
  {
    table: 'training_sets' as const,
    key: 'id',
    make: async (organisation: Organisation) =>
      firstLine((await loggedTraining(organisation)).training)
        .sets.map((set) => set.id)
        .sort(),
    insert: async (organisation: Organisation) => {
      const { training } = await loggedTraining(organisation);
      return (tx: Transaction) => tx.insert(trainingSets).values(setValues(firstLine(training)));
    },
  },
  {
    table: 'client_updates_seen' as const,
    key: 'client_account_id',
    make: async (organisation: Organisation) => {
      const { client } = await people(organisation);
      return [(await makeUpdatesSeen(client)).clientAccountId];
    },
    insert: async (organisation: Organisation) => {
      const { client } = await people(organisation);
      return (tx: Transaction) =>
        tx
          .insert(clientUpdatesSeen)
          .values({ organisationId: organisation.id, clientAccountId: client.id, seenAt: start });
    },
  },
];

describe.each(fiveTables)('$table, with two organisations', (spec) => {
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

    await expect(asApplication(first, (tx) => keysIn(tx, spec.table, spec.key))).resolves.toEqual(
      own,
    );
  });

  it("refuses, by its policy, a row for the other organisation from inside one organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    const insert = await spec.insert(second);
    const before = await ownerRows(spec.table, second);

    const refused = await refusal(asApplication(first, (tx) => insert(tx)));

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRows(spec.table, second)).toEqual(before);
  });

  it('cannot delete a row', async () => {
    const [first] = await twoOrganisations();
    await spec.make(first);
    const before = await ownerRows(spec.table, first);

    const refused = await refusal(
      asApplication(first, (tx) => tx.execute(sql`delete from ${sql.identifier(spec.table)}`)),
    );

    expect(refused).toMatchObject({ code: '42501' });
    expect(await ownerRows(spec.table, first)).toEqual(before);
  });
});

describe('the training tables, each row tied to its client by its references', () => {
  it("refuses a training line that points at another client's training", async () => {
    const [first] = await twoOrganisations();
    const { otherClient, training } = await loggedTraining(first);
    const before = await ownerRows('training_lines', first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainingLines).values(lineValues(training, { clientAccountId: otherClient.id })),
      ),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'training_lines_training_fk' });
    expect(await ownerRows('training_lines', first)).toEqual(before);
  });

  it("refuses a training that points at another client's version", async () => {
    const [first] = await twoOrganisations();
    const { otherClient, version } = await loggedTraining(first);
    const before = await ownerRows('trainings', first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainings).values(trainingValues(version, { clientAccountId: otherClient.id })),
      ),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'trainings_schema_version_fk' });
    expect(await ownerRows('trainings', first)).toEqual(before);
  });

  it('refuses a version saved by a client account, by the reference and by the role column', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client, otherClient } = await people(first);

    const byReference = await refusal(
      asApplication(first, async (tx) =>
        tx
          .insert(schemaVersions)
          .values(await versionValues(client, practitioner, { savedBy: otherClient.id })),
      ),
    );
    const byRole = await refusal(
      asApplication(first, async (tx) =>
        tx.insert(schemaVersions).values(
          await versionValues(client, practitioner, {
            savedBy: otherClient.id,
            savedByRole: 'client' as 'practitioner',
          }),
        ),
      ),
    );

    expect(byReference).toMatchObject({ code: '23503', constraint: 'schema_versions_saved_by_fk' });
    expect(byRole).toMatchObject({
      code: '23514',
      constraint: 'schema_versions_saved_by_role_value',
    });
    expect(await ownerRows('schema_versions', first)).toEqual([]);
  });

  it("refuses a training set that points at another client's training line", async () => {
    const [first] = await twoOrganisations();
    const { otherClient, training } = await loggedTraining(first);
    const before = await ownerRows('training_sets', first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx
          .insert(trainingSets)
          .values(setValues(firstLine(training), { clientAccountId: otherClient.id })),
      ),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'training_sets_training_line_fk' });
    expect(await ownerRows('training_sets', first)).toEqual(before);
  });

  it('refuses a version and a mark of updates seen whose client is a practitioner', async () => {
    const [first] = await twoOrganisations();
    const { practitioner } = await people(first);

    const version = await refusal(
      asApplication(first, async (tx) =>
        tx.insert(schemaVersions).values(await versionValues(practitioner, practitioner)),
      ),
    );
    const seen = await refusal(
      asApplication(first, (tx) =>
        tx
          .insert(clientUpdatesSeen)
          .values({ organisationId: first.id, clientAccountId: practitioner.id, seenAt: start }),
      ),
    );

    expect(version).toMatchObject({ code: '23503', constraint: 'schema_versions_client_fk' });
    expect(seen).toMatchObject({ code: '23503', constraint: 'client_updates_seen_client_fk' });
  });

  it("refuses a version, a training and a mark whose client's role is given as practitioner, by the role column", async () => {
    const [first] = await twoOrganisations();
    const { practitioner, version: clientsVersion } = await loggedTraining(first);
    const before = await ownerRows('trainings', first);
    const asPractitioner = 'practitioner' as 'client';

    const version = await refusal(
      asApplication(first, async (tx) =>
        tx
          .insert(schemaVersions)
          .values(await versionValues(practitioner, practitioner, { clientRole: asPractitioner })),
      ),
    );
    const training = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainings).values(
          trainingValues(clientsVersion, {
            clientAccountId: practitioner.id,
            clientRole: asPractitioner,
          }),
        ),
      ),
    );
    const seen = await refusal(
      asApplication(first, (tx) =>
        tx.insert(clientUpdatesSeen).values({
          organisationId: first.id,
          clientAccountId: practitioner.id,
          clientRole: asPractitioner,
          seenAt: start,
        }),
      ),
    );

    expect(version).toMatchObject({
      code: '23514',
      constraint: 'schema_versions_client_role_value',
    });
    expect(training).toMatchObject({ code: '23514', constraint: 'trainings_client_role_value' });
    expect(seen).toMatchObject({
      code: '23514',
      constraint: 'client_updates_seen_client_role_value',
    });
    expect(await ownerRows('trainings', first)).toEqual(before);
    expect(await ownerRows('client_updates_seen', first)).toEqual([]);
  });

  it("refuses a training line whose exercise is the other organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const { training } = await loggedTraining(first);
    const otherExercise = await makeExercise((await people(second)).practitioner);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainingLines).values(lineValues(training, { exerciseId: otherExercise.id })),
      ),
    );

    expect(refused).toMatchObject({ code: '23503', constraint: 'training_lines_exercise_fk' });
  });
});

describe('schema_versions, written by the application role', () => {
  it("numbers each client's versions once: a second version 1 of the client is refused, another client's version 1 is stored", async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client, otherClient } = await people(first);
    await makeSchemaVersion(client, practitioner);
    const insert = async (who: Account, number: number) =>
      asApplication(first, async (tx) =>
        tx
          .insert(schemaVersions)
          .values(await versionValues(who, practitioner, { number }))
          .returning(),
      );

    const stored = [...(await insert(client, 2)), ...(await insert(otherClient, 1))];
    const refused = await refusal(insert(client, 1));

    expect(stored.map((row) => [row.clientAccountId, row.number])).toEqual([
      [client.id, 2],
      [otherClient.id, 1],
    ]);
    expect(refused).toMatchObject({
      code: '23505',
      constraint: 'schema_versions_client_number_unique',
    });
  });

  it('refuses a version numbered 0', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);

    const refused = await refusal(
      asApplication(first, async (tx) =>
        tx.insert(schemaVersions).values(await versionValues(client, practitioner, { number: 0 })),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint: 'schema_versions_number_positive' });
  });
});

describe('trainings, written by the application role', () => {
  it('stores a request id once per client: the client sending it again is refused, another client with the same value is stored', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client, otherClient } = await people(first);
    const version = await makeSchemaVersion(client, practitioner);
    const own = await makeTraining(version);
    const otherVersion = await makeSchemaVersion(otherClient, practitioner);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainings).values(trainingValues(version, { requestId: own.requestId })),
      ),
    );
    const stored = await asApplication(first, (tx) =>
      tx
        .insert(trainings)
        .values(trainingValues(otherVersion, { requestId: own.requestId }))
        .returning(),
    );

    expect(refused).toMatchObject({ code: '23505', constraint: 'trainings_request_id_unique' });
    expect(stored).toEqual([
      expect.objectContaining({ clientAccountId: otherClient.id, requestId: own.requestId }),
    ]);
  });

  it('reads logged_on as the date string it stored', async () => {
    const [first] = await twoOrganisations();
    const { version } = await loggedTraining(first);

    const [stored] = await asApplication(first, (tx) =>
      tx
        .insert(trainings)
        .values(trainingValues(version, { loggedOn: '2026-03-29' }))
        .returning(),
    );

    expect(stored?.loggedOn).toBe('2026-03-29');
  });

  it('refuses a note of 2,001 characters, and accepts none and one of 2,000 characters outside the basic plane', async () => {
    const [first] = await twoOrganisations();
    const { version } = await loggedTraining(first);
    const insert = (note: string | null) =>
      asApplication(first, (tx) =>
        tx.insert(trainings).values(trainingValues(version, { note })).returning(),
      );

    const refused = await refusal(insert('😀'.repeat(2001)));
    const stored = [...(await insert(null)), ...(await insert('😀'.repeat(2000)))];

    expect(refused).toMatchObject({ code: '23514', constraint: 'trainings_note_length' });
    expect(stored.map((row) => row.note?.length ?? null)).toEqual([null, 4000]);
  });

  it('updates the note and edited_at', async () => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);

    await asApplication(first, (tx) =>
      tx.execute(
        sql`update trainings set note = 'Zwaar vandaag.', edited_at = ${later} where id = ${training.id}`,
      ),
    );

    expect(await ownerRows('trainings', first)).toEqual([
      expect.objectContaining({ note: 'Zwaar vandaag.', edited_at: later }),
    ]);
  });
});

describe('training_lines, written by the application role', () => {
  it.each([
    ['a measure other than the three', { measure: 'meters' }, 'training_lines_measure_values'],
    ['0 prescribed sets', { prescribedSets: 0 }, 'training_lines_prescribed_sets_range'],
    ['11 prescribed sets', { prescribedSets: 11 }, 'training_lines_prescribed_sets_range'],
    ['a prescribed amount of 0', { prescribedAmount: 0 }, 'training_lines_prescribed_amount_range'],
    [
      'a prescribed amount of 3,601',
      { prescribedAmount: 3601 },
      'training_lines_prescribed_amount_range',
    ],
    [
      'a prescribed weight of -0.5 kg',
      { prescribedWeightKg: -0.5 },
      'training_lines_prescribed_weight_kg_range',
    ],
    [
      'a prescribed weight of 500.5 kg',
      { prescribedWeightKg: 500.5 },
      'training_lines_prescribed_weight_kg_range',
    ],
    ['an effort of -1', { effort: -1 }, 'training_lines_effort_range'],
    ['an effort of 11', { effort: 11 }, 'training_lines_effort_range'],
    ['a pain other than the three', { pain: 'worse' }, 'training_lines_pain_values'],
  ])('refuses %s', async (_what, fields, constraint) => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx
          .insert(trainingLines)
          .values(lineValues(training, fields as unknown as Partial<LineValues>)),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint });
  });

  it('stores the limits of each range, every pain and none, and reads a weight as a number', async () => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);
    const at = (position: number, fields: Partial<LineValues>) =>
      lineValues(training, { position, ...fields });

    const stored = await asApplication(first, (tx) =>
      tx
        .insert(trainingLines)
        .values([
          at(2, {
            prescribedSets: 1,
            prescribedAmount: 1,
            prescribedWeightKg: 0,
            effort: 0,
            pain: 'less',
          }),
          at(3, {
            prescribedSets: 10,
            prescribedAmount: 3600,
            prescribedWeightKg: 500,
            effort: 10,
            pain: 'more',
          }),
          at(4, { measure: 'weighted_repetitions', prescribedWeightKg: 12.5, pain: 'same' }),
          at(5, { measure: 'seconds', effort: null, pain: null }),
        ])
        .returning(),
    );

    expect(
      stored.map((row) => [
        row.measure,
        row.prescribedSets,
        row.prescribedAmount,
        row.prescribedWeightKg,
        row.effort,
        row.pain,
      ]),
    ).toEqual([
      ['repetitions', 1, 1, 0, 0, 'less'],
      ['repetitions', 10, 3600, 500, 10, 'more'],
      ['weighted_repetitions', 3, 10, 12.5, null, 'same'],
      ['seconds', 3, 10, null, null, null],
    ]);
  });

  it('refuses a second line at the same position of a training', async () => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainingLines).values(lineValues(training, { position: 1 })),
      ),
    );

    expect(refused).toMatchObject({
      code: '23505',
      constraint: 'training_lines_training_position_unique',
    });
  });

  it('updates effort and pain', async () => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);

    await asApplication(first, (tx) =>
      tx.execute(
        sql`update training_lines set effort = 6, pain = 'same' where id = ${firstLine(training).id}`,
      ),
    );

    expect(await ownerRows('training_lines', first)).toEqual([
      expect.objectContaining({ effort: 6, pain: 'same' }),
    ]);
  });
});

describe('training_sets, written by the application role', () => {
  it.each([
    ['a position of 0', { position: 0 }, 'training_sets_position_range'],
    ['a position of 11', { position: 11 }, 'training_sets_position_range'],
    ['an amount of 0', { amount: 0 }, 'training_sets_amount_range'],
    ['an amount of 3,601', { amount: 3601 }, 'training_sets_amount_range'],
    ['a weight of -0.5 kg', { weightKg: -0.5 }, 'training_sets_weight_kg_range'],
    ['a weight of 500.5 kg', { weightKg: 500.5 }, 'training_sets_weight_kg_range'],
    [
      'a set as prescribed that was not done',
      { done: false, asPrescribed: true },
      'training_sets_as_prescribed_done',
    ],
  ])('refuses %s', async (_what, fields, constraint) => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainingSets).values(setValues(firstLine(training), fields)),
      ),
    );

    expect(refused).toMatchObject({ code: '23514', constraint });
  });

  it('stores the limits of each range, a set not done with no values, and reads a weight as a number', async () => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);

    const stored = await asApplication(first, async (tx) => {
      const [line] = await tx.insert(trainingLines).values(lineValues(training)).returning();
      if (line === undefined) {
        throw new Error('The line was not stored.');
      }
      const at = (position: number, fields: Partial<SetValues>) =>
        setValues(line, { position, ...fields });
      return tx
        .insert(trainingSets)
        .values([
          at(1, { amount: 1, weightKg: 0, done: true, asPrescribed: true }),
          at(10, { amount: 3600, weightKg: 500 }),
          at(2, { amount: 8, weightKg: 12.5 }),
          at(3, { amount: null, weightKg: null, done: false, asPrescribed: false }),
        ])
        .returning();
    });

    expect(
      stored.map((row) => [row.position, row.amount, row.weightKg, row.done, row.asPrescribed]),
    ).toEqual([
      [1, 1, 0, true, true],
      [10, 3600, 500, true, false],
      [2, 8, 12.5, true, false],
      [3, null, null, false, false],
    ]);
  });

  it('refuses a second set at the same position of a line', async () => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx.insert(trainingSets).values(setValues(firstLine(training), { position: 1 })),
      ),
    );

    expect(refused).toMatchObject({
      code: '23505',
      constraint: 'training_sets_line_position_unique',
    });
  });

  it('updates the amount, the weight, done and as prescribed', async () => {
    const [first] = await twoOrganisations();
    const { training } = await loggedTraining(first);
    const [set] = firstLine(training).sets;

    await asApplication(first, (tx) =>
      tx.execute(
        sql`update training_sets set amount = 7, weight_kg = 2.5, done = false, as_prescribed = false
             where id = ${set?.id}`,
      ),
    );

    expect(await ownerRows('training_sets', first)).toContainEqual(
      expect.objectContaining({
        id: set?.id,
        amount: 7,
        weight_kg: '2.5',
        done: false,
        as_prescribed: false,
      }),
    );
  });
});

describe('client_updates_seen, written by the application role', () => {
  it('holds one mark per client, and updates its time', async () => {
    const [first] = await twoOrganisations();
    const { client } = await people(first);
    await makeUpdatesSeen(client);

    const refused = await refusal(
      asApplication(first, (tx) =>
        tx
          .insert(clientUpdatesSeen)
          .values({ organisationId: first.id, clientAccountId: client.id, seenAt: later }),
      ),
    );
    await asApplication(first, (tx) =>
      tx.execute(
        sql`update client_updates_seen set seen_at = ${later} where client_account_id = ${client.id}`,
      ),
    );

    expect(refused).toMatchObject({ code: '23505', constraint: 'client_updates_seen_pk' });
    expect(await ownerRows('client_updates_seen', first)).toEqual([
      expect.objectContaining({ client_account_id: client.id, seen_at: later }),
    ]);
  });
});

// Every column the grants leave out, by table: none of them may be updated.
const fixedColumns: readonly (readonly [TrainingTable, readonly string[]])[] = [
  [
    'schema_versions',
    [
      'id',
      'organisation_id',
      'client_account_id',
      'client_role',
      'number',
      'document',
      'saved_by',
      'saved_by_role',
      'saved_at',
    ],
  ],
  [
    'trainings',
    [
      'id',
      'organisation_id',
      'client_account_id',
      'client_role',
      'request_id',
      'schema_version_id',
      'workout_key',
      'workout_name',
      'logged_at',
      'logged_on',
    ],
  ],
  [
    'training_lines',
    [
      'id',
      'organisation_id',
      'client_account_id',
      'training_id',
      'position',
      'line_key',
      'exercise_id',
      'exercise_name',
      'measure',
      'prescribed_sets',
      'prescribed_amount',
      'prescribed_weight_kg',
    ],
  ],
  ['training_sets', ['id', 'organisation_id', 'client_account_id', 'training_line_id', 'position']],
  ['client_updates_seen', ['organisation_id', 'client_account_id', 'client_role']],
];

describe('the training tables, updated by the application role', () => {
  it.each(fixedColumns)(
    'cannot update any column of %s the grants leave out',
    async (table, columns) => {
      const [first] = await twoOrganisations();
      const { client } = await loggedTraining(first);
      await makeUpdatesSeen(client);
      const before = await ownerRows(table, first);

      for (const column of columns) {
        const refused = await refusal(
          asApplication(first, (tx) =>
            tx.execute(
              sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${sql.identifier(column)}`,
            ),
          ),
        );

        expect(refused, `${table}.${column}`).toMatchObject({ code: '42501' });
      }
      expect(await ownerRows(table, first)).toEqual(before);
    },
  );
});

describe('the factories of the training tables', () => {
  it('make a version, and a training of it with every line and set as prescribed, with ids from the database and a new request id each', async () => {
    const [first] = await twoOrganisations();
    const { practitioner, client } = await people(first);
    const weighed = await makeExercise(practitioner, {
      name: 'Squat met halter',
      measure: 'weighted_repetitions',
    });
    const document = schemaDocumentWith(weighed);

    const plain = await makeSchemaVersion(client, practitioner);
    const second = await makeSchemaVersion(client, practitioner, {
      number: 2,
      document,
      savedAt: later,
    });
    const training = await makeTraining(second);
    const again = await makeTraining(second, { loggedOn: '2026-12-16', note: 'Goed gegaan.' });

    expect(schemaDocumentSchema.safeParse(plain.document).success).toBe(true);
    expect(plain).toMatchObject({
      number: 1,
      savedBy: practitioner.id,
      savedByRole: 'practitioner',
    });
    expect(second).toMatchObject({ number: 2, document, savedAt: later, clientRole: 'client' });
    const [workout] = document.workouts;
    expect(training).toMatchObject({
      organisationId: first.id,
      clientAccountId: client.id,
      schemaVersionId: second.id,
      workoutKey: workout?.key,
      workoutName: 'Training A',
      note: null,
      editedAt: null,
      lines: [
        {
          position: 1,
          lineKey: workout?.blocks[0]?.lines[0]?.key,
          exerciseId: weighed.id,
          exerciseName: 'Squat met halter',
          measure: 'weighted_repetitions',
          prescribedSets: 3,
          prescribedAmount: 10,
          prescribedWeightKg: 20,
          effort: null,
          pain: null,
          sets: [1, 2, 3].map((position) => ({
            id: expect.any(String),
            organisationId: first.id,
            clientAccountId: client.id,
            trainingLineId: firstLine(training).id,
            position,
            amount: 10,
            weightKg: 20,
            done: true,
            asPrescribed: true,
          })),
        },
      ],
    });
    expect(again).toMatchObject({ loggedOn: '2026-12-16', note: 'Goed gegaan.' });
    expect(new Set([training.id, again.id, training.requestId, again.requestId]).size).toBe(4);
  });
});
