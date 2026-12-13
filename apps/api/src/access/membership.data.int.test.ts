import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { inOrganisation } from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeMembership,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import type { Actor } from './actor.ts';
import {
  authorise,
  type OwnerScope,
  type OwnerTeamTarget,
  type PractitionerScope,
} from './authorise.ts';
import { allTeams, clientsOf, isActiveMember, teamOf } from './membership.data.ts';

const now = new Date('2026-12-13T09:00:00.000Z');
const clock = testClock(now);
// After the fixed start of the factory's memberships.
const endedAt = new Date('2026-06-01T09:00:00.000Z');

async function practitioner(
  organisation: Organisation,
  fields: Partial<Pick<Account, 'name' | 'state' | 'roleLabel'>> = {},
): Promise<Account> {
  return makeAccount(organisation, { role: 'practitioner', ...fields });
}

async function client(
  organisation: Organisation,
  fields: Partial<Pick<Account, 'name' | 'state'>> = {},
) {
  return makeAccount(organisation, { role: 'client', ...fields });
}

/** A signed-in practitioner — the owner when `owner` — whose last code was accepted at `now`. */
async function signedIn(organisation: Organisation, owner = false): Promise<Actor> {
  return actorOf(
    await signInAs(organisation, owner ? 'owner' : 'practitioner', { clock, secondStepAt: now }),
  );
}

/**
 * A client of `organisation` with one member of each kind: active, ended, deactivated, and
 * ended after a deactivation; and the same team in a second organisation, which no read of the
 * first may show.
 */
async function teams() {
  const [first, second] = await twoOrganisations();
  const make = async (organisation: Organisation) => {
    const theClient = await client(organisation, { name: 'Robin Proef' });
    const active = await practitioner(organisation, { name: 'Bo Actief' });
    const ended = await practitioner(organisation, { name: 'Cas Gestopt' });
    const deactivated = await practitioner(organisation, {
      name: 'Dani Gedeactiveerd',
      state: 'deactivated',
      roleLabel: 'strength_trainer',
    });
    const activeMembership = await makeMembership(theClient, active);
    await makeMembership(theClient, ended, { endedAt });
    const deactivatedMembership = await makeMembership(theClient, deactivated);
    return { theClient, active, ended, deactivated, activeMembership, deactivatedMembership };
  };
  return { first, second, own: await make(first), other: await make(second) };
}

/** The open members of `own`'s client, as `teamOf` gives them, in order of name. */
const openMembers = (own: Awaited<ReturnType<typeof teams>>['own']) => [
  {
    membershipId: own.activeMembership.id,
    practitionerId: own.active.id,
    name: 'Bo Actief',
    roleLabel: 'physio',
    active: true,
  },
  {
    membershipId: own.deactivatedMembership.id,
    practitionerId: own.deactivated.id,
    name: 'Dani Gedeactiveerd',
    roleLabel: 'strength_trainer',
    active: false,
  },
];

