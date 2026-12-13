import { describe, expect, it } from 'vitest';
import { mintOrganisationRef, organisationIdOf } from '../db/organisation-ref.ts';
import { NotAllowedError } from '../errors.ts';
import { type Actor, type ActorFields, makeActor } from './actor.ts';
import { authorise, isOwnerScope, OwnerScope } from './authorise.ts';

const organisationId = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

function fieldsOf(account: Partial<ActorFields['account']>): ActorFields {
  return {
    organisation: mintOrganisationRef(organisationId),
    account: {
      id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      role: 'practitioner',
      isOwner: false,
      name: 'Sam Proef',
      language: 'en',
      ...account,
    },
    session: { id: '0b6f4e2a-5c1d-4f3e-9a8b-7c6d5e4f3a2b', secondStepAt: null },
  };
}

describe('authorise.owner', () => {
  it("gives the owner an OwnerScope holding the owner's account and organisation", () => {
    const owner = makeActor(fieldsOf({ isOwner: true }));

    const scope = authorise.owner(owner);

    expect(scope).toBeInstanceOf(OwnerScope);
    expect(scope.account).toEqual({ id: owner.account.id });
    expect(organisationIdOf(scope.organisation)).toBe(organisationId);
  });

  it.each([
    ['a practitioner without the owner mark', { role: 'practitioner', isOwner: false }],
    ['a client', { role: 'client', isOwner: false }],
  ] as const)('answers %s with not_allowed', (_who, account) => {
    const actor = makeActor(fieldsOf(account));

    expect(() => authorise.owner(actor)).toThrow(NotAllowedError);
  });

  it.each([
    ["an owner's fields cast to an Actor", fieldsOf({ isOwner: true }) as unknown as Actor],
    ['a copy of a real owner actor', { ...makeActor(fieldsOf({ isOwner: true })) } as Actor],
  ])('refuses %s, and gives no scope', (_what, value) => {
    expect(() => authorise.owner(value)).toThrow('Not an Actor.');
  });
});

describe('OwnerScope', () => {
  it('cannot be made by constructing the class', () => {
    const owner = makeActor(fieldsOf({ isOwner: true }));

    expect(() => Reflect.construct(OwnerScope, [owner])).toThrow(
      'Only authorise makes an owner scope.',
    );
    expect(() => Reflect.construct(OwnerScope, [Symbol('owner'), owner])).toThrow(
      'Only authorise makes an owner scope.',
    );
  });

  it('is told from a copy and from an object with its fields: only the one authorise gave passes isOwnerScope', () => {
    const scope = authorise.owner(makeActor(fieldsOf({ isOwner: true })));
    const { organisation, account } = scope;

    expect(isOwnerScope(scope)).toBe(true);
    expect(isOwnerScope({ ...scope })).toBe(false);
    expect(isOwnerScope({ organisation, account })).toBe(false);
    expect(isOwnerScope(Object.create(OwnerScope.prototype))).toBe(false);
    expect(isOwnerScope(null)).toBe(false);
  });

  it('is a type no written-out object has: the compiler refuses one with the same fields', () => {
    const { organisation, account } = authorise.owner(makeActor(fieldsOf({ isOwner: true })));

    // @ts-expect-error -- an object with an owner scope's fields is not an OwnerScope
    const written: OwnerScope = { organisation, account };

    expect(isOwnerScope(written)).toBe(false);
  });
});
