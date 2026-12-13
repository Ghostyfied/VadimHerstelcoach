import { describe, expect, it } from 'vitest';
import { mintOrganisationRef } from '../db/organisation-ref.ts';
import { Actor, type ActorFields, isActor, makeActor } from './actor.ts';

const fields: ActorFields = {
  organisation: mintOrganisationRef('3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b'),
  account: {
    id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    role: 'practitioner',
    isOwner: true,
    name: 'Sam Proef',
    language: 'nl',
  },
  session: {
    id: '0b6f4e2a-5c1d-4f3e-9a8b-7c6d5e4f3a2b',
    secondStepAt: new Date('2026-12-11T09:00:00.000Z'),
  },
};

describe('makeActor', () => {
  it('makes an Actor that carries the fields it was given, and nothing else', () => {
    const actor = makeActor(fields);

    expect(actor).toBeInstanceOf(Actor);
    expect(isActor(actor)).toBe(true);
    expect(actor.organisation).toBe(fields.organisation);
    expect({ ...actor }).toEqual(fields);
  });

  it('keeps its own copy of the parts, which cannot be changed afterwards', () => {
    const account = { ...fields.account };
    const actor = makeActor({ ...fields, account });

    account.id = 'changed by the caller';

    expect(actor.account.id).toBe(fields.account.id);
    expect(Object.isFrozen(actor)).toBe(true);
    expect(Object.isFrozen(actor.account)).toBe(true);
    expect(Object.isFrozen(actor.session)).toBe(true);
    expect(() => {
      (actor.account as { id: string }).id = 'changed';
    }).toThrow(TypeError);
  });
});

describe('Actor', () => {
  it.each([
    ['the class', () => Actor],
    ['the constructor of an actor already made', () => makeActor(fields).constructor],
  ])('cannot be made by constructing %s, with or without fields', (_kind, classOf) => {
    expect(() => Reflect.construct(classOf(), [fields])).toThrow('Only makeActor makes an actor.');
    expect(() => Reflect.construct(classOf(), [Symbol('makeActor'), fields])).toThrow(
      'Only makeActor makes an actor.',
    );
    expect(() => Reflect.construct(classOf(), [])).toThrow('Only makeActor makes an actor.');
  });

  it('cannot be made by a subclass', () => {
    const Base = Actor as unknown as new (...args: unknown[]) => object;
    class Pretender extends Base {
      constructor() {
        super(Symbol('makeActor'), fields);
      }
    }

    expect(() => new Pretender()).toThrow('Only makeActor makes an actor.');
  });
});

describe('isActor', () => {
  const actor = makeActor(fields);

  it.each([
    ['a plain object with the same fields, cast to the type', fields as unknown as Actor],
    ['a copy of a real actor', { ...actor }],
    ['a structured clone of a real actor', structuredClone({ ...actor, organisation: null })],
    ['an object made from the class prototype', Object.create(Actor.prototype)],
    [
      'an object made from a real actor as its prototype',
      Object.create(actor, { account: { value: { ...fields.account, isOwner: true } } }),
    ],
    ['nothing', undefined],
    ['null', null],
    ['a string', 'actor'],
  ])('refuses %s', (_kind, value) => {
    expect(isActor(value)).toBe(false);
  });
});
