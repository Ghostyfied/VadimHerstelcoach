import type { OrganisationRef } from '../db/organisation-ref.ts';
import { NotAllowedError } from '../errors.ts';
import { type Actor, isActor } from './actor.ts';

// Known to this file only, so nothing else can pass the constructor's check.
const scopeKey = Symbol('authorise');

let makeOwnerScope: (actor: Actor) => OwnerScope;

/** The owner's account and organisation, given only by `authorise.owner`. */
export class OwnerScope {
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
  }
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
