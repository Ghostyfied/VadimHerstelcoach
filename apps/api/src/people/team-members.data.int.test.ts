import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { inOrganisation, ownerRow, ownerRows, refusal } from '../../test-support/databases.ts';
import {
  makeAccount,
  makeMembership,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import type { Actor } from '../access/actor.ts';
import { authorise, type ClientTeamScope, type PractitionerScope } from '../access/authorise.ts';
import { type LockedClient, lockClient } from '../accounts/accounts.data.ts';
import { inviteAccount, type NewClient } from '../accounts/invitations.service.ts';
import type { OrganisationContext } from '../db/database.ts';
import { NotFoundError } from '../errors.ts';
import { addFirstMember, addMember, endMember } from './team-members.data.ts';

const moment = new Date('2026-12-14T09:00:00.000Z');
const clock = testClock(moment);

/** A signed-in practitioner of `organisation` — the owner when `owner` — whose last code is fresh. */
async function signedIn(organisation: Organisation, owner = false): Promise<Actor> {
  return actorOf(
    await signInAs(organisation, owner ? 'owner' : 'practitioner', {
      clock,
      secondStepAt: moment,
    }),
  );
}

/** A client invited in `ctx` under `scope`: the `NewClient` that `inviteAccount` gives. */
async function newClientIn(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  email = 'robin@example.test',
): Promise<NewClient> {
  const { newClient } = await inviteAccount(
    ctx,
    scope,
    { role: 'client', name: 'Robin Proef', email, language: 'nl' },
    clock,
  );
  return newClient;
}

const rolledBack = new Error('Rolled back: the transaction was failed on purpose.');

/**
 * What `call` threw when handed the `NewClient` made in the organisation's transaction, called
 * after that transaction had failed — in which the database answers every statement with an error
 * of its own, so an error of the function's own shows it refused before any query. The
 * transaction is rolled back.
 */
async function refusedOnceFailed(
  organisation: Organisation,
  scope: PractitionerScope,
  call: (ctx: OrganisationContext, newClient: NewClient) => Promise<unknown>,
): Promise<unknown> {
  let refused: unknown;
  await inOrganisation(organisation, async (ctx) => {
    const newClient = await newClientIn(ctx, scope);
    await refusal(ctx.tx.execute(sql`select 1 / 0`));
    refused = await call(ctx, newClient).then(
      () => undefined,
      (error: unknown) => error,
    );
    const after = await refusal(ctx.tx.execute(sql`select 1`));
    if (after.code !== '25P02') {
      throw new Error('The transaction had not failed, so it shows nothing.');
    }
    throw rolledBack;
  }).catch((error: unknown) => {
    if (error !== rolledBack) {
      throw error;
    }
  });
  return refused;
}

describe('addFirstMember', () => {
  it("makes the practitioner of the scope the client's one open member, in the NewClient's organisation, started and added by them at the time given", async () => {
    const [first, second] = await twoOrganisations();
    const creator = await signedIn(first);
    const scope = authorise.practitioner(creator);
    const beforeSecond = await ownerRows('team_memberships', second);

    const clientId = await inOrganisation(first, async (ctx) => {
      const newClient = await newClientIn(ctx, scope);
      await addFirstMember(ctx, newClient, scope, moment);
      return newClient.clientId;
    });

    expect(await ownerRows('team_memberships', first)).toEqual([
      {
        id: expect.any(String),
        organisation_id: first.id,
        client_account_id: clientId,
        client_role: 'client',
        practitioner_account_id: creator.account.id,
        practitioner_role: 'practitioner',
        started_at: moment,
        ended_at: null,
        added_by: creator.account.id,
        ended_by: null,
      },
    ]);
    expect(await ownerRows('team_memberships', second)).toEqual(beforeSecond);
  });

  it('takes the first member from the scope it is handed and from nothing of the NewClient: the owner, handed a client another practitioner invited, is the member', async () => {
    const [first] = await twoOrganisations();
    const inviting = authorise.practitioner(await signedIn(first));
    const owner = await signedIn(first, true);

    const clientId = await inOrganisation(first, async (ctx) => {
      const newClient = await newClientIn(ctx, inviting);
      await addFirstMember(ctx, newClient, authorise.practitioner(owner), moment);
      return newClient.clientId;
    });

    expect(await ownerRows('team_memberships', first)).toEqual([
      expect.objectContaining({
        client_account_id: clientId,
        practitioner_account_id: owner.account.id,
        added_by: owner.account.id,
      }),
    ]);
  });

  it("is refused by the database, writing nothing, for a scope of the second organisation's practitioner handed a client of the first", async () => {
    const [first, second] = await twoOrganisations();
    const scope = authorise.practitioner(await signedIn(first));
    const elsewhere = authorise.practitioner(await signedIn(second));
    const before = {
      first: await ownerRows('accounts', first),
      second: await ownerRows('accounts', second),
    };

    const refused = await refusal(
      inOrganisation(first, async (ctx) =>
        addFirstMember(ctx, await newClientIn(ctx, scope), elsewhere, moment),
      ),
    );

    expect(refused.code).toBe('23503');
    expect(await ownerRows('team_memberships', first)).toEqual([]);
    expect(await ownerRows('team_memberships', second)).toEqual([]);
    expect({
      first: await ownerRows('accounts', first),
      second: await ownerRows('accounts', second),
    }).toEqual(before);
  });

  it('refuses, before any query, a value that is not the real NewClient: a copy, an object with its fields, a cast object, a scope in its place', async () => {
    const [first] = await twoOrganisations();
    const scope = authorise.practitioner(await signedIn(first));
    const forgeries: readonly ((made: NewClient) => unknown)[] = [
      (made) => ({ ...made }),
      ({ clientId, organisationId }) => ({ clientId, organisationId }),
      (made) => Object.assign(Object.create(Object.getPrototypeOf(made)), { ...made }),
      () => scope,
    ];

    const refusals = [];
    for (const forge of forgeries) {
      refusals.push(
        await refusedOnceFailed(first, scope, (ctx, made) =>
          addFirstMember(ctx, forge(made) as NewClient, scope, moment),
        ),
      );
    }

    expect(refusals).toEqual(Array(4).fill(new Error('Not a new client.')));
    expect(await ownerRows('team_memberships', first)).toEqual([]);
  });

  it('refuses a NewClient kept from an earlier transaction, and one given in another transaction still open, writing nothing', async () => {
    const [first] = await twoOrganisations();
    const scope = authorise.practitioner(await signedIn(first));
    const stale = await inOrganisation(first, (ctx) => newClientIn(ctx, scope));

    const refusals = await inOrganisation(first, async (ctx) => {
      const own = await newClientIn(ctx, scope, 'bo@example.test');
      const fromTheOther = await inOrganisation(first, (other) =>
        addFirstMember(other, own, scope, moment).catch((error: unknown) => error),
      );
      const fromEarlier = await addFirstMember(ctx, stale, scope, moment).catch(
        (error: unknown) => error,
      );
      return [fromEarlier, fromTheOther];
    });

    expect(refusals).toEqual([new Error('Not a new client.'), new Error('Not a new client.')]);
    expect(await ownerRows('team_memberships', first)).toEqual([]);
  });

  it('refuses, before any query, a value that is not the real PractitionerScope: a copy, a cast object, a scope of another class', async () => {
    const [first] = await twoOrganisations();
    const practitioner = await signedIn(first);
    const scope = authorise.practitioner(practitioner);
    const owner = await signedIn(first, true);
    const scopes: unknown[] = [
      { ...scope },
      { organisation: scope.organisation, practitionerId: scope.practitionerId },
      authorise.owner(owner),
      authorise.ownerChange(owner, clock),
    ];

    const refusals = [];
    for (const wrong of scopes) {
      refusals.push(
        await refusedOnceFailed(first, scope, (ctx, made) =>
          addFirstMember(ctx, made, wrong as PractitionerScope, moment),
        ),
      );
    }

    expect(refusals).toEqual(Array(4).fill(new Error('Not a practitioner scope.')));
    expect(await ownerRows('team_memberships', first)).toEqual([]);
  });
});

/**
 * In the first of two organisations: a client, Robin, whose team has one member, Bo; an active
 * practitioner on no team; another client with a member of their own. In the second: a client and
 * a member of their team. With Bo's scope on Robin, the one the access check gives.
 */
async function teamScene() {
  const [first, second] = await twoOrganisations();
  const client = await makeAccount(first, { role: 'client', name: 'Robin Proef' });
  const member = actorOf(
    await signInAs(first, 'practitioner', { clock, secondStepAt: moment, memberOf: client }),
  );
  const practitioner = await makeAccount(first, { role: 'practitioner' });
  const otherClient = await makeAccount(first, { role: 'client' });
  const otherMembership = await makeMembership(otherClient, practitioner);
  const elsewhereClient = await makeAccount(second, { role: 'client' });
  const elsewhere = await makeAccount(second, { role: 'practitioner' });
  const elsewhereMembership = await makeMembership(elsewhereClient, elsewhere);
  const scope = await inOrganisation(first, (ctx) =>
    authorise.clientAsPractitioner(ctx, member, client.id),
  );
  const [membership] = (await ownerRows('team_memberships', first)).filter(
    (row) => row.client_account_id === client.id,
  );
  return {
    first,
    second,
    client,
    member,
    practitioner,
    otherMembership,
    elsewhere,
    elsewhereMembership,
    scope,
    membershipId: String(membership?.id),
  };
}

/**
 * What `call` threw when handed the client locked in the organisation's transaction under `scope`,
 * called after that transaction had failed — so an error of the function's own shows it refused
 * before any query. The transaction is rolled back.
 */
async function refusedOnceLockedAndFailed(
  organisation: Organisation,
  scope: ClientTeamScope,
  call: (ctx: OrganisationContext, locked: LockedClient) => Promise<unknown>,
): Promise<unknown> {
  let refused: unknown;
  await inOrganisation(organisation, async (ctx) => {
    const locked = await lockClient(ctx, scope);
    await refusal(ctx.tx.execute(sql`select 1 / 0`));
    refused = await call(ctx, locked).then(
      () => undefined,
      (error: unknown) => error,
    );
    const after = await refusal(ctx.tx.execute(sql`select 1`));
    if (after.code !== '25P02') {
      throw new Error('The transaction had not failed, so it shows nothing.');
    }
    throw rolledBack;
  }).catch((error: unknown) => {
    if (error !== rolledBack) {
      throw error;
    }
  });
  return refused;
}

/** Values that are not the real `LockedClient` they are made from. */
const forgedLocks: readonly [string, (made: LockedClient, scope: ClientTeamScope) => unknown][] = [
  ['a copy', (made) => ({ ...made })],
  [
    'an object with its fields',
    ({ clientId, actingAccountId, organisationId }) => ({
      clientId,
      actingAccountId,
      organisationId,
    }),
  ],
  ['a cast object', (made) => Object.assign(Object.create(Object.getPrototypeOf(made)), made)],
  ['the scope in its place', (_made, scope) => scope],
];

type LockedWrite = (
  ctx: OrganisationContext,
  locked: LockedClient,
  s: Awaited<ReturnType<typeof teamScene>>,
) => Promise<unknown>;

const lockedWrites: readonly [string, LockedWrite][] = [
  ['addMember', (ctx, locked, s) => addMember(ctx, locked, s.practitioner.id, moment)],
  ['endMember', (ctx, locked, s) => endMember(ctx, locked, s.membershipId, moment)],
];

describe('addMember', () => {
  it("makes the practitioner an open member of the locked client's team, in the locked row's organisation, started at the time given and added by the acting account, and changes nothing else", async () => {
    const s = await teamScene();
    const before = {
      first: await ownerRows('team_memberships', s.first),
      second: await ownerRows('team_memberships', s.second),
    };

    await inOrganisation(s.first, async (ctx) =>
      addMember(ctx, await lockClient(ctx, s.scope), s.practitioner.id, moment),
    );

    const after = await ownerRows('team_memberships', s.first);
    expect(after.filter((row) => !before.first.some(({ id }) => id === row.id))).toEqual([
      {
        id: expect.any(String),
        organisation_id: s.first.id,
        client_account_id: s.client.id,
        client_role: 'client',
        practitioner_account_id: s.practitioner.id,
        practitioner_role: 'practitioner',
        started_at: moment,
        ended_at: null,
        added_by: s.member.account.id,
        ended_by: null,
      },
    ]);
    expect(after.filter((row) => before.first.some(({ id }) => id === row.id))).toEqual(
      before.first,
    );
    expect(await ownerRows('team_memberships', s.second)).toEqual(before.second);
  });

  it("is refused by the database, writing nothing, for the second organisation's practitioner", async () => {
    const s = await teamScene();
    const before = {
      first: await ownerRows('team_memberships', s.first),
      second: await ownerRows('team_memberships', s.second),
    };

    const refused = await refusal(
      inOrganisation(s.first, async (ctx) =>
        addMember(ctx, await lockClient(ctx, s.scope), s.elsewhere.id, moment),
      ),
    );

    expect(refused.code).toBe('23503');
    expect({
      first: await ownerRows('team_memberships', s.first),
      second: await ownerRows('team_memberships', s.second),
    }).toEqual(before);
  });

  it('is refused by the unique index on open memberships for a practitioner already an open member', async () => {
    const s = await teamScene();
    const before = await ownerRows('team_memberships', s.first);

    const refused = await refusal(
      inOrganisation(s.first, async (ctx) =>
        addMember(ctx, await lockClient(ctx, s.scope), s.member.account.id, moment),
      ),
    );

    expect(refused).toMatchObject({ code: '23505', constraint: 'team_memberships_one_open' });
    expect(await ownerRows('team_memberships', s.first)).toEqual(before);
  });
});

describe('endMember', () => {
  it('ends that membership of the locked client at the time given, ended by the acting account, keeping its row and changing no other', async () => {
    const s = await teamScene();
    const membership = await ownerRow('team_memberships', s.membershipId);
    const others = (await ownerRows('team_memberships', s.first)).filter(
      ({ id }) => id !== s.membershipId,
    );
    const beforeSecond = await ownerRows('team_memberships', s.second);

    await inOrganisation(s.first, async (ctx) =>
      endMember(ctx, await lockClient(ctx, s.scope), s.membershipId, moment),
    );

    expect(await ownerRow('team_memberships', s.membershipId)).toEqual({
      ...membership,
      ended_at: moment,
      ended_by: s.member.account.id,
    });
    expect(
      (await ownerRows('team_memberships', s.first)).filter(({ id }) => id !== s.membershipId),
    ).toEqual(others);
    expect(await ownerRows('team_memberships', s.second)).toEqual(beforeSecond);
  });

  it.each([
    [
      "another client's membership",
      (s: Awaited<ReturnType<typeof teamScene>>) => s.otherMembership.id,
    ],
    [
      "a membership of the second organisation's",
      (s: Awaited<ReturnType<typeof teamScene>>) => s.elsewhereMembership.id,
    ],
    ['an unknown id', () => randomUUID()],
  ])('answers not_found for %s, changing nothing', async (_what, idOf) => {
    const s = await teamScene();
    const before = {
      first: await ownerRows('team_memberships', s.first),
      second: await ownerRows('team_memberships', s.second),
    };

    const refused = await inOrganisation(s.first, async (ctx) =>
      endMember(ctx, await lockClient(ctx, s.scope), idOf(s), moment).catch(
        (error: unknown) => error,
      ),
    );

    expect(refused).toEqual(new NotFoundError('No such member.'));
    expect({
      first: await ownerRows('team_memberships', s.first),
      second: await ownerRows('team_memberships', s.second),
    }).toEqual(before);
  });

  it('answers not_found for a membership of the client already ended, leaving its end as it was', async () => {
    const s = await teamScene();
    const earlier = new Date('2026-06-01T09:00:00.000Z');
    const ended = await makeMembership(s.client, s.practitioner, {
      endedAt: earlier,
      endedBy: s.member.account,
    });
    const before = await ownerRows('team_memberships', s.first);

    const refused = await inOrganisation(s.first, async (ctx) => {
      const locked = await lockClient(ctx, s.scope);
      const error = await endMember(ctx, locked, ended.id, moment).catch((e: unknown) => e);
      // The transaction still works: the database refused no statement.
      await ctx.tx.execute(sql`select 1`);
      return error;
    });

    expect(refused).toEqual(new NotFoundError('No such member.'));
    expect(await ownerRows('team_memberships', s.first)).toEqual(before);
  });
});

describe.each(lockedWrites)(
  '%s, handed something that is not its own locked client',
  (_name, write) => {
    it.each(forgedLocks)('refuses %s with a plain error before any query', async (_what, forge) => {
      const s = await teamScene();
      const before = await ownerRows('team_memberships', s.first);

      const refused = await refusedOnceLockedAndFailed(s.first, s.scope, (ctx, made) =>
        write(ctx, forge(made, s.scope) as LockedClient, s),
      );

      expect(refused).toEqual(new Error('Not a locked client.'));
      expect(await ownerRows('team_memberships', s.first)).toEqual(before);
    });

    it('refuses a locked client kept from an earlier transaction, and one given in another transaction still open, writing nothing', async () => {
      const s = await teamScene();
      const before = await ownerRows('team_memberships', s.first);
      const stale = await inOrganisation(s.first, (ctx) => lockClient(ctx, s.scope));

      const refusals = await inOrganisation(s.first, async (ctx) => {
        const own = await lockClient(ctx, s.scope);
        const fromTheOther = await inOrganisation(s.first, (other) =>
          write(other, own, s).catch((error: unknown) => error),
        );
        const fromEarlier = await write(ctx, stale, s).catch((error: unknown) => error);
        return [fromEarlier, fromTheOther];
      });

      expect(refusals).toEqual([
        new Error('Not a locked client.'),
        new Error('Not a locked client.'),
      ]);
      expect(await ownerRows('team_memberships', s.first)).toEqual(before);
    });
  },
);
