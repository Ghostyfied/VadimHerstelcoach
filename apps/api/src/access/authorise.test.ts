import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { mintOrganisationRef, organisationIdOf } from '../db/organisation-ref.ts';
import { NotAllowedError, SecondStepRequiredError } from '../errors.ts';
import { type Actor, type ActorFields, makeActor } from './actor.ts';
import {
  authorise,
  ClientScope,
  ClientSelfScope,
  ClientTeamScope,
  ExerciseChangeScope,
  isClientSelfScope,
  isExerciseChangeScope,
  isOwnerChangeScope,
  isOwnerScope,
  isPractitionerScope,
  OwnerChangeScope,
  OwnerScope,
  PractitionerScope,
} from './authorise.ts';

const organisationId = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

function fieldsOf(
  account: Partial<ActorFields['account']>,
  secondStepAt: Date | null = null,
): ActorFields {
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
    session: { id: '0b6f4e2a-5c1d-4f3e-9a8b-7c6d5e4f3a2b', secondStepAt },
  };
}

const codeAcceptedAt = new Date('2026-12-13T09:00:00.000Z');
const freshOwner = () => makeActor(fieldsOf({ isOwner: true }, codeAcceptedAt));
const testClockAt = (time: string) => testClock(new Date(time));
const inTime = testClockAt('2026-12-13T09:15:00.000Z');

const forgeries = (fields: ActorFields): [string, Actor][] => [
  ['fields cast to an Actor', fields as unknown as Actor],
  ['a copy of a real actor', { ...makeActor(fields) } as Actor],
];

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

describe('authorise.ownerChange', () => {
  it("gives the owner whose code is fresh an OwnerChangeScope holding the owner's account and organisation", () => {
    const owner = freshOwner();

    const scope = authorise.ownerChange(owner, inTime);

    expect(scope).toBeInstanceOf(OwnerChangeScope);
    expect(scope.account).toEqual({ id: owner.account.id });
    expect(organisationIdOf(scope.organisation)).toBe(organisationId);
  });

  it.each([
    ['one millisecond past 15 minutes after their last code', codeAcceptedAt, '09:15:00.001'],
    ['who has never entered a code on the session', null, '09:00:00.000'],
    ['whose last code is one millisecond later than now', codeAcceptedAt, '08:59:59.999'],
  ])('answers the owner %s with second_step_required', (_when, secondStepAt, time) => {
    const owner = makeActor(fieldsOf({ isOwner: true }, secondStepAt));

    expect(() => authorise.ownerChange(owner, testClockAt(`2026-12-13T${time}Z`))).toThrow(
      SecondStepRequiredError,
    );
  });

  it.each([
    ['a practitioner without the owner mark', { role: 'practitioner', isOwner: false }],
    ['a client', { role: 'client', isOwner: false }],
  ] as const)('answers %s with not_allowed, even with a fresh code', (_who, account) => {
    const actor = makeActor(fieldsOf(account, codeAcceptedAt));

    expect(() => authorise.ownerChange(actor, inTime)).toThrow(NotAllowedError);
  });

  it.each(forgeries(fieldsOf({ isOwner: true }, codeAcceptedAt)))(
    "refuses an owner's %s, and gives no scope",
    (_what, value) => {
      expect(() => authorise.ownerChange(value, inTime)).toThrow('Not an Actor.');
    },
  );
});

describe('authorise.practitioner', () => {
  it.each([
    ['a practitioner', { role: 'practitioner', isOwner: false }],
    ['the owner', { role: 'practitioner', isOwner: true }],
  ] as const)(
    'gives %s a PractitionerScope holding their account and organisation',
    (_who, account) => {
      const actor = makeActor(fieldsOf(account));

      const scope = authorise.practitioner(actor);

      expect(scope).toBeInstanceOf(PractitionerScope);
      expect(scope.practitionerId).toBe(actor.account.id);
      expect(organisationIdOf(scope.organisation)).toBe(organisationId);
    },
  );

  it('answers a client with not_allowed', () => {
    expect(() => authorise.practitioner(makeActor(fieldsOf({ role: 'client' })))).toThrow(
      NotAllowedError,
    );
  });

  it.each(forgeries(fieldsOf({})))("refuses a practitioner's %s", (_what, value) => {
    expect(() => authorise.practitioner(value)).toThrow('Not an Actor.');
  });
});

describe('authorise.clientSelf', () => {
  it('gives a client a ClientSelfScope holding their organisation and their own account as the client, at once and with no context to query', () => {
    const client = makeActor(fieldsOf({ role: 'client' }));

    const scope = authorise.clientSelf(client);

    expect(scope).toBeInstanceOf(ClientSelfScope);
    expect(scope.clientId).toBe(client.account.id);
    expect(organisationIdOf(scope.organisation)).toBe(organisationId);
    expect(Object.keys(scope).sort()).toEqual(['clientId', 'organisation']);
  });

  it.each([
    ['a practitioner', { role: 'practitioner', isOwner: false }],
    ['the owner', { role: 'practitioner', isOwner: true }],
  ] as const)('answers %s with not_allowed', (_who, account) => {
    const actor = makeActor(fieldsOf(account));

    expect(() => authorise.clientSelf(actor)).toThrow(NotAllowedError);
    expect(() => authorise.clientSelf(actor)).toThrow('Only the client may do this.');
  });

  it.each(forgeries(fieldsOf({ role: 'client' })))(
    "refuses a client's %s, and gives no scope",
    (_what, value) => {
      expect(() => authorise.clientSelf(value)).toThrow('Not an Actor.');
    },
  );
});

