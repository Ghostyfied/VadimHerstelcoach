import type { SchemaDocument } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
  refusedWithoutAStatement,
} from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeExercise,
  makeMembership,
  makeSchemaVersion,
  type Organisation,
  type SchemaVersion,
  schemaDocumentWith,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientSelfScope, type ClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError } from '../errors.ts';
import {
  insertVersion,
  newestVersion,
  type StoredVersion,
  type VersionSummary,
  versionByNumber,
  versionsSavedAfter,
} from './schema-versions.data.ts';

const moment = new Date('2026-12-17T09:00:00.000Z');
const clock = testClock(moment);
const firstSaved = new Date('2026-12-01T09:00:00.000Z');
const secondSaved = new Date('2026-12-08T09:00:00.000Z');
const thirdSaved = new Date('2026-12-15T09:00:00.000Z');

/** A version as the data functions read it: its saver's id and the name the account holds. */
function asStored(version: SchemaVersion, saver: Pick<Account, 'id' | 'name'>): StoredVersion {
  return {
    id: version.id,
    number: version.number,
    document: version.document as SchemaDocument,
    savedBy: { id: saver.id, name: saver.name },
    savedAt: version.savedAt,
  };
}

/** `asStored` without the document, as `versionsSavedAfter` lists a version. */
function asSummary(version: SchemaVersion, saver: Pick<Account, 'id' | 'name'>): VersionSummary {
  const { document: _document, ...summary } = asStored(version, saver);
  return summary;
}

/** The scope `authorise.clientAsPractitioner` gives `practitioner` on `client`. */
function teamScopeOf(
  organisation: Organisation,
  practitioner: SignedIn,
  client: { readonly id: string },
): Promise<ClientTeamScope> {
  return inOrganisation(organisation, (ctx) =>
    authorise.clientAsPractitioner(ctx, actorOf(practitioner), client.id),
  );
}

/** The scope `authorise.clientSelf` gives the signed-in client. */
const selfScopeOf = (client: SignedIn): ClientSelfScope => authorise.clientSelf(actorOf(client));

/**
 * In the first of two organisations: Ana, a client, with version 1 saved by Kim, a practitioner
 * deactivated since, and version 2 saved by Bo, a member of her team; Ben, a second client of Bo's,
 * with versions 1 to 3 saved by Bo; and Cas, a client of Bo's with no version. In the second: a
 * client with versions 1 and 2, saved by a member of their team.
 */
async function versionsScene() {
  const [first, second] = await twoOrganisations();
  const ana = await signInAs(first, 'client', { clock, account: { name: 'Ana Proef' } });
  const ben = await signInAs(first, 'client', { clock, account: { name: 'Ben Proef' } });
  const cas = await signInAs(first, 'client', { clock, account: { name: 'Cas Proef' } });
  const bo = await signInAs(first, 'practitioner', {
    clock,
    account: { name: 'Bo Coach' },
    memberOf: ana.account,
  });
  await makeMembership(ben.account, bo.account);
  await makeMembership(cas.account, bo.account);
  const kim = await makeAccount(first, {
    role: 'practitioner',
    name: 'Kim Oud',
    state: 'deactivated',
  });
  const anaFirst = await makeSchemaVersion(ana.account, kim, { number: 1, savedAt: firstSaved });
  const anaSecond = await makeSchemaVersion(ana.account, bo.account, {
    number: 2,
    savedAt: secondSaved,
  });
  const benVersions = [
    await makeSchemaVersion(ben.account, bo.account, { number: 1, savedAt: firstSaved }),
    await makeSchemaVersion(ben.account, bo.account, { number: 2, savedAt: secondSaved }),
    await makeSchemaVersion(ben.account, bo.account, { number: 3, savedAt: thirdSaved }),
  ];
  const elsewhereClient = await signInAs(second, 'client', { clock });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: elsewhereClient.account,
  });
  const elsewhereVersions = [
    await makeSchemaVersion(elsewhereClient.account, elsewhere.account, {
      number: 1,
      savedAt: firstSaved,
    }),
    await makeSchemaVersion(elsewhereClient.account, elsewhere.account, {
      number: 2,
      savedAt: thirdSaved,
    }),
  ];
  return {
    first,
    second,
    ana,
    ben,
    cas,
    bo,
    kim,
    anaFirst,
    anaSecond,
    benVersions,
    elsewhereClient,
    elsewhere,
    elsewhereVersions,
    anaTeam: await teamScopeOf(first, bo, ana.account),
    elsewhereTeam: await teamScopeOf(second, elsewhere, elsewhereClient.account),
  };
}

