import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
  untilALockIsAwaited,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type HandledMark,
  makeHandledMark,
  makeMembership,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError } from '../errors.ts';
import { insertMark, lockMarking, marksOf, undoMark } from './handled-marks.data.ts';
import type { MarkFacts } from './overview.rules.ts';

// Far from the real date, so a time the database's own clock set could not pass for one of these.
const now = new Date('2026-02-10T10:30:00.250Z');
const later = new Date('2026-02-11T08:00:00.500Z');
const upTo = new Date('2026-02-10T09:15:00.125Z');
const clock = testClock(now);

const markedFirst = new Date('2026-02-01T09:00:00.000Z');
const markedSecond = new Date('2026-02-03T09:00:00.000Z');
const markedThird = new Date('2026-02-05T09:00:00.000Z');

const notTheNewest = new ConflictError("The mark is not the client's newest, or is undone.");

/**
 * In the first of two organisations: Ana and Ben, clients, both on the team of Bo, a practitioner,
 * and Cor, a second practitioner on Ana's team. In the second: a client on the team of a
 * practitioner of their own.
 */
async function marksScene() {
  const [first, second] = await twoOrganisations();
  const ana = await signInAs(first, 'client', { clock, account: { name: 'Ana Proef' } });
  const ben = await signInAs(first, 'client', { clock, account: { name: 'Ben Proef' } });
  const bo = await signInAs(first, 'practitioner', { clock, memberOf: ana.account });
  const cor = await signInAs(first, 'practitioner', { clock, memberOf: ana.account });
  await makeMembership(ben.account, bo.account);
  const elsewhereClient = await signInAs(second, 'client', { clock });
  const elsewhere = await signInAs(second, 'practitioner', {
    clock,
    memberOf: elsewhereClient.account,
  });
  return { first, second, ana, ben, bo, cor, elsewhereClient, elsewhere };
}

type Scene = Awaited<ReturnType<typeof marksScene>>;

/** The scope `authorise.clientAsPractitioner` gives `practitioner` on `client`, in its organisation. */
function teamScopeOf(practitioner: SignedIn, client: SignedIn): Promise<ClientTeamScope> {
  return inOrganisation({ id: client.account.organisationId }, (ctx) =>
    authorise.clientAsPractitioner(ctx, actorOf(practitioner), client.account.id),
  );
}

/** Bo's and Cor's scopes on Ana, Bo's on Ben, and the second organisation's on their client. */
async function scopesOf(s: Scene) {
  return {
    ana: await teamScopeOf(s.bo, s.ana),
    corOnAna: await teamScopeOf(s.cor, s.ana),
    ben: await teamScopeOf(s.bo, s.ben),
    elsewhere: await teamScopeOf(s.elsewhere, s.elsewhereClient),
  };
}

/** Every mark of both organisations, every column, read through the owner role. */
async function rowsOf(s: Scene) {
  return {
    first: await ownerRows('handled_marks', s.first),
    second: await ownerRows('handled_marks', s.second),
  };
}

/** One mark's row, every column, read through the owner role. */
async function storedRow(s: Scene, id: string) {
  return (await rowsOf(s)).first.find((row) => row.id === id);
}

/** A mark as `marksOf` answers it. */
function asFacts(mark: HandledMark): MarkFacts {
  return {
    id: mark.id,
    upTo: mark.upTo,
    markedBy: mark.markedBy,
    markedAt: mark.markedAt,
    undoneBy: mark.undoneBy,
    undoneAt: mark.undoneAt,
  };
}

/** What `undoMark` threw in the organisation's context, after which the transaction still worked. */
function undoRefusal(s: Scene, scope: ClientTeamScope, markId: string): Promise<unknown> {
  return inOrganisation(s.first, async (ctx) => {
    const outcome = await undoMark(ctx, scope, markId, later).then(
      () => undefined,
      (error: unknown) => error,
    );
    await ctx.tx.execute(sql`select 1`);
    return outcome;
  });
}