describe('authorise.exerciseChange', () => {
  const creatorId = '5d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a';
  const exercise = { id: 'c4a7e2d1-8b3f-4e5a-9c6d-2f1e0b9a8c7d', createdBy: creatorId };

  it('gives the creator an ExerciseChangeScope for the exercise, not as the owner', () => {
    const creator = makeActor(fieldsOf({ id: creatorId }));

    const scope = authorise.exerciseChange(creator, exercise);

    expect(scope).toBeInstanceOf(ExerciseChangeScope);
    expect({ ...scope }).toEqual({
      exerciseId: exercise.id,
      practitionerId: creatorId,
      asOwner: false,
    });
  });

  it('gives the owner on their own exercise the scope as its creator, not as the owner', () => {
    const owner = makeActor(fieldsOf({ id: creatorId, isOwner: true }));

    expect(authorise.exerciseChange(owner, exercise).asOwner).toBe(false);
  });

  it.each([
    ['whose last code is fresh', codeAcceptedAt],
    ['whose last code is a day old', new Date('2026-12-12T09:00:00.000Z')],
    ['who has never entered a code on the session', null],
  ])("gives the owner %s the scope on another's exercise, as the owner", (_when, secondStepAt) => {
    const owner = makeActor(fieldsOf({ isOwner: true }, secondStepAt));

    const scope = authorise.exerciseChange(owner, exercise);

    expect(scope).toBeInstanceOf(ExerciseChangeScope);
    expect({ ...scope }).toEqual({
      exerciseId: exercise.id,
      practitionerId: owner.account.id,
      asOwner: true,
    });
  });

  it('answers any other practitioner with not_allowed', () => {
    const colleague = makeActor(fieldsOf({}));

    expect(() => authorise.exerciseChange(colleague, exercise)).toThrow(NotAllowedError);
  });

  it('answers a client with not_allowed, even one whose id the exercise names as its creator', () => {
    const client = makeActor(fieldsOf({ id: creatorId, role: 'client' }));

    expect(() => authorise.exerciseChange(client, exercise)).toThrow(NotAllowedError);
  });

  it.each(forgeries(fieldsOf({ id: creatorId })))(
    "refuses the creator's %s, and gives no scope",
    (_what, value) => {
      expect(() => authorise.exerciseChange(value, exercise)).toThrow('Not an Actor.');
    },
  );

  it.each(forgeries(fieldsOf({ isOwner: true })))(
    "refuses an owner's %s, and gives no scope",
    (_what, value) => {
      expect(() => authorise.exerciseChange(value, exercise)).toThrow('Not an Actor.');
    },
  );
});

