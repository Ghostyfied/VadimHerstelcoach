import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import { makeAccount, makeInvitation, twoOrganisations } from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import type { Actor } from '../access/actor.ts';
import {
  authorise,
  type ClientScope,
  type ClientTeamScope,
  type PractitionerScope,
} from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { NotAllowedError } from '../errors.ts';
import { activePractitioners, create, list, resendInvitation, summary } from './clients.service.ts';

const moment = new Date('2026-12-14T09:00:00.000Z');
const inAWeek = new Date(moment.getTime() + 7 * 24 * 60 * 60_000);

/**
 * An invited client of the first of two organisations, a member of their team signed in, and the
 * three scopes the member's access check gives: for the client's data, for the client's record,
 * and for what is about no one client.
 */
async function member() {
  const clock = testClock(moment);
  const [first, second] = await twoOrganisations();
  const client = await makeAccount(first, { role: 'client', state: 'invited' });
  await makeInvitation(client, { expiresAt: inAWeek });
  const actor = actorOf(await signInAs(first, 'practitioner', { clock, memberOf: client }));
  const [clientScope, teamScope] = await inOrganisation(
    first,
    async (ctx) =>
      [
        await authorise.client(ctx, actor, client.id),
        await authorise.clientAsPractitioner(ctx, actor, client.id),
      ] as const,
  );
  return {
    clock,
    first,
    second,
    client,
    practitioner: authorise.practitioner(actor),
    clientScope,
    teamScope,
  };
}

type Member = Awaited<ReturnType<typeof member>>;

/**
 * Each function of the service, called with a copy of the scope it takes and with a scope of
 * another class, and the plain error it is refused with.
 */
const calls: readonly (readonly [
  string,
  (m: Member) => readonly unknown[],
  (ctx: OrganisationContext, scope: unknown, m: Member) => Promise<unknown>,
  string,
])[] = [
  [
    'create',
    (m) => [{ ...m.practitioner }, m.clientScope],
    (ctx, scope, m) =>
      create(
        ctx,
        scope as PractitionerScope,
        { name: 'Robin Nieuw', email: 'robin@example.test', language: 'nl' },
        m.clock,
      ),
    'Not the scope this invitation is made under.',
  ],
  [
    'summary',
    (m) => [{ ...m.clientScope }, m.teamScope],
    (ctx, scope) => summary(ctx, scope as ClientScope),
    'Not a client scope.',
  ],
  [
    'resendInvitation',
    (m) => [{ ...m.teamScope }, m.clientScope],
    (ctx, scope, m) => resendInvitation(ctx, scope as ClientTeamScope, {}, m.clock),
    'Not a client team scope.',
  ],
  [
    'activePractitioners',
    (m) => [{ ...m.practitioner }, m.teamScope],
    (ctx, scope) => activePractitioners(ctx, scope as PractitionerScope),
    'Not a practitioner scope.',
  ],
];

describe('the clients service, on the scope it is handed', () => {
  it.each(calls)(
    '%s refuses a copy of its scope and a scope of another class before any statement, changing nothing',
    async (_name, wrongScopes, call, message) => {
      const m = await member();
      const before = {
        accounts: await ownerRows('accounts', m.first),
        invitations: await ownerRows('invitations', m.first),
        team_memberships: await ownerRows('team_memberships', m.first),
      };

      for (const scope of wrongScopes(m)) {
        const refused = await refusedInAFailedTransaction(m.first, (ctx) => call(ctx, scope, m));
        expect(refused).toEqual(new Error(message));
      }
      expect({
        accounts: await ownerRows('accounts', m.first),
        invitations: await ownerRows('invitations', m.first),
        team_memberships: await ownerRows('team_memberships', m.first),
      }).toEqual(before);
    },
  );

  it("list refuses a client's actor as authorise.practitioner refuses it, and a copy of an actor as no Actor, before any statement", async () => {
    const m = await member();
    const clientActor = actorOf(await signInAs(m.first, 'client', { clock: m.clock }));
    const practitionerActor = actorOf(
      await signInAs(m.first, 'practitioner', { clock: m.clock, memberOf: m.client }),
    );
    const refusedByAuthorise = (() => {
      try {
        authorise.practitioner(clientActor);
      } catch (error) {
        return error;
      }
      return undefined;
    })();

    const refused = [
      await refusedInAFailedTransaction(m.first, (ctx) => list(ctx, clientActor, m.clock)),
      await refusedInAFailedTransaction(m.first, (ctx) =>
        list(ctx, { ...practitionerActor } as Actor, m.clock),
      ),
    ];

    expect(refusedByAuthorise).toBeInstanceOf(NotAllowedError);
    expect(refused[0]).toBeInstanceOf(NotAllowedError);
    expect(refused).toEqual([refusedByAuthorise, new Error('Not an Actor.')]);
  });

  it("create is refused by the database, storing no account, link or membership in either organisation, for a scope of the second organisation's practitioner in the first's transaction", async () => {
    const m = await member();
    const elsewhere = authorise.practitioner(
      actorOf(await signInAs(m.second, 'practitioner', { clock: m.clock })),
    );
    const stored = async () => ({
      first: {
        accounts: await ownerRows('accounts', m.first),
        invitations: await ownerRows('invitations', m.first),
        team_memberships: await ownerRows('team_memberships', m.first),
      },
      second: {
        accounts: await ownerRows('accounts', m.second),
        invitations: await ownerRows('invitations', m.second),
        team_memberships: await ownerRows('team_memberships', m.second),
      },
    });
    const before = await stored();

    const refused = await refusal(
      inOrganisation(m.first, (ctx) =>
        create(
          ctx,
          elsewhere,
          { name: 'Robin Nieuw', email: 'robin@example.test', language: 'nl' },
          m.clock,
        ),
      ),
    );

    expect(refused.code).toBe('42501');
    expect(await stored()).toEqual(before);
  });
});
