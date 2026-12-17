import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import { makeUpdatesSeen, twoOrganisations } from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientSelfScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { markUpdatesSeen, updatesSeenAt } from './updates.data.ts';

const clock = testClock(new Date('2026-03-02T08:00:00.000Z'));
const earlier = new Date('2026-03-01T09:30:00.125Z');
const seen = new Date('2026-03-02T10:15:00.250Z');
const later = new Date('2026-03-03T11:45:00.375Z');

/** The scope `authorise.clientSelf` gives the signed-in client. */
const selfScopeOf = (client: SignedIn): ClientSelfScope => authorise.clientSelf(actorOf(client));

/**
 * In the first of two organisations: Ana, a client who marked the updates seen up to `seen`; Ben, a
 * second client, who has marked none; and Bo, a practitioner on both their teams. In the second: a
 * client who marked them seen up to `later`.
 */
async function updatesScene() {
  const [first, second] = await twoOrganisations();
  const ana = await signInAs(first, 'client', { clock });
  const ben = await signInAs(first, 'client', { clock });
  const bo = await signInAs(first, 'practitioner', { clock, memberOf: ana.account });
  const elsewhereClient = await signInAs(second, 'client', { clock });
  await makeUpdatesSeen(ana.account, { seenAt: seen });
  await makeUpdatesSeen(elsewhereClient.account, { seenAt: later });
  return { first, second, ana, ben, bo, elsewhereClient };
}

type Scene = Awaited<ReturnType<typeof updatesScene>>;

/** Both organisations' marks, read through the owner role. */
async function marksOf(s: Scene) {
  return {
    first: await ownerRows('client_updates_seen', s.first),
    second: await ownerRows('client_updates_seen', s.second),
  };
}

/** The time each client's mark holds, read through the owner role; undefined for none. */
async function seenAtOf(s: Scene, client: SignedIn): Promise<Date | undefined> {
  const rows = await ownerRows('client_updates_seen', s.first);
  return rows.find((row) => row.client_account_id === client.account.id)?.seen_at as
    | Date
    | undefined;
}

describe('updatesSeenAt', () => {
  it("reads the client's own mark, and null for a second client of the organisation who has none", async () => {
    const s = await updatesScene();

    const read = await inOrganisation(s.first, async (ctx) => [
      await updatesSeenAt(ctx, selfScopeOf(s.ana)),
      await updatesSeenAt(ctx, selfScopeOf(s.ben)),
    ]);

    expect(read).toEqual([seen, null]);
  });

  it("reads null for the second organisation's client from the first organisation's context, and their own from theirs", async () => {
    const s = await updatesScene();

    const fromFirst = await inOrganisation(s.first, (ctx) =>
      updatesSeenAt(ctx, selfScopeOf(s.elsewhereClient)),
    );
    const fromSecond = await inOrganisation(s.second, async (ctx) => [
      await updatesSeenAt(ctx, selfScopeOf(s.elsewhereClient)),
      await updatesSeenAt(ctx, selfScopeOf(s.ana)),
    ]);

    expect(fromFirst).toBeNull();
    expect(fromSecond).toEqual([later, null]);
  });
});

describe('markUpdatesSeen', () => {
  it('stores the mark of a client who had none, leaving the other marks as they were', async () => {
    const s = await updatesScene();
    const before = await marksOf(s);

    await inOrganisation(s.first, (ctx) => markUpdatesSeen(ctx, selfScopeOf(s.ben), earlier));

    const after = await marksOf(s);
    expect(after.second).toEqual(before.second);
    expect(after.first).toEqual(
      expect.arrayContaining([
        ...before.first,
        {
          organisation_id: s.first.id,
          client_account_id: s.ben.account.id,
          client_role: 'client',
          seen_at: earlier,
        },
      ]),
    );
    expect(after.first).toHaveLength(before.first.length + 1);
  });

  it('moves the mark on to a later time, to the millisecond', async () => {
    const s = await updatesScene();

    await inOrganisation(s.first, (ctx) => markUpdatesSeen(ctx, selfScopeOf(s.ana), later));

    expect(await seenAtOf(s, s.ana)).toEqual(later);
    expect(await inOrganisation(s.first, (ctx) => updatesSeenAt(ctx, selfScopeOf(s.ana)))).toEqual(
      later,
    );
  });

  it.each([
    ['an earlier time', earlier],
    ['the same time', seen],
    ['a millisecond before it', new Date(seen.getTime() - 1)],
  ])('never moves the mark back: given %s, it keeps the stored one', async (_what, upTo) => {
    const s = await updatesScene();
    const before = await marksOf(s);

    await inOrganisation(s.first, (ctx) => markUpdatesSeen(ctx, selfScopeOf(s.ana), upTo));

    expect(await marksOf(s)).toEqual(before);
  });

  it("changes only the scope's client's mark, never a second client's of the organisation", async () => {
    const s = await updatesScene();
    await makeUpdatesSeen(s.ben.account, { seenAt: earlier });

    await inOrganisation(s.first, (ctx) => markUpdatesSeen(ctx, selfScopeOf(s.ana), later));

    expect(await seenAtOf(s, s.ben)).toEqual(earlier);
    expect(await seenAtOf(s, s.ana)).toEqual(later);
  });

  it("is refused for the second organisation's client from the first organisation's context, changing nothing", async () => {
    const s = await updatesScene();
    const before = await marksOf(s);
    const muchLater = new Date(later.getTime() + 86_400_000);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) =>
        markUpdatesSeen(ctx, selfScopeOf(s.elsewhereClient), muchLater),
      ),
    );

    // The client's organisation is read from an account the context cannot see, so the row has
    // none, which the isolation policy refuses.
    expect(refused.code).toBe('42501');
    expect(await marksOf(s)).toEqual(before);
  });
});

describe('the scope, checked before any query', () => {
  it.each([
    [
      'updatesSeenAt',
      (ctx: OrganisationContext, value: unknown) => updatesSeenAt(ctx, value as ClientSelfScope),
    ],
    [
      'markUpdatesSeen',
      (ctx: OrganisationContext, value: unknown) =>
        markUpdatesSeen(ctx, value as ClientSelfScope, later),
    ],
  ] as const)(
    'refuses, in %s, a copy or cast of the client self scope, and the team scope, writing nothing',
    async (_name, work) => {
      const s = await updatesScene();
      const before = await marksOf(s);
      const scope = selfScopeOf(s.ana);
      const wrong = [
        { ...scope },
        Object.freeze({ ...scope }),
        Object.create(Object.getPrototypeOf(scope), Object.getOwnPropertyDescriptors(scope)),
        { organisation: scope.organisation, clientId: scope.clientId },
        await inOrganisation(s.first, (ctx) =>
          authorise.clientAsPractitioner(ctx, actorOf(s.bo), s.ana.account.id),
        ),
      ];
      const refusals = [];

      for (const value of wrong) {
        refusals.push(await refusedInAFailedTransaction(s.first, (ctx) => work(ctx, value)));
      }

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client self scope.')));
      expect(await marksOf(s)).toEqual(before);
    },
  );
});
