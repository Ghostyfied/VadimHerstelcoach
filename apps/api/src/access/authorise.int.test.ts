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
import { actorOf, type SignedInPerson, signInAs } from '../../test-support/sign-in.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { NotAllowedError, NotFoundError } from '../errors.ts';
import type { Actor } from './actor.ts';
import {
  authorise,
  ClientScope,
  ClientTeamScope,
  checkTeamTarget,
  isClientScope,
  isClientTeamScope,
  isOwnerChangeScope,
  isPractitionerScope,
} from './authorise.ts';

const now = new Date('2026-12-13T09:00:00.000Z');
const clock = testClock(now);
// After the fixed start of the factory's memberships.
const endedAt = new Date('2026-06-01T09:00:00.000Z');

type Scene = {
  readonly first: Organisation;
  readonly second: Organisation;
  /** A client of the first organisation, signed in. */
  readonly client: Account;
  readonly self: Actor;
};

/** Whom a case asks about, and who asks, in the context of the asker's own organisation. */
type Asking = {
  readonly actor: Actor;
  readonly organisation: Organisation;
  readonly clientId: string;
};

async function scene(): Promise<Scene> {
  const [first, second] = await twoOrganisations();
  const signedIn = await signInAs(first, 'client', { clock });
  return { first, second, client: signedIn.account, self: actorOf(signedIn) };
}

/** A signed-in person of `organisation`; an owner's last code was accepted at `now`. */
async function personOf(
  organisation: Organisation,
  person: SignedInPerson,
  options: { memberOf?: Account; account?: { state: Account['state'] } } = {},
): Promise<Actor> {
  const secondStepAt = person === 'owner' ? now : null;
  return actorOf(await signInAs(organisation, person, { clock, secondStepAt, ...options }));
}

type CallerCase = {
  readonly who: string;
  readonly asking: (scene: Scene) => Promise<Asking>;
  readonly client: 'self' | 'team' | 'not_found';
  readonly clientAsPractitioner: 'scope' | 'not_allowed' | 'not_found';
  readonly practitioner: 'scope' | 'not_allowed';
  readonly ownerChange: 'scope' | 'not_allowed';
};

const ofTheClient = (scene: Scene, actor: Actor): Asking => ({
  actor,
  organisation: scene.first,
  clientId: scene.client.id,
});

const callers: readonly CallerCase[] = [
  {
    who: 'the client themself',
    asking: async (s) => ofTheClient(s, s.self),
    client: 'self',
    clientAsPractitioner: 'not_allowed',
    practitioner: 'not_allowed',
    ownerChange: 'not_allowed',
  },
  {
    who: 'an active member',
    asking: async (s) =>
      ofTheClient(s, await personOf(s.first, 'practitioner', { memberOf: s.client })),
    client: 'team',
    clientAsPractitioner: 'scope',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'a practitioner whose membership has ended',
    asking: async (s) => {
      const actor = await personOf(s.first, 'practitioner');
      await makeMembership(s.client, actor.account, { endedAt });
      return ofTheClient(s, actor);
    },
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'a practitioner never on the team',
    asking: async (s) => ofTheClient(s, await personOf(s.first, 'practitioner')),
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'an active member of another client of the organisation',
    asking: async (s) => {
      const otherClient = await makeAccount(s.first, { role: 'client' });
      return ofTheClient(s, await personOf(s.first, 'practitioner', { memberOf: otherClient }));
    },
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'an active member, about a client whose own account is deactivated',
    asking: async (s) => {
      const deactivated = await makeAccount(s.first, { role: 'client', state: 'deactivated' });
      const actor = await personOf(s.first, 'practitioner', { memberOf: deactivated });
      return { actor, organisation: s.first, clientId: deactivated.id };
    },
    client: 'team',
    clientAsPractitioner: 'scope',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'a member whose account is deactivated',
    asking: async (s) =>
      ofTheClient(
        s,
        await personOf(s.first, 'practitioner', {
          memberOf: s.client,
          account: { state: 'deactivated' },
        }),
      ),
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'the owner, not on the team',
    asking: async (s) => ofTheClient(s, await personOf(s.first, 'owner')),
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'scope',
  },
  {
    who: 'the owner, on the team',
    asking: async (s) => ofTheClient(s, await personOf(s.first, 'owner', { memberOf: s.client })),
    client: 'team',
    clientAsPractitioner: 'scope',
    practitioner: 'scope',
    ownerChange: 'scope',
  },
  {
    who: 'another client of the organisation',
    asking: async (s) => ofTheClient(s, await personOf(s.first, 'client')),
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'not_allowed',
    ownerChange: 'not_allowed',
  },
  {
    who: 'an active member, about a client of another organisation who has a team there',
    asking: async (s) => {
      const actor = await personOf(s.first, 'practitioner', { memberOf: s.client });
      const otherClient = await makeAccount(s.second, { role: 'client' });
      await makeMembership(otherClient, await makeAccount(s.second, { role: 'practitioner' }));
      return { actor, organisation: s.first, clientId: otherClient.id };
    },
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'a practitioner of another organisation, on the team of a client there',
    asking: async (s) => {
      const otherClient = await makeAccount(s.second, { role: 'client' });
      const actor = await personOf(s.second, 'practitioner', { memberOf: otherClient });
      return { actor, organisation: s.second, clientId: s.client.id };
    },
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'not_allowed',
  },
  {
    who: 'the owner of another organisation',
    asking: async (s) => {
      const actor = await personOf(s.second, 'owner');
      return { actor, organisation: s.second, clientId: s.client.id };
    },
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'scope',
    ownerChange: 'scope',
  },
  {
    who: 'a client of another organisation',
    asking: async (s) => {
      const actor = await personOf(s.second, 'client');
      return { actor, organisation: s.second, clientId: s.client.id };
    },
    client: 'not_found',
    clientAsPractitioner: 'not_found',
    practitioner: 'not_allowed',
    ownerChange: 'not_allowed',
  },
];