describe('insertMark', () => {
  it("stores the client's mark up to `upTo`, by the scope's practitioner at now, not undone, and answers its id, changing no other row of either organisation", async () => {
    const s = await marksScene();
    await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedFirst });
    await makeHandledMark(s.ben.account, s.bo.account);
    await makeHandledMark(s.elsewhereClient.account, s.elsewhere.account);
    const { corOnAna } = await scopesOf(s);
    const before = await rowsOf(s);

    const { id } = await inOrganisation(s.first, (ctx) => insertMark(ctx, corOnAna, upTo, now));

    const after = await rowsOf(s);
    expect(after.first.find((row) => row.id === id)).toEqual({
      id,
      organisation_id: s.first.id,
      client_account_id: s.ana.account.id,
      client_role: 'client',
      up_to: upTo,
      marked_by: s.cor.account.id,
      marked_by_role: 'practitioner',
      marked_at: now,
      undone_by: null,
      undone_by_role: 'practitioner',
      undone_at: null,
    });
    expect({ ...after, first: after.first.filter((row) => row.id !== id) }).toEqual(before);
  });

  it("is refused for a client of the second organisation from the first organisation's context, storing nothing", async () => {
    const s = await marksScene();
    const { elsewhere } = await scopesOf(s);
    const before = await rowsOf(s);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) => insertMark(ctx, elsewhere, upTo, now)),
    );

    // The client's organisation is read from an account the context cannot see, so the row has
    // none, which the isolation policy refuses.
    expect(refused.code).toBe('42501');
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('marksOf', () => {
  it('answers every mark of the client, undone ones among them, with authors as account ids, in the order they were made', async () => {
    const s = await marksScene();
    const third = await makeHandledMark(s.ana.account, s.cor.account, { markedAt: markedThird });
    const first = await makeHandledMark(s.ana.account, s.bo.account, {
      markedAt: markedFirst,
      upTo: new Date('2026-01-31T18:00:00.000Z'),
    });
    const second = await makeHandledMark(s.ana.account, s.bo.account, {
      markedAt: markedSecond,
      undoneAt: markedThird,
      undoneBy: s.cor.account,
    });
    const { ana } = await scopesOf(s);

    const marks = await inOrganisation(s.first, (ctx) => marksOf(ctx, ana));

    expect(marks).toEqual([asFacts(first), asFacts(second), asFacts(third)]);
    expect(marks[1]).toMatchObject({ undoneBy: s.cor.account.id, undoneAt: markedThird });
  });

  it('answers none for a client with no mark', async () => {
    const s = await marksScene();
    await makeHandledMark(s.ben.account, s.bo.account);
    const { ana } = await scopesOf(s);

    expect(await inOrganisation(s.first, (ctx) => marksOf(ctx, ana))).toEqual([]);
  });

  it("reads none of a second client's of the organisation, nor of the second organisation's, even with a scope of their client", async () => {
    const s = await marksScene();
    const ben = await makeHandledMark(s.ben.account, s.bo.account);
    await makeHandledMark(s.elsewhereClient.account, s.elsewhere.account);
    const scopes = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await marksOf(ctx, scopes.ana),
      await marksOf(ctx, scopes.elsewhere),
      await marksOf(ctx, scopes.ben),
    ]);

    expect(read).toEqual([[], [], [asFacts(ben)]]);
  });
});

/**
 * Whether another connection, of the owner role, could take the marking lock of the client
 * `clientId` at once: false when a lock the work holds stands in its way. The lock's key is worked
 * out apart from the data module: "mark" in ASCII, and the hash of the client's id.
 */
async function markingLockableAtOnce(clientId: string): Promise<boolean> {
  const holder = await workerOwnerPool().connect();
  try {
    await holder.query('begin');
    const { rows } = await holder.query<{ got: boolean }>(
      'select pg_try_advisory_xact_lock($1::int, hashtext($2::text)) as got',
      [0x6d61726b, clientId],
    );
    return rows[0]?.got === true;
  } finally {
    await holder.query('rollback');
    holder.release();
  }
}