describe('isActiveMember', () => {
  it('is true for a practitioner with an open membership and an active account', async () => {
    const { first, own } = await teams();

    expect(
      await inOrganisation(first, (ctx) => isActiveMember(ctx, own.active.id, own.theClient.id)),
    ).toBe(true);
  });

  it.each(['ended', 'deactivated'] as const)(
    'is false for a member whose membership or account is %s',
    async (kind) => {
      const { first, own } = await teams();

      expect(
        await inOrganisation(first, (ctx) => isActiveMember(ctx, own[kind].id, own.theClient.id)),
      ).toBe(false);
    },
  );

  it.each(['invited', 'withdrawn'] as const)(
    'is false for a member whose account is %s',
    async (state) => {
      const [first] = await twoOrganisations();
      const theClient = await client(first);
      const member = await practitioner(first, { state });
      await makeMembership(theClient, member);

      expect(
        await inOrganisation(first, (ctx) => isActiveMember(ctx, member.id, theClient.id)),
      ).toBe(false);
    },
  );

  it('is false for a practitioner never on the team, and for the client themself', async () => {
    const { first, own } = await teams();
    const never = await practitioner(first);

    const answers = await inOrganisation(first, async (ctx) => [
      await isActiveMember(ctx, never.id, own.theClient.id),
      await isActiveMember(ctx, own.theClient.id, own.theClient.id),
    ]);

    expect(answers).toEqual([false, false]);
  });

  it('is false for an active member of one client, asked about another client of the organisation', async () => {
    const { first, own } = await teams();
    const otherClient = await client(first, { name: 'Sam Proef' });
    await makeMembership(otherClient, await practitioner(first));

    const answers = await inOrganisation(first, async (ctx) => [
      await isActiveMember(ctx, own.active.id, otherClient.id),
      await isActiveMember(ctx, own.active.id, own.theClient.id),
    ]);

    expect(answers).toEqual([false, true]);
  });

  it("does not read the second organisation's memberships", async () => {
    const { first, second, other } = await teams();

    const fromFirst = await inOrganisation(first, (ctx) =>
      isActiveMember(ctx, other.active.id, other.theClient.id),
    );
    const fromSecond = await inOrganisation(second, (ctx) =>
      isActiveMember(ctx, other.active.id, other.theClient.id),
    );

    expect([fromFirst, fromSecond]).toEqual([false, true]);
  });
});

describe('clientsOf', () => {
  it('gives the id, name and state of each client the practitioner is an active member of, by name', async () => {
    const [first, second] = await twoOrganisations();
    const actor = await signedIn(first);
    const zoe = await client(first, { name: 'Zoë Proef' });
    const anne = await client(first, { name: 'Anne Proef', state: 'invited' });
    const ended = await client(first, { name: 'Bas Proef' });
    const notOnTeam = await client(first, { name: 'Cor Proef' });
    await makeMembership(zoe, actor.account);
    await makeMembership(anne, actor.account);
    await makeMembership(ended, actor.account, { endedAt });
    await makeMembership(notOnTeam, await practitioner(first));
    const otherClient = await client(second);
    await makeMembership(otherClient, await practitioner(second));

    const clients = await inOrganisation(first, (ctx) =>
      clientsOf(ctx, authorise.practitioner(actor)),
    );

    expect(clients).toEqual([
      { id: anne.id, name: 'Anne Proef', state: 'invited' },
      { id: zoe.id, name: 'Zoë Proef', state: 'active' },
    ]);
  });

  it("gives none for a practitioner of the second organisation, read in the first organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    const otherActor = await signedIn(second);
    await makeMembership(await client(second), otherActor.account);

    const fromFirst = await inOrganisation(first, (ctx) =>
      clientsOf(ctx, authorise.practitioner(otherActor)),
    );
    const fromSecond = await inOrganisation(second, (ctx) =>
      clientsOf(ctx, authorise.practitioner(otherActor)),
    );

    expect(fromFirst).toEqual([]);
    expect(fromSecond).toHaveLength(1);
  });

  it('gives none for a practitioner whose account is deactivated', async () => {
    const [first] = await twoOrganisations();
    const signedInDeactivated = actorOf(
      await signInAs(first, 'practitioner', { clock, account: { state: 'deactivated' } }),
    );
    await makeMembership(await client(first), signedInDeactivated.account);

    expect(
      await inOrganisation(first, (ctx) =>
        clientsOf(ctx, authorise.practitioner(signedInDeactivated)),
      ),
    ).toEqual([]);
  });

  it('refuses a copy of a practitioner scope', async () => {
    const [first] = await twoOrganisations();
    const scope = authorise.practitioner(await signedIn(first));

    await expect(
      inOrganisation(first, (ctx) => clientsOf(ctx, { ...scope } as PractitionerScope)),
    ).rejects.toThrow('Not a practitioner scope.');
  });
});