type Scene = Awaited<ReturnType<typeof versionsScene>>;

/** Both organisations' versions, read through the owner role. */
async function versionsOf(s: Scene) {
  return {
    first: await ownerRows('schema_versions', s.first),
    second: await ownerRows('schema_versions', s.second),
  };
}

/** A document of one line of a new exercise of Bo's. */
async function newDocument(s: Scene): Promise<SchemaDocument> {
  return schemaDocumentWith(await makeExercise(s.bo.account, { measure: 'weighted_repetitions' }));
}

describe('newestVersion', () => {
  it("reads the client's version of the highest number, with its saver, for the team's scope and the client's own", async () => {
    const s = await versionsScene();
    const expected = asStored(s.anaSecond, s.bo.account);

    const read = await inOrganisation(s.first, async (ctx) => [
      await newestVersion(ctx, s.anaTeam),
      await newestVersion(ctx, selfScopeOf(s.ana)),
    ]);

    expect(read).toEqual([expected, expected]);
  });

  it('reads a second client of the same organisation their own newest version, never the first', async () => {
    const s = await versionsScene();

    const read = await inOrganisation(s.first, async (ctx) => [
      await newestVersion(ctx, await teamScopeOf(s.first, s.bo, s.ben.account)),
      await newestVersion(ctx, selfScopeOf(s.ben)),
    ]);

    const newest = asStored(s.benVersions[2] as SchemaVersion, s.bo.account);
    expect(read).toEqual([newest, newest]);
  });

  it('reads null for a client with no version, though other clients have some', async () => {
    const s = await versionsScene();
    const casTeam = await teamScopeOf(s.first, s.bo, s.cas.account);

    const read = await inOrganisation(s.first, async (ctx) => [
      await newestVersion(ctx, casTeam),
      await newestVersion(ctx, selfScopeOf(s.cas)),
    ]);

    expect(read).toEqual([null, null]);
  });
});

describe('versionByNumber', () => {
  it("reads the client's version of that number, its saver deactivated since shown by the name the account holds", async () => {
    const s = await versionsScene();

    const read = await inOrganisation(s.first, (ctx) =>
      versionByNumber(ctx, selfScopeOf(s.ana), 1),
    );

    expect(read).toEqual(asStored(s.anaFirst, s.kim));
    expect(read?.savedBy).toEqual({ id: s.kim.id, name: 'Kim Oud' });
  });

  it('reads null for a number the client has no version of, a second client of the organisation having one', async () => {
    const s = await versionsScene();

    const read = await inOrganisation(s.first, async (ctx) => [
      await versionByNumber(ctx, selfScopeOf(s.ana), 3),
      await versionByNumber(ctx, selfScopeOf(s.cas), 1),
    ]);

    expect(read).toEqual([null, null]);
  });

  it('reads an earlier version back unchanged after a later save — document, number, saver and time', async () => {
    const s = await versionsScene();
    const scope = selfScopeOf(s.ana);
    const before = await inOrganisation(s.first, (ctx) => versionByNumber(ctx, scope, 1));
    const document = await newDocument(s);

    await inOrganisation(s.first, (ctx) => insertVersion(ctx, s.anaTeam, 3, document, moment));

    const after = await inOrganisation(s.first, async (ctx) => [
      await versionByNumber(ctx, scope, 1),
      await versionByNumber(ctx, scope, 2),
    ]);
    expect(after).toEqual([before, asStored(s.anaSecond, s.bo.account)]);
    expect(before).toEqual(asStored(s.anaFirst, s.kim));
  });
});

