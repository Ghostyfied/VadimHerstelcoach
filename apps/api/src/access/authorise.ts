import type { OrganisationRef } from '../db/organisation-ref.ts';
import { NotAllowedError } from '../errors.ts';
import { type Actor, isActor } from './actor.ts';

// Known to this file only, so nothing else can pass the constructor's check.
const scopeKey = Symbol('authorise');

// The class has no public way in; these two reach its private parts for the functions below.
let makeOwnerScope: (actor: Actor) => OwnerScope;
let hasOwnerMark: (value: unknown) => boolean;

/**
 * The owner's account and organisation, given only by `authorise.owner`. The private field makes
 * the type the class's own — an object written out with the same fields is not one, for the
 * compiler or for `isOwnerScope` — and the constructor refuses every other caller at run time.
 */
export class OwnerScope {
  readonly #mark = true;
  readonly organisation: OrganisationRef;
  readonly account: { readonly id: string };

  private constructor(key: symbol, actor: Actor) {
    if (key !== scopeKey) {
      throw new Error('Only authorise makes an owner scope.');
    }
    this.organisation = actor.organisation;
    this.account = Object.freeze({ id: actor.account.id });
    Object.freeze(this);
  }

  static {
    makeOwnerScope = (actor) => new OwnerScope(scopeKey, actor);
    hasOwnerMark = (value) => typeof value === 'object' && value !== null && #mark in value;
  }
}

/** Whether `value` is an `OwnerScope` that `authorise.owner` gave; false for a copy or a cast. */
export function isOwnerScope(value: unknown): value is OwnerScope {
  return hasOwnerMark(value);
}

/** Refuses anything that is not a real `Actor`, one cast or copied: a fault of the calling code. */
function trusted(actor: Actor): Actor {
  if (!isActor(actor)) {
    throw new Error('Not an Actor.');
  }
  return actor;
}

/** The one place access is decided: each function returns a scope or throws. */
export const authorise = {
  /** The owner's scope, for reading; any other signed-in person is not allowed. */
  owner(actor: Actor): OwnerScope {
    if (!trusted(actor).account.isOwner) {
      throw new NotAllowedError('Only the owner may do this.');
    }
    return makeOwnerScope(actor);
  },
};
