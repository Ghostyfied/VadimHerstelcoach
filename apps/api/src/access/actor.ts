import type { SessionLookup } from '../db/identity.ts';
import type { OrganisationRef } from '../db/organisation-ref.ts';

type LookedUp = SessionLookup['account'];

/** What an `Actor` carries: the signed-in account, its organisation, and the full session. */
export type ActorFields = {
  readonly organisation: OrganisationRef;
  readonly account: {
    readonly id: string;
    readonly role: LookedUp['role'];
    readonly isOwner: boolean;
    readonly name: string;
    readonly language: LookedUp['language'];
  };
  readonly session: {
    readonly id: string;
    /** When an authenticator code was last accepted on the session; null when never. */
    readonly secondStepAt: Date | null;
  };
};

// Known to this file only, so nothing else can pass the constructor's check.
const makeKey = Symbol('makeActor');

// The class has no public way in; these two reach its private parts for the functions below.
let make: (fields: ActorFields) => Actor;
let hasMark: (value: unknown) => boolean;

/**
 * The person a full session belongs to. The private field is what `isActor` checks, so no other
 * object, not even one made from this class's prototype, passes for one; the constructor refuses
 * every caller but `makeActor`, also at run time; and an actor cannot be changed once made.
 */
export class Actor {
  readonly #mark = true;
  readonly organisation: OrganisationRef;
  readonly account: ActorFields['account'];
  readonly session: ActorFields['session'];

  private constructor(key: symbol, fields: ActorFields) {
    if (key !== makeKey) {
      throw new Error('Only makeActor makes an actor.');
    }
    const { id, role, isOwner, name, language } = fields.account;
    this.organisation = fields.organisation;
    this.account = Object.freeze({ id, role, isOwner, name, language });
    this.session = Object.freeze({
      id: fields.session.id,
      secondStepAt: fields.session.secondStepAt,
    });
    Object.freeze(this);
  }

  static {
    make = (fields) => new Actor(makeKey, fields);
    hasMark = (value) => typeof value === 'object' && value !== null && #mark in value;
  }
}

/** The one way to make an `Actor`: session resolution calls it for a usable full session. */
export function makeActor(fields: ActorFields): Actor {
  return make(fields);
}

/** Whether `value` is an `Actor` that `makeActor` made; false for anything cast or copied. */
export function isActor(value: unknown): value is Actor {
  return hasMark(value);
}