describe.each(callers)('the access check, asked by $who', (caller) => {
  it(`authorise.client answers ${caller.client}`, async () => {
    const { actor, organisation, clientId } = await caller.asking(await scene());

    const answer = inOrganisation(organisation, (ctx) => authorise.client(ctx, actor, clientId));

    if (caller.client === 'not_found') {
      await expect(answer).rejects.toThrow(NotFoundError);
    } else {
      const scope = await answer;
      expect(isClientScope(scope)).toBe(true);
      expect({ ...scope }).toEqual({ clientId, viewer: caller.client });
    }
  });

  it(`authorise.clientAsPractitioner answers ${caller.clientAsPractitioner}`, async () => {
    const { actor, organisation, clientId } = await caller.asking(await scene());

    const answer = inOrganisation(organisation, (ctx) =>
      authorise.clientAsPractitioner(ctx, actor, clientId),
    );

    if (caller.clientAsPractitioner === 'scope') {
      const scope = await answer;
      expect(isClientTeamScope(scope)).toBe(true);
      expect({ ...scope }).toEqual({ clientId, practitionerId: actor.account.id });
    } else {
      await expect(answer).rejects.toThrow(
        caller.clientAsPractitioner === 'not_found' ? NotFoundError : NotAllowedError,
      );
    }
  });

  it(`authorise.practitioner answers ${caller.practitioner}`, async () => {
    const { actor, organisation } = await caller.asking(await scene());

    if (caller.practitioner === 'scope') {
      const scope = authorise.practitioner(actor);
      expect(isPractitionerScope(scope)).toBe(true);
      expect(scope.practitionerId).toBe(actor.account.id);
      expect(organisationIdOf(scope.organisation)).toBe(organisation.id);
    } else {
      expect(() => authorise.practitioner(actor)).toThrow(NotAllowedError);
    }
  });

  it(`authorise.ownerChange answers ${caller.ownerChange}`, async () => {
    const { actor, organisation } = await caller.asking(await scene());

    if (caller.ownerChange === 'scope') {
      const scope = authorise.ownerChange(actor, clock);
      expect(isOwnerChangeScope(scope)).toBe(true);
      expect(scope.account).toEqual({ id: actor.account.id });
      expect(organisationIdOf(scope.organisation)).toBe(organisation.id);
    } else {
      expect(() => authorise.ownerChange(actor, clock)).toThrow(NotAllowedError);
    }
  });
});

describe('the access check, given a client id that is not a canonical lower-case UUID', () => {
  const texts: readonly (readonly [string, (client: Account) => string])[] = [
    ['abc', () => 'abc'],
    ['an empty text', () => ''],
    ["the client's id in upper case", (client) => client.id.toUpperCase()],
    ["the client's id in braces", (client) => `{${client.id}}`],
  ];
  const askers: readonly (readonly [string, (s: Scene) => Promise<Actor>])[] = [
    ['the client themself', async (s) => s.self],
    ['an active member', (s) => personOf(s.first, 'practitioner', { memberOf: s.client })],
    ['the owner, on the team', (s) => personOf(s.first, 'owner', { memberOf: s.client })],
  ];
  const checks = [
    ['authorise.client', authorise.client],
    ['authorise.clientAsPractitioner', authorise.clientAsPractitioner],
  ] as const;

  describe.each(checks)('%s', (_name, check) => {
    describe.each(askers)('asked by %s', (_who, asker) => {
      it.each(texts)(
        'answers %s with not_found, and sends the database no statement about it',
        async (_text, textOf) => {
          const s = await scene();
          const actor = await asker(s);

          const answer = await inOrganisation(s.first, async (ctx) => {
            const refused = await check(ctx, actor, textOf(s.client)).then(
              () => undefined,
              (error: unknown) => error,
            );
            // A statement the database had refused would have ended the transaction.
            await ctx.tx.execute(sql`select 1`);
            return refused;
          });

          expect(answer).toBeInstanceOf(NotFoundError);
        },
      );
    });
  });
});