describe('lockMarking', () => {
  it("holds the client's marking lock until the transaction ends, and not another client's", async () => {
    const s = await marksScene();
    const { ana } = await scopesOf(s);

    const unlocked = await inOrganisation(s.first, async (ctx) => {
      await marksOf(ctx, ana);
      return markingLockableAtOnce(s.ana.account.id);
    });
    const whileHeld = await inOrganisation(s.first, async (ctx) => {
      await lockMarking(ctx, ana);
      return [
        await markingLockableAtOnce(s.ana.account.id),
        await markingLockableAtOnce(s.ben.account.id),
      ];
    });
    const afterwards = await markingLockableAtOnce(s.ana.account.id);

    expect(unlocked).toBe(true);
    expect(whileHeld).toEqual([false, true]);
    expect(afterwards).toBe(true);
  });

  it("makes a second transaction that takes it wait until the first has ended, then read the first's mark", async () => {
    const s = await marksScene();
    const { ana, corOnAna } = await scopesOf(s);
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let firstHolds = (): void => {};
    const holding = new Promise<void>((resolve) => {
      firstHolds = resolve;
    });

    const first = inOrganisation(s.first, async (ctx) => {
      await lockMarking(ctx, ana);
      await insertMark(ctx, ana, upTo, now);
      firstHolds();
      await released;
    });
    await holding;
    let settled = false;
    const second = inOrganisation(s.first, async (ctx) => {
      await lockMarking(ctx, corOnAna);
      return marksOf(ctx, corOnAna);
    }).finally(() => {
      settled = true;
    });
    await untilALockIsAwaited(() => settled);
    const waited = !settled;
    release();
    await first;

    expect(waited).toBe(true);
    expect((await second).map((mark) => [mark.markedBy, mark.upTo])).toEqual([
      [s.bo.account.id, upTo],
    ]);
  });
});

describe('undoMark', () => {
  it("undoes the client's newest mark by the scope's practitioner at now, setting only when and by whom, and changes no other row", async () => {
    const s = await marksScene();
    await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedFirst });
    const newest = await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedSecond });
    // A later mark of another client, which an undo not limited to its client would count.
    await makeHandledMark(s.ben.account, s.bo.account, { markedAt: markedThird });
    await makeHandledMark(s.elsewhereClient.account, s.elsewhere.account, {
      markedAt: markedThird,
    });
    const { corOnAna } = await scopesOf(s);
    const before = await rowsOf(s);
    const stored = await storedRow(s, newest.id);

    await inOrganisation(s.first, (ctx) => undoMark(ctx, corOnAna, newest.id, later));

    expect(stored).toMatchObject({ undone_at: null, undone_by: null });
    expect(await storedRow(s, newest.id)).toEqual({
      ...stored,
      undone_at: later,
      undone_by: s.cor.account.id,
    });
    const others = (rows: Awaited<ReturnType<typeof rowsOf>>) => ({
      first: rows.first.filter((row) => row.id !== newest.id),
      second: rows.second,
    });
    expect(others(await rowsOf(s))).toEqual(others(before));
  });

  it('answers conflict for a mark with a later one of the client, undone or not, changing nothing and leaving the transaction working', async () => {
    const s = await marksScene();
    const first = await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedFirst });
    const second = await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedSecond });
    await makeHandledMark(s.ana.account, s.bo.account, {
      markedAt: markedThird,
      undoneAt: later,
    });
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    const refused = [await undoRefusal(s, ana, first.id), await undoRefusal(s, ana, second.id)];

    expect(refused).toEqual([notTheNewest, notTheNewest]);
    expect(await rowsOf(s)).toEqual(before);
  });

  it('takes the mark with the greater id as the later of two made at the same instant', async () => {
    const s = await marksScene();
    const marks = [
      await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedSecond }),
      await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedSecond }),
    ].sort((a, b) => (a.id < b.id ? -1 : 1));
    const [lower, greater] = marks as [HandledMark, HandledMark];
    const { ana } = await scopesOf(s);

    const refused = await undoRefusal(s, ana, lower.id);
    await inOrganisation(s.first, (ctx) => undoMark(ctx, ana, greater.id, later));

    expect(refused).toEqual(notTheNewest);
    expect(await storedRow(s, lower.id)).toMatchObject({ undone_at: null });
    expect(await storedRow(s, greater.id)).toMatchObject({ undone_at: later });
  });

  it('answers conflict for a mark undone already, leaving its undo as it was', async () => {
    const s = await marksScene();
    const newest = await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedSecond });
    const { ana, corOnAna } = await scopesOf(s);

    await inOrganisation(s.first, (ctx) => undoMark(ctx, ana, newest.id, now));
    const undone = await storedRow(s, newest.id);
    const refused = await undoRefusal(s, corOnAna, newest.id);

    expect(undone).toMatchObject({ undone_at: now, undone_by: s.bo.account.id });
    expect(refused).toEqual(notTheNewest);
    expect(await storedRow(s, newest.id)).toEqual(undone);
  });

  it('answers conflict for a mark that a later one, made after it was read, has followed, undoing nothing', async () => {
    const s = await marksScene();
    const read = await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedFirst });
    const { ana } = await scopesOf(s);

    const outcome = await inOrganisation(s.first, async (ctx) => {
      const marks = await marksOf(ctx, ana);
      // Another member's mark, committed on its own connection between the read and the update.
      await makeHandledMark(s.ana.account, s.cor.account, { markedAt: markedSecond });
      const refused = await undoMark(ctx, ana, read.id, later).then(
        () => undefined,
        (error: unknown) => error,
      );
      return { marks, refused };
    });

    expect(outcome).toEqual({ marks: [asFacts(read)], refused: notTheNewest });
    expect(await storedRow(s, read.id)).toMatchObject({ undone_at: null, undone_by: null });
  });

  it('answers conflict, before any query, for an id not in the database form', async () => {
    const s = await marksScene();
    const newest = await makeHandledMark(s.ana.account, s.bo.account);
    const { ana } = await scopesOf(s);

    const refused = await refusedInAFailedTransaction(s.first, (ctx) =>
      undoMark(ctx, ana, newest.id.toUpperCase(), later),
    );

    expect(refused).toEqual(notTheNewest);
  });

  it("answers conflict for a second client's mark of the organisation and for the second organisation's, undoing nothing", async () => {
    const s = await marksScene();
    await makeHandledMark(s.ana.account, s.bo.account, { markedAt: markedFirst });
    // Ben's mark is later than every mark of Ana's, so only the filter on the client can refuse it.
    const ben = await makeHandledMark(s.ben.account, s.bo.account, { markedAt: markedThird });
    const elsewhereMark = await makeHandledMark(s.elsewhereClient.account, s.elsewhere.account);
    const scopes = await scopesOf(s);
    const before = await rowsOf(s);

    const refused = [];
    for (const [scope, id] of [
      [scopes.ana, ben.id],
      [scopes.ana, elsewhereMark.id],
      [scopes.elsewhere, elsewhereMark.id],
    ] as const) {
      refused.push(await undoRefusal(s, scope, id));
    }

    expect(refused).toEqual([notTheNewest, notTheNewest, notTheNewest]);
    expect(await rowsOf(s)).toEqual(before);
  });
});