describe('teamOf', () => {
  it("gives a member's ClientScope the open members, each with whether they are active", async () => {
    const { first, own } = await teams();
    const member = actorOf(await signInAs(first, 'practitioner', { clock }));
    await makeMembership(own.theClient, member.account);

    const team = await inOrganisation(first, async (ctx) =>
      teamOf(ctx, await authorise.client(ctx, member, own.theClient.id)),
    );

    // The member's name, the factory's, comes after the other two.
    expect(team).toEqual([
      ...openMembers(own),
      expect.objectContaining({ practitionerId: member.account.id, active: true }),
    ]);
  });

  it('gives the client their own team, with the same fields', async () => {
    const [first] = await twoOrganisations();
    const signedInClient = await signInAs(first, 'client', { clock });
    const member = await practitioner(first, { name: 'Bo Actief' });
    const membership = await makeMembership(signedInClient.account, member);

    const team = await inOrganisation(first, async (ctx) =>
      teamOf(ctx, await authorise.client(ctx, actorOf(signedInClient), signedInClient.account.id)),
    );

    expect(team).toEqual([
      {
        membershipId: membership.id,
        practitionerId: member.id,
        name: 'Bo Actief',
        roleLabel: 'physio',
        active: true,
      },
    ]);
  });

  it('gives a ClientTeamScope the same list', async () => {
    const { first, own } = await teams();
    const actor = actorOf(await signInAs(first, 'practitioner', { clock }));
    await makeMembership(own.theClient, actor.account, { startedAt: endedAt });
    const withActor = await inOrganisation(first, async (ctx) =>
      teamOf(ctx, await authorise.clientAsPractitioner(ctx, actor, own.theClient.id)),
    );

    expect(withActor.map((member) => member.practitionerId)).toEqual([
      own.active.id,
      own.deactivated.id,
      actor.account.id,
    ]);
  });

  it("gives the owner's team target the open members, the owner on no team", async () => {
    const { first, own } = await teams();
    const owner = await signedIn(first, true);
    const target: OwnerTeamTarget = {
      owner: authorise.ownerChange(owner, clock),
      clientId: own.theClient.id,
    };

    const team = await inOrganisation(first, (ctx) => teamOf(ctx, target));

    expect(team).toEqual(openMembers(own));
  });

  it('gives each of two clients of one organisation their own members only', async () => {
    const { first, own } = await teams();
    const owner = authorise.ownerChange(await signedIn(first, true), clock);
    const otherClient = await client(first, { name: 'Sam Proef' });
    const otherMember = await practitioner(first, { name: 'Eef Ander' });
    const otherMembership = await makeMembership(otherClient, otherMember);

    const [ownTeam, otherTeam] = await inOrganisation(first, async (ctx) => [
      await teamOf(ctx, { owner, clientId: own.theClient.id }),
      await teamOf(ctx, { owner, clientId: otherClient.id }),
    ]);

    expect(ownTeam).toEqual(openMembers(own));
    expect(otherTeam).toEqual([
      {
        membershipId: otherMembership.id,
        practitionerId: otherMember.id,
        name: 'Eef Ander',
        roleLabel: 'physio',
        active: true,
      },
    ]);
  });

  it.each([
    ['abc', () => 'abc'],
    ['an empty text', () => ''],
    ["the client's id in upper case", (id: string) => id.toUpperCase()],
  ])(
    "gives the owner's team target an empty list for %s as the client's id, and sends the database no statement about it",
    async (_text, textOf) => {
      const { first, own } = await teams();
      const owner = authorise.ownerChange(await signedIn(first, true), clock);

      const team = await inOrganisation(first, async (ctx) => {
        const answer = await teamOf(ctx, { owner, clientId: textOf(own.theClient.id) });
        // A statement the database had refused would have ended the transaction.
        await ctx.tx.execute(sql`select 1`);
        return answer;
      });

      expect(team).toEqual([]);
    },
  );

  it("gives the owner's team target nothing of a client of the second organisation", async () => {
    const { first, second, other } = await teams();
    const owner = await signedIn(first, true);
    const target: OwnerTeamTarget = {
      owner: authorise.ownerChange(owner, clock),
      clientId: other.theClient.id,
    };

    expect(await inOrganisation(first, (ctx) => teamOf(ctx, target))).toEqual([]);
    expect(await inOrganisation(second, (ctx) => teamOf(ctx, target))).toEqual(openMembers(other));
  });

  it("refuses a copy of a scope, and an owner's team target whose scope is for reading or a copy", async () => {
    const { first, own } = await teams();
    const owner = await signedIn(first, true);
    const member = actorOf(
      await signInAs(first, 'practitioner', { clock, memberOf: own.theClient }),
    );

    const refusals = await inOrganisation(first, async (ctx) => {
      const clientScope = await authorise.client(ctx, member, own.theClient.id);
      const teamScope = await authorise.clientAsPractitioner(ctx, member, own.theClient.id);
      const clientId = own.theClient.id;
      const targets: unknown[] = [
        { ...clientScope },
        { ...teamScope },
        { owner: authorise.owner(owner), clientId },
        { owner: { ...authorise.ownerChange(owner, clock) }, clientId },
        { clientId },
      ];
      return Promise.all(
        targets.map((target) =>
          teamOf(ctx, target as OwnerTeamTarget).then(
            () => 'answered',
            (error: Error) => error.message,
          ),
        ),
      );
    });

    expect(refusals).toEqual(Array(5).fill('Not a scope of a team.'));
  });
});

