import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { inOrganisation, ownerRows, refusal } from '../../test-support/databases.ts';
import { type Organisation, twoOrganisations } from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import type { Actor } from '../access/actor.ts';
import { authorise, type PractitionerScope } from '../access/authorise.ts';
import { inviteAccount, type NewClient } from '../accounts/invitations.service.ts';
import type { OrganisationContext } from '../db/database.ts';
import { addFirstMember } from './team-members.data.ts';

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
