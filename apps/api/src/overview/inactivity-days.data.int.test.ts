import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import {
  makeInactivityDays,
  makeMembership,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, type SignedIn, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type ClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { inactivityDaysOf, setInactivityDays } from './inactivity-days.data.ts';

// Far from the real date, so a time the database's own clock set could not pass for one of these.
const now = new Date('2026-02-10T10:30:00.250Z');
const later = new Date('2026-02-11T08:00:00.500Z');
const latest = new Date('2026-02-12T16:45:00.750Z');
const clock = testClock(now);

/**
 * In the first of two organisations: Ana and Ben, clients, both on the team of Bo, a practitioner,
 * and Cor, a second practitioner on Ana's team. In the second: a client on the team of a
 * practitioner of their own.
 */
async function daysScene() {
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

type Scene = Awaited<ReturnType<typeof daysScene>>;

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

/** Every row of the table of both organisations, every column, read through the owner role. */
async function rowsOf(s: Scene) {
  return {
    first: await ownerRows('client_inactivity_days', s.first),
    second: await ownerRows('client_inactivity_days', s.second),
  };
}

/** `rows` but those of the client `clientId`. */
function othersOf(rows: Awaited<ReturnType<typeof rowsOf>>, clientId: string) {
  return {
    first: rows.first.filter((row) => row.client_account_id !== clientId),
    second: rows.second.filter((row) => row.client_account_id !== clientId),
  };
}

/** The rows of the client `clientId`, every column, read through the owner role. */
async function rowsOfClient(s: Scene, clientId: string) {
  return (await rowsOf(s)).first.filter((row) => row.client_account_id === clientId);
}

describe('inactivityDaysOf', () => {
  it("answers the client's own days", async () => {
    const s = await daysScene();
    await makeInactivityDays(s.ana.account, s.bo.account, { days: 14 });
    const { ana } = await scopesOf(s);

    expect(await inOrganisation(s.first, (ctx) => inactivityDaysOf(ctx, ana))).toBe(14);
  });

  it('answers null for a client with no row, and for one whose days were cleared', async () => {
    const s = await daysScene();
    await makeInactivityDays(s.ben.account, s.bo.account, { days: null });
    const { ana, ben } = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await inactivityDaysOf(ctx, ana),
      await inactivityDaysOf(ctx, ben),
    ]);

    expect(read).toEqual([null, null]);
  });

  it("reads none of a second client's of the organisation, nor of the second organisation's, even with a scope of their client", async () => {
    const s = await daysScene();
    await makeInactivityDays(s.ben.account, s.bo.account, { days: 21 });
    await makeInactivityDays(s.elsewhereClient.account, s.elsewhere.account, { days: 30 });
    const scopes = await scopesOf(s);

    const read = await inOrganisation(s.first, async (ctx) => [
      await inactivityDaysOf(ctx, scopes.ana),
      await inactivityDaysOf(ctx, scopes.elsewhere),
      await inactivityDaysOf(ctx, scopes.ben),
    ]);

    expect(read).toEqual([null, null, 21]);
  });
});