describe('allTeams', () => {
  it("gives every client of the organisation with its open members, and whether any is active, by the client's name", async () => {
    const { first, own } = await teams();
    const owner = await signedIn(first, true);
    const noTeam = await client(first, { name: 'Anne Proef', state: 'invited' });
    const onlyEnded = await client(first, { name: 'Zoë Proef' });
    await makeMembership(onlyEnded, own.ended, { endedAt });

    const overview = await inOrganisation(first, (ctx) => allTeams(ctx, authorise.owner(owner)));

    expect(overview).toEqual([
      { id: noTeam.id, name: 'Anne Proef', team: [], hasActiveMember: false },
      {
        id: own.theClient.id,
        name: 'Robin Proef',
        team: openMembers(own),
        hasActiveMember: true,
      },
      { id: onlyEnded.id, name: 'Zoë Proef', team: [], hasActiveMember: false },
    ]);
  });

  it('marks a client whose open members are all deactivated as having no active member', async () => {
    const { first, own } = await teams();
    const owner = await signedIn(first, true);
    const theClient = await client(first, { name: 'Sam Proef' });
    const deactivatedMembership = await makeMembership(theClient, own.deactivated);

    const overview = await inOrganisation(first, (ctx) => allTeams(ctx, authorise.owner(owner)));

    expect(overview.find((entry) => entry.id === theClient.id)).toEqual({
      id: theClient.id,
      name: 'Sam Proef',
      team: [
        {
          membershipId: deactivatedMembership.id,
          practitionerId: own.deactivated.id,
          name: 'Dani Gedeactiveerd',
          roleLabel: 'strength_trainer',
          active: false,
        },
      ],
      hasActiveMember: false,
    });
  });

  it("does not read the second organisation's clients", async () => {
    const { first, second, own, other } = await teams();

    const firstOverview = await inOrganisation(first, async (ctx) =>
      allTeams(ctx, authorise.owner(await signedIn(first, true))),
    );
    const secondOverview = await inOrganisation(second, async (ctx) =>
      allTeams(ctx, authorise.owner(await signedIn(second, true))),
    );

    expect(firstOverview.map((entry) => entry.id)).toEqual([own.theClient.id]);
    expect(secondOverview.map((entry) => entry.id)).toEqual([other.theClient.id]);
  });

  it('refuses a copy of an owner scope', async () => {
    const [first] = await twoOrganisations();
    const scope = authorise.owner(await signedIn(first, true));

    await expect(
      inOrganisation(first, (ctx) => allTeams(ctx, { ...scope } as OwnerScope)),
    ).rejects.toThrow('Not an owner scope.');
  });
});