describe('versionsSavedAfter', () => {
  it("reads every version of the client's, newest first, when the client has seen none", async () => {
    const s = await versionsScene();

    const read = await inOrganisation(s.first, (ctx) =>
      versionsSavedAfter(ctx, selfScopeOf(s.ana), null),
    );

    expect(read).toEqual([asSummary(s.anaSecond, s.bo.account), asSummary(s.anaFirst, s.kim)]);
  });

  it('reads only the versions saved after the time given, not one saved at it', async () => {
    const s = await versionsScene();
    const scope = selfScopeOf(s.ana);

    const read = await inOrganisation(s.first, async (ctx) => [
      await versionsSavedAfter(ctx, scope, new Date(firstSaved.getTime() - 1)),
      await versionsSavedAfter(ctx, scope, firstSaved),
      await versionsSavedAfter(ctx, scope, new Date(secondSaved.getTime() - 1)),
      await versionsSavedAfter(ctx, scope, secondSaved),
    ]);

    const [anaFirst, anaSecond] = [
      asSummary(s.anaFirst, s.kim),
      asSummary(s.anaSecond, s.bo.account),
    ];
    expect(read).toEqual([[anaSecond, anaFirst], [anaSecond], [anaSecond], []]);
  });

  it('reads a second client of the same organisation their own versions only, and none for a client with none', async () => {
    const s = await versionsScene();

    const read = await inOrganisation(s.first, async (ctx) => [
      await versionsSavedAfter(ctx, selfScopeOf(s.ben), firstSaved),
      await versionsSavedAfter(ctx, selfScopeOf(s.cas), null),
    ]);

    expect(read).toEqual([
      [
        asSummary(s.benVersions[2] as SchemaVersion, s.bo.account),
        asSummary(s.benVersions[1] as SchemaVersion, s.bo.account),
      ],
      [],
    ]);
  });
});

describe('insertVersion', () => {
  it("stores the version for the scope's client, saved by its practitioner at the time given, and answers it as read", async () => {
    const s = await versionsScene();
    const before = await versionsOf(s);
    const document = await newDocument(s);

    const inserted = await inOrganisation(s.first, (ctx) =>
      insertVersion(ctx, s.anaTeam, 3, document, moment),
    );

    const after = await versionsOf(s);
    expect(after.second).toEqual(before.second);
    expect(after.first).toHaveLength(before.first.length + 1);
    expect(after.first).toEqual(
      expect.arrayContaining([
        ...before.first,
        {
          id: inserted.id,
          organisation_id: s.first.id,
          client_account_id: s.ana.account.id,
          client_role: 'client',
          number: 3,
          document,
          saved_by: s.bo.account.id,
          saved_by_role: 'practitioner',
          saved_at: moment,
        },
      ]),
    );
    expect(inserted).toEqual({
      id: inserted.id,
      number: 3,
      document,
      savedBy: { id: s.bo.account.id, name: 'Bo Coach' },
      savedAt: moment,
    });
    expect(await inOrganisation(s.first, (ctx) => newestVersion(ctx, selfScopeOf(s.ana)))).toEqual(
      inserted,
    );
  });

  it('stores a number another client of the organisation, or another organisation, already has', async () => {
    const s = await versionsScene();
    const casTeam = await teamScopeOf(s.first, s.bo, s.cas.account);
    const document = await newDocument(s);

    const inserted = await inOrganisation(s.first, (ctx) =>
      insertVersion(ctx, casTeam, 1, document, moment),
    );

    expect(inserted.number).toBe(1);
    expect(
      (await ownerRows('schema_versions', s.first)).filter((row) => row.number === 1),
    ).toHaveLength(3);
  });

  it('answers conflict for a second insert of the same number, storing nothing and leaving the transaction working', async () => {
    const s = await versionsScene();
    const first = await newDocument(s);
    const second = await newDocument(s);

    await inOrganisation(s.first, (ctx) => insertVersion(ctx, s.anaTeam, 3, first, moment));
    const before = await versionsOf(s);

    const refused = await refusedWithoutAStatement(s.first, (ctx) =>
      insertVersion(ctx, s.anaTeam, 3, second, moment),
    );

    expect(refused).toBeInstanceOf(ConflictError);
    expect(await versionsOf(s)).toEqual(before);
  });

  it('answers conflict for a number the client already has from an earlier save', async () => {
    const s = await versionsScene();
    const before = await versionsOf(s);
    const document = await newDocument(s);

    const refused = await refusedWithoutAStatement(s.first, (ctx) =>
      insertVersion(ctx, s.anaTeam, 2, document, moment),
    );

    expect(refused).toBeInstanceOf(ConflictError);
    expect(await versionsOf(s)).toEqual(before);
  });
});