describe('setInactivityDays', () => {
  it("stores the client's days on one row, set by the scope's practitioner at now, changing no other row of either organisation", async () => {
    const s = await daysScene();
    await makeInactivityDays(s.ben.account, s.bo.account, { days: 21 });
    await makeInactivityDays(s.elsewhereClient.account, s.elsewhere.account, { days: 30 });
    const { ana } = await scopesOf(s);
    const before = await rowsOf(s);

    await inOrganisation(s.first, (ctx) => setInactivityDays(ctx, ana, 14, now));

    expect(await rowsOfClient(s, s.ana.account.id)).toEqual([
      {
        organisation_id: s.first.id,
        client_account_id: s.ana.account.id,
        client_role: 'client',
        days: 14,
        set_by: s.bo.account.id,
        set_by_role: 'practitioner',
        set_at: now,
      },
    ]);
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
    expect(await inOrganisation(s.first, (ctx) => inactivityDaysOf(ctx, ana))).toBe(14);
  });

  it('clears the days with null and sets them again, each time on the same one row, by whoever changed it last and when', async () => {
    const s = await daysScene();
    await makeInactivityDays(s.ben.account, s.bo.account, { days: 21 });
    const { ana, corOnAna } = await scopesOf(s);
    const before = await rowsOf(s);
    const rowOfAna = (days: number | null, by: SignedIn, at: Date) => [
      {
        organisation_id: s.first.id,
        client_account_id: s.ana.account.id,
        client_role: 'client',
        days,
        set_by: by.account.id,
        set_by_role: 'practitioner',
        set_at: at,
      },
    ];

    await inOrganisation(s.first, (ctx) => setInactivityDays(ctx, ana, 14, now));
    const set = await rowsOfClient(s, s.ana.account.id);
    await inOrganisation(s.first, (ctx) => setInactivityDays(ctx, corOnAna, null, later));
    const cleared = await rowsOfClient(s, s.ana.account.id);
    const clearedRead = await inOrganisation(s.first, (ctx) => inactivityDaysOf(ctx, ana));
    await inOrganisation(s.first, (ctx) => setInactivityDays(ctx, ana, 60, latest));
    const setAgain = await rowsOfClient(s, s.ana.account.id);

    expect(set).toEqual(rowOfAna(14, s.bo, now));
    expect(cleared).toEqual(rowOfAna(null, s.cor, later));
    expect(clearedRead).toBeNull();
    expect(setAgain).toEqual(rowOfAna(60, s.bo, latest));
    expect(await inOrganisation(s.first, (ctx) => inactivityDaysOf(ctx, ana))).toBe(60);
    expect(othersOf(await rowsOf(s), s.ana.account.id)).toEqual(othersOf(before, s.ana.account.id));
  });

  it("changes a second client's row of the organisation only with that client's scope", async () => {
    const s = await daysScene();
    await makeInactivityDays(s.ana.account, s.bo.account, { days: 14 });
    await makeInactivityDays(s.ben.account, s.bo.account, { days: 21 });
    const { ana } = await scopesOf(s);
    const benBefore = await rowsOfClient(s, s.ben.account.id);

    await inOrganisation(s.first, (ctx) => setInactivityDays(ctx, ana, null, later));

    expect(await rowsOfClient(s, s.ben.account.id)).toEqual(benBefore);
    expect((await rowsOfClient(s, s.ana.account.id)).map((row) => row.days)).toEqual([null]);
  });

  it("is refused for a client of the second organisation from the first organisation's context, storing and changing nothing", async () => {
    const s = await daysScene();
    await makeInactivityDays(s.elsewhereClient.account, s.elsewhere.account, { days: 30 });
    const { elsewhere } = await scopesOf(s);
    const before = await rowsOf(s);

    const refused = await refusal(
      inOrganisation(s.first, (ctx) => setInactivityDays(ctx, elsewhere, 14, now)),
    );

    // The client's organisation is read from an account the context cannot see, so the row has
    // none, which the isolation policy refuses.
    expect(refused.code).toBe('42501');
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
      'inactivityDaysOf',
      (ctx: OrganisationContext, value: unknown) => inactivityDaysOf(ctx, value as ClientTeamScope),
    ],
    [
      'setInactivityDays',
      (ctx: OrganisationContext, value: unknown) =>
        setInactivityDays(ctx, value as ClientTeamScope, 14, now),
    ],
  ] as const)(
    'refuses, in %s, a copy or cast of the client team scope, and the client self scope, writing nothing',
    async (_name, work) => {
      const s = await daysScene();
      await makeInactivityDays(s.ana.account, s.bo.account, { days: 21 });
      const { ana } = await scopesOf(s);
      const before = await rowsOf(s);
      const wrong = wrongScopes(ana, s.ana);
      const refusals = [];

      for (const value of wrong) {
        refusals.push(await refusedInAFailedTransaction(s.first, (ctx) => work(ctx, value)));
      }

      expect(refusals).toEqual(Array(wrong.length).fill(new Error('Not a client team scope.')));
      expect(await rowsOf(s)).toEqual(before);
    },
  );
});