describe('the scope classes', () => {
  const owner = freshOwner();
  const ownExercise = { id: 'c4a7e2d1-8b3f-4e5a-9c6d-2f1e0b9a8c7d', createdBy: owner.account.id };

  it.each([
    ['ClientScope', ClientScope, 'a client scope'],
    ['ClientTeamScope', ClientTeamScope, 'a client team scope'],
    ['PractitionerScope', PractitionerScope, 'a practitioner scope'],
    ['OwnerScope', OwnerScope, 'an owner scope'],
    ['OwnerChangeScope', OwnerChangeScope, 'an owner change scope'],
    ['ExerciseChangeScope', ExerciseChangeScope, 'an exercise change scope'],
    ['ClientSelfScope', ClientSelfScope, 'a client self scope'],
  ] as const)('cannot make a %s by constructing the class', (_name, scopeClass, what) => {
    const refusal = `Only authorise makes ${what}.`;

    expect(() => Reflect.construct(scopeClass, [owner])).toThrow(refusal);
    expect(() => Reflect.construct(scopeClass, [Symbol('authorise'), owner])).toThrow(refusal);
  });

  it('tells an OwnerScope from a copy and from an object with its fields: only the one authorise gave passes isOwnerScope', () => {
    const scope = authorise.owner(owner);
    const { organisation, account } = scope;

    expect(isOwnerScope(scope)).toBe(true);
    expect(isOwnerScope({ ...scope })).toBe(false);
    expect(isOwnerScope({ organisation, account })).toBe(false);
    expect(isOwnerScope(Object.create(OwnerScope.prototype))).toBe(false);
    expect(isOwnerScope(null)).toBe(false);
  });

  it('tells an OwnerChangeScope from a copy, from an object with its fields and from an OwnerScope', () => {
    const scope = authorise.ownerChange(owner, inTime);
    const { organisation, account } = scope;

    expect(isOwnerChangeScope(scope)).toBe(true);
    expect(isOwnerChangeScope({ ...scope })).toBe(false);
    expect(isOwnerChangeScope({ organisation, account })).toBe(false);
    expect(isOwnerChangeScope(Object.create(OwnerChangeScope.prototype))).toBe(false);
    expect(isOwnerChangeScope(authorise.owner(owner))).toBe(false);
    expect(isOwnerScope(scope)).toBe(false);
  });

  it('tells a PractitionerScope from a copy and from an object with its fields', () => {
    const scope = authorise.practitioner(owner);
    const { organisation, practitionerId } = scope;

    expect(isPractitionerScope(scope)).toBe(true);
    expect(isPractitionerScope({ ...scope })).toBe(false);
    expect(isPractitionerScope({ organisation, practitionerId })).toBe(false);
    expect(isPractitionerScope(Object.create(PractitionerScope.prototype))).toBe(false);
    expect(isPractitionerScope(undefined)).toBe(false);
  });

  it('tells an ExerciseChangeScope from a copy, from an object with its fields and from the other scopes', () => {
    const scope = authorise.exerciseChange(owner, ownExercise);
    const { exerciseId, practitionerId, asOwner } = scope;

    expect(isExerciseChangeScope(scope)).toBe(true);
    expect(isExerciseChangeScope({ ...scope })).toBe(false);
    expect(isExerciseChangeScope({ exerciseId, practitionerId, asOwner })).toBe(false);
    expect(isExerciseChangeScope(Object.create(ExerciseChangeScope.prototype))).toBe(false);
    expect(isExerciseChangeScope(authorise.ownerChange(owner, inTime))).toBe(false);
    expect(isExerciseChangeScope(authorise.practitioner(owner))).toBe(false);
    expect(isOwnerChangeScope(scope)).toBe(false);
  });

  it('tells a ClientSelfScope from a copy, from an object with its fields and from the other scopes', () => {
    const client = makeActor(fieldsOf({ role: 'client' }));
    const scope = authorise.clientSelf(client);
    const { organisation, clientId } = scope;

    expect(isClientSelfScope(scope)).toBe(true);
    expect(isClientSelfScope({ ...scope })).toBe(false);
    expect(isClientSelfScope({ organisation, clientId })).toBe(false);
    expect(isClientSelfScope(Object.create(ClientSelfScope.prototype))).toBe(false);
    expect(isClientSelfScope(null)).toBe(false);
    expect(isClientSelfScope(authorise.practitioner(owner))).toBe(false);
    expect(isClientSelfScope(authorise.owner(owner))).toBe(false);
    expect(isPractitionerScope(scope)).toBe(false);
    expect(isOwnerScope(scope)).toBe(false);
  });

  it('cannot be changed once made', () => {
    const scope = authorise.ownerChange(owner, inTime);

    expect(Object.isFrozen(scope)).toBe(true);
    expect(Object.isFrozen(scope.account)).toBe(true);
    expect(Object.isFrozen(authorise.practitioner(owner))).toBe(true);
    expect(Object.isFrozen(authorise.exerciseChange(owner, ownExercise))).toBe(true);
    expect(Object.isFrozen(authorise.clientSelf(makeActor(fieldsOf({ role: 'client' }))))).toBe(
      true,
    );
  });

  it('is a type no written-out object has, and none of them stands for another', () => {
    const read = authorise.owner(owner);
    const change = authorise.ownerChange(owner, inTime);
    const { organisation, account } = change;

    // @ts-expect-error -- an object with an owner scope's fields is not an OwnerScope
    const written: OwnerScope = { organisation, account };
    // @ts-expect-error -- an object with an owner change scope's fields is not an OwnerChangeScope
    const writtenChange: OwnerChangeScope = { organisation, account };
    // @ts-expect-error -- a scope for reading is not a scope for changing
    const readForChange: OwnerChangeScope = read;
    // @ts-expect-error -- nor the other way round
    const changeForRead: OwnerScope = change;
    // @ts-expect-error -- an object with a practitioner scope's fields is not a PractitionerScope
    const practitioner: PractitionerScope = { organisation, practitionerId: account.id };
    // @ts-expect-error -- an object with a client scope's fields is not a ClientScope
    const client: ClientScope = { clientId: account.id, viewer: 'team' };
    // @ts-expect-error -- an object with a client team scope's fields is not a ClientTeamScope
    const team: ClientTeamScope = { clientId: account.id, practitionerId: account.id };
    // @ts-expect-error -- an object with an exercise change scope's fields is not an ExerciseChangeScope
    const exercise: ExerciseChangeScope = {
      exerciseId: account.id,
      practitionerId: account.id,
      asOwner: true,
    };
    // @ts-expect-error -- an object with a client self scope's fields is not a ClientSelfScope
    const self: ClientSelfScope = { organisation, clientId: account.id };

    expect(
      [written, writtenChange, practitioner, client, team, exercise, self].map(
        (value) =>
          isOwnerScope(value) ||
          isOwnerChangeScope(value) ||
          isPractitionerScope(value) ||
          isExerciseChangeScope(value) ||
          isClientSelfScope(value),
      ),
    ).toEqual([false, false, false, false, false, false, false]);
    expect([readForChange, changeForRead]).toEqual([read, change]);
  });
});