describe("the second organisation's versions", () => {
  it("are not read from the first organisation's context, even with a scope of their client", async () => {
    const s = await versionsScene();
    const scope = selfScopeOf(s.elsewhereClient);

    const read = await inOrganisation(s.first, async (ctx) => [
      await newestVersion(ctx, s.elsewhereTeam),
      await newestVersion(ctx, scope),
      await versionByNumber(ctx, scope, 1),
      await versionsSavedAfter(ctx, scope, null),
    ]);

    expect(read).toEqual([null, null, null, []]);
  });

  it("are not added to from the first organisation's context: the database refuses it, writing nothing", async () => {
    const s = await versionsScene();
    const before = await versionsOf(s);
    const document = await newDocument(s);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) => insertVersion(ctx, s.elsewhereTeam, 3, document, moment)),
    );

    // The client's organisation is read from an account the context cannot see, so the row has
    // none, which the isolation policy refuses.
    expect(refused.code).toBe('42501');
    expect(await versionsOf(s)).toEqual(before);
  });

  it("are read from their own organisation's context, which reads none of the first's", async () => {
    const s = await versionsScene();

    const read = await inOrganisation(s.second, async (ctx) => [
      await newestVersion(ctx, s.elsewhereTeam),
      await newestVersion(ctx, s.anaTeam),
      await versionByNumber(ctx, selfScopeOf(s.ana), 1),
      await versionsSavedAfter(ctx, selfScopeOf(s.ana), null),
    ]);

    expect(read).toEqual([
      asStored(s.elsewhereVersions[1] as SchemaVersion, s.elsewhere.account),
      null,
      null,
      [],
    ]);
  });
});

describe('a stored document that does not parse', () => {
  it('makes each reader throw, never read as an empty schema, and the message holds nothing of it', async () => {
    const s = await versionsScene();
    const broken = { workouts: [{ name: 'Geheim', blocks: 'geen' }] } as unknown as SchemaDocument;
    await makeSchemaVersion(s.ana.account, s.bo.account, {
      number: 3,
      document: broken,
      savedAt: thirdSaved,
    });
    const scope = selfScopeOf(s.ana);
    const reads: readonly ((ctx: OrganisationContext) => Promise<unknown>)[] = [
      (ctx) => newestVersion(ctx, s.anaTeam),
      (ctx) => newestVersion(ctx, scope),
      (ctx) => versionByNumber(ctx, scope, 3),
    ];

    for (const read of reads) {
      const outcome = inOrganisation(s.first, read);
      await expect(outcome).rejects.toThrow(new Error('A stored schema document does not parse.'));
    }
  });

  it('leaves the versions that parse readable by number', async () => {
    const s = await versionsScene();
    const broken = { workouts: 'geen' } as unknown as SchemaDocument;
    await makeSchemaVersion(s.ana.account, s.bo.account, { number: 3, document: broken });

    const read = await inOrganisation(s.first, (ctx) =>
      versionByNumber(ctx, selfScopeOf(s.ana), 2),
    );

    expect(read).toEqual(asStored(s.anaSecond, s.bo.account));
  });

  it('leaves the list of versions saved since readable, which reads no document', async () => {
    const s = await versionsScene();
    const broken = { workouts: 'geen' } as unknown as SchemaDocument;
    const third = await makeSchemaVersion(s.ana.account, s.bo.account, {
      number: 3,
      document: broken,
      savedAt: thirdSaved,
    });

    const read = await inOrganisation(s.first, (ctx) =>
      versionsSavedAfter(ctx, selfScopeOf(s.ana), secondSaved),
    );

    expect(read).toEqual([asSummary(third, s.bo.account)]);
  });
});