describe('the scope, checked before any query', () => {
  /** Values that are not a real client team scope, though they hold its fields, and a self scope. */
  const wrongScopes = (scope: ClientTeamScope, client: SignedIn): unknown[] => [
    { ...scope },
    Object.freeze({ ...scope }),
    Object.create(Object.getPrototypeOf(scope), Object.getOwnPropertyDescriptors(scope)),
    { clientId: scope.clientId, practitionerId: scope.practitionerId },
    authorise.clientSelf(actorOf(client)),
  ];

  it.each([
    [
      'insertMark',
      (ctx: OrganisationContext, value: unknown) =>
        insertMark(ctx, value as ClientTeamScope, upTo, now),
    ],
    [
      'lockMarking',
      (ctx: OrganisationContext, value: unknown) => lockMarking(ctx, value as ClientTeamScope),
    ],
    [
      'marksOf',
      (ctx: OrganisationContext, value: unknown) => marksOf(ctx, value as ClientTeamScope),
    ],
    [
      'undoMark',
      (ctx: OrganisationContext, value: unknown, markId: string) =>
        undoMark(ctx, value as ClientTeamScope, markId, later),
    ],
  ] as const)(
    'refuses, in %s, a copy or cast of the client team scope, and the client self scope, writing nothing',
    async (_name, work) => {
      const s = await marksScene();
      const mark = await makeHandledMark(s.ana.account, s.bo.account);
      const { ana } = await scopesOf(s);
      const before = await rowsOf(s);
      const wrong = wrongScopes(ana, s.ana);
      const refusals = [];

      for (const value of wrong) {
        refusals.push(
          await refusedInAFailedTransaction(s.first, (ctx) => work(ctx, value, mark.id)),
        );
      }

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client team scope.')));
      expect(await rowsOf(s)).toEqual(before);
    },
  );
});