describe('ClientScope and ClientTeamScope', () => {
  it('are told from a copy and from an object with their fields', async () => {
    const s = await scene();
    const member = await personOf(s.first, 'practitioner', { memberOf: s.client });

    const [clientScope, teamScope] = await inOrganisation(s.first, async (ctx) => [
      await authorise.client(ctx, member, s.client.id),
      await authorise.clientAsPractitioner(ctx, member, s.client.id),
    ]);

    expect(isClientScope(clientScope)).toBe(true);
    expect(isClientScope({ ...clientScope })).toBe(false);
    expect(isClientScope({ clientId: s.client.id, viewer: 'team' })).toBe(false);
    expect(isClientScope(Object.create(ClientScope.prototype))).toBe(false);
    expect(isClientScope(teamScope)).toBe(false);
    expect(isClientTeamScope(teamScope)).toBe(true);
    expect(isClientTeamScope({ ...teamScope })).toBe(false);
    expect(isClientTeamScope({ clientId: s.client.id, practitionerId: member.account.id })).toBe(
      false,
    );
    expect(isClientTeamScope(Object.create(ClientTeamScope.prototype))).toBe(false);
    expect(isClientTeamScope(clientScope)).toBe(false);
    expect(Object.isFrozen(clientScope)).toBe(true);
    expect(Object.isFrozen(teamScope)).toBe(true);
  });

  it.each(['client', 'clientAsPractitioner'] as const)(
    'authorise.%s refuses an actor that is a copy, and gives no scope',
    async (name) => {
      const s = await scene();
      const member = await personOf(s.first, 'practitioner', { memberOf: s.client });

      const answer = inOrganisation<unknown>(s.first, (ctx) =>
        authorise[name](ctx, { ...member } as Actor, s.client.id),
      );

      await expect(answer).rejects.toThrow('Not an Actor.');
    },
  );
});

describe('checkTeamTarget', () => {
  it("says which kind of team target it was handed: a ClientScope, a ClientTeamScope or the owner's team target", async () => {
    const s = await scene();
    const member = await personOf(s.first, 'practitioner', { memberOf: s.client });
    const owner = await personOf(s.first, 'owner');
    const [clientScope, teamScope] = await inOrganisation(s.first, async (ctx) => [
      await authorise.client(ctx, member, s.client.id),
      await authorise.clientAsPractitioner(ctx, member, s.client.id),
    ]);
    const ownerTarget = { owner: authorise.ownerChange(owner, clock), clientId: s.client.id };

    const checked = [clientScope, teamScope, ownerTarget].map(checkTeamTarget);

    expect(checked.map(({ kind }) => kind)).toEqual(['client', 'client-team', 'owner']);
    expect(checked.map(({ target }) => target)).toEqual([clientScope, teamScope, ownerTarget]);
    expect(checked[0]?.target).toBe(clientScope);
    expect(checked[1]?.target).toBe(teamScope);
  });

  it("gives back the owner's team target as a frozen copy read once: an object that answers differently when read again is not asked twice", async () => {
    const s = await scene();
    const owner = await personOf(s.first, 'owner');
    const change = authorise.ownerChange(owner, clock);
    const answers = [s.client.id, 'another-id', 'a-third'];
    const shifting = {
      owner: change,
      get clientId(): string {
        return answers.shift() ?? 'nothing';
      },
    };

    const { kind, target } = checkTeamTarget(shifting);

    expect(kind).toBe('owner');
    // Compared by identity alone: a deep comparison would read the object again.
    expect(Object.is(target, shifting)).toBe(false);
    expect({ ...target }).toEqual({ owner: change, clientId: s.client.id });
    expect((target as { owner: unknown }).owner).toBe(change);
    expect(Object.isFrozen(target)).toBe(true);
    expect(answers).toEqual(['another-id', 'a-third']);
  });

  it("refuses with a plain error a copy of either client scope, an owner's target whose scope is for reading or a copy or whose client id is no text, and what is no object", async () => {
    const s = await scene();
    const member = await personOf(s.first, 'practitioner', { memberOf: s.client });
    const owner = await personOf(s.first, 'owner');
    const [clientScope, teamScope] = await inOrganisation(s.first, async (ctx) => [
      await authorise.client(ctx, member, s.client.id),
      await authorise.clientAsPractitioner(ctx, member, s.client.id),
    ]);
    const clientId = s.client.id;
    const change = authorise.ownerChange(owner, clock);
    const values: unknown[] = [
      { ...clientScope },
      { ...teamScope },
      Object.create(ClientTeamScope.prototype),
      { owner: authorise.owner(owner), clientId },
      { owner: { ...change }, clientId },
      { owner: change },
      { owner: change, clientId: [clientId] },
      { clientId },
      change,
      authorise.practitioner(member),
      clientId,
      null,
      undefined,
    ];

    const refusals = values.map((value) => {
      try {
        return checkTeamTarget(value).kind;
      } catch (error) {
        return (error as Error).message;
      }
    });

    expect(refusals).toEqual(Array(values.length).fill('Not a scope of a team.'));
  });
});