describe('insertVersion, given a document that does not parse', () => {
  it('stores nothing, since a version is never changed afterwards, and the message holds nothing of it', async () => {
    const s = await versionsScene();
    const before = await versionsOf(s);
    const broken = { workouts: [{ name: 'Geheim', blocks: 'geen' }] } as unknown as SchemaDocument;

    const outcome = inOrganisation(s.first, (ctx) =>
      insertVersion(ctx, s.anaTeam, 3, broken, moment),
    );

    await expect(outcome).rejects.toThrow(new Error('A schema document to store does not parse.'));
    expect(await versionsOf(s)).toEqual(before);
  });
});

describe('the scope, checked before any query', () => {
  /** Values that are not a real scope of `scope`'s class, though they hold its fields. */
  const copiesOf = (scope: ClientTeamScope | ClientSelfScope): unknown[] => [
    { ...scope },
    Object.freeze({ ...scope }),
    Object.create(Object.getPrototypeOf(scope), Object.getOwnPropertyDescriptors(scope)),
  ];

  /** What each of `values` made `work` throw in a transaction that had already failed. */
  async function refusalsOf(
    organisation: Organisation,
    values: readonly unknown[],
    work: (ctx: OrganisationContext, value: unknown) => Promise<unknown>,
  ): Promise<unknown[]> {
    const refusals = [];
    for (const value of values) {
      refusals.push(await refusedInAFailedTransaction(organisation, (ctx) => work(ctx, value)));
    }
    return refusals;
  }

  it('refuses, in newestVersion, a copy or cast of either scope it takes, and any other scope', async () => {
    const s = await versionsScene();
    const wrong = [
      ...copiesOf(s.anaTeam),
      ...copiesOf(selfScopeOf(s.ana)),
      { clientId: s.ana.account.id },
      authorise.practitioner(actorOf(s.bo)),
      await inOrganisation(s.first, (ctx) =>
        authorise.client(ctx, actorOf(s.ana), s.ana.account.id),
      ),
    ];

    const refusals = await refusalsOf(s.first, wrong, (ctx, value) =>
      newestVersion(ctx, value as ClientTeamScope),
    );

    expect(refusals).toEqual(
      Array(wrong.length).fill(new Error('Not a client team or client self scope.')),
    );
  });

  it.each([
    [
      'versionByNumber',
      (ctx: OrganisationContext, value: unknown) =>
        versionByNumber(ctx, value as ClientSelfScope, 1),
    ],
    [
      'versionsSavedAfter',
      (ctx: OrganisationContext, value: unknown) =>
        versionsSavedAfter(ctx, value as ClientSelfScope, null),
    ],
  ] as const)(
    'refuses, in %s, a copy or cast of the client self scope, and the team scope',
    async (_name, read) => {
      const s = await versionsScene();
      const wrong = [
        ...copiesOf(selfScopeOf(s.ana)),
        { organisation: selfScopeOf(s.ana).organisation, clientId: s.ana.account.id },
        s.anaTeam,
      ];

      const refusals = await refusalsOf(s.first, wrong, read);

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client self scope.')));
    },
  );

  it('refuses, in insertVersion, a copy or cast of the team scope, and the client self scope, writing nothing', async () => {
    const s = await versionsScene();
    const before = await versionsOf(s);
    const document = await newDocument(s);
    const wrong = [
      ...copiesOf(s.anaTeam),
      { clientId: s.ana.account.id, practitionerId: s.bo.account.id },
      selfScopeOf(s.ana),
    ];

    const refusals = await refusalsOf(s.first, wrong, (ctx, value) =>
      insertVersion(ctx, value as ClientTeamScope, 3, document, moment),
    );

    expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client team scope.')));
    expect(await versionsOf(s)).toEqual(before);
  });
});
