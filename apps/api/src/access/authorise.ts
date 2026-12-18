import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import type { OrganisationRef } from '../db/organisation-ref.ts';
import { NotAllowedError, NotFoundError, SecondStepRequiredError } from '../errors.ts';
import { isAccountId, isFresh } from './access.rules.ts';
import { type Actor, isActor } from './actor.ts';
import { isActiveMember } from './membership.data.ts';

// Known to this file only, so nothing else can pass a scope constructor's check.
const scopeKey = Symbol('authorise');

// Each scope class below has no public way in, and the same three things: a private field that
// makes its type its own — an object written out with the same fields is not one, for the compiler
// or for its check — a constructor that refuses every caller but this file, also at run time, and
// a frozen instance. These reach their private parts for the functions further down.
let makeClientScope: (clientId: string, viewer: ClientScope['viewer']) => ClientScope;
let hasClientMark: (value: unknown) => boolean;
let makeClientTeamScope: (clientId: string, practitionerId: string) => ClientTeamScope;
let hasClientTeamMark: (value: unknown) => boolean;
let makePractitionerScope: (actor: Actor) => PractitionerScope;
let hasPractitionerMark: (value: unknown) => boolean;
let makeOwnerScope: (actor: Actor) => OwnerScope;
let hasOwnerMark: (value: unknown) => boolean;
let makeOwnerChangeScope: (actor: Actor) => OwnerChangeScope;
let hasOwnerChangeMark: (value: unknown) => boolean;
let makeExerciseChangeScope: (
  exerciseId: string,
  practitionerId: string,
  asOwner: boolean,
) => ExerciseChangeScope;
let hasExerciseChangeMark: (value: unknown) => boolean;
let makeClientSelfScope: (actor: Actor) => ClientSelfScope;
let hasClientSelfMark: (value: unknown) => boolean;

/**
 * One client whose data the actor may reach, given only by `authorise.client`: as a member of the
 * client's treatment team, or as the client themself.
 */
export class ClientScope {
  readonly #mark = true;
  readonly clientId: string;
  readonly viewer: 'team' | 'self';

  private constructor(key: symbol, clientId: string, viewer: 'team' | 'self') {
    if (key !== scopeKey) {
      throw new Error('Only authorise makes a client scope.');
    }
    this.clientId = clientId;
    this.viewer = viewer;
    Object.freeze(this);
  }

  static {
    makeClientScope = (clientId, viewer) => new ClientScope(scopeKey, clientId, viewer);
    hasClientMark = (value) => typeof value === 'object' && value !== null && #mark in value;
  }
}

/**
 * One client and the practitioner, an active member of the client's treatment team, who acts on
 * the client's record; given only by `authorise.clientAsPractitioner`.
 */
export class ClientTeamScope {
  readonly #mark = true;
  readonly clientId: string;
  readonly practitionerId: string;

  private constructor(key: symbol, clientId: string, practitionerId: string) {
    if (key !== scopeKey) {
      throw new Error('Only authorise makes a client team scope.');
    }
    this.clientId = clientId;
    this.practitionerId = practitionerId;
    Object.freeze(this);
  }

  static {
    makeClientTeamScope = (clientId, practitionerId) =>
      new ClientTeamScope(scopeKey, clientId, practitionerId);
    hasClientTeamMark = (value) => typeof value === 'object' && value !== null && #mark in value;
  }
}

/** A practitioner, the owner included, and their organisation; given only by `authorise.practitioner`. */
export class PractitionerScope {
  readonly #mark = true;
  readonly organisation: OrganisationRef;
  readonly practitionerId: string;

  private constructor(key: symbol, actor: Actor) {
    if (key !== scopeKey) {
      throw new Error('Only authorise makes a practitioner scope.');
    }
    this.organisation = actor.organisation;
    this.practitionerId = actor.account.id;
    Object.freeze(this);
  }

  static {
    makePractitionerScope = (actor) => new PractitionerScope(scopeKey, actor);
    hasPractitionerMark = (value) => typeof value === 'object' && value !== null && #mark in value;
  }
}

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

/**
 * The owner's account and organisation, for a change: given only by `authorise.ownerChange`, to an
 * owner whose last authenticator code is fresh. An `OwnerScope`, the scope for reading, is not one.
 */
export class OwnerChangeScope {
  readonly #mark = true;
  readonly organisation: OrganisationRef;
  readonly account: { readonly id: string };

  private constructor(key: symbol, actor: Actor) {
    if (key !== scopeKey) {
      throw new Error('Only authorise makes an owner change scope.');
    }
    this.organisation = actor.organisation;
    this.account = Object.freeze({ id: actor.account.id });
    Object.freeze(this);
  }

  static {
    makeOwnerChangeScope = (actor) => new OwnerChangeScope(scopeKey, actor);
    hasOwnerChangeMark = (value) => typeof value === 'object' && value !== null && #mark in value;
  }
}

/**
 * One exercise and the practitioner who changes it, given only by `authorise.exerciseChange`: its
 * creator, or the owner on another's exercise, `asOwner`.
 */
export class ExerciseChangeScope {
  readonly #mark = true;
  readonly exerciseId: string;
  readonly practitionerId: string;
  readonly asOwner: boolean;

  private constructor(key: symbol, exerciseId: string, practitionerId: string, asOwner: boolean) {
    if (key !== scopeKey) {
      throw new Error('Only authorise makes an exercise change scope.');
    }
    this.exerciseId = exerciseId;
    this.practitionerId = practitionerId;
    this.asOwner = asOwner;
    Object.freeze(this);
  }

  static {
    makeExerciseChangeScope = (exerciseId, practitionerId, asOwner) =>
      new ExerciseChangeScope(scopeKey, exerciseId, practitionerId, asOwner);
    hasExerciseChangeMark = (value) =>
      typeof value === 'object' && value !== null && #mark in value;
  }
}

/**
 * A client acting on their own record, and their organisation; given only by `authorise.clientSelf`.
 * No practitioner, the owner included, holds one.
 */
export class ClientSelfScope {
  readonly #mark = true;
  readonly organisation: OrganisationRef;
  readonly clientId: string;

  private constructor(key: symbol, actor: Actor) {
    if (key !== scopeKey) {
      throw new Error('Only authorise makes a client self scope.');
    }
    this.organisation = actor.organisation;
    this.clientId = actor.account.id;
    Object.freeze(this);
  }

  static {
    makeClientSelfScope = (actor) => new ClientSelfScope(scopeKey, actor);
    hasClientSelfMark = (value) => typeof value === 'object' && value !== null && #mark in value;
  }
}

/** Whether `value` is a `ClientScope` that `authorise.client` gave; false for a copy or a cast. */
export function isClientScope(value: unknown): value is ClientScope {
  return hasClientMark(value);
}

/** Whether `value` is a `ClientTeamScope` that `authorise` gave; false for a copy or a cast. */
export function isClientTeamScope(value: unknown): value is ClientTeamScope {
  return hasClientTeamMark(value);
}

/** Whether `value` is a `PractitionerScope` that `authorise` gave; false for a copy or a cast. */
export function isPractitionerScope(value: unknown): value is PractitionerScope {
  return hasPractitionerMark(value);
}

/** Whether `value` is an `OwnerScope` that `authorise.owner` gave; false for a copy or a cast. */
export function isOwnerScope(value: unknown): value is OwnerScope {
  return hasOwnerMark(value);
}

/** Whether `value` is an `OwnerChangeScope` that `authorise` gave; false for a copy or a cast. */
export function isOwnerChangeScope(value: unknown): value is OwnerChangeScope {
  return hasOwnerChangeMark(value);
}

/** Whether `value` is an `ExerciseChangeScope` that `authorise` gave; false for a copy or a cast. */
export function isExerciseChangeScope(value: unknown): value is ExerciseChangeScope {
  return hasExerciseChangeMark(value);
}

/** Whether `value` is a `ClientSelfScope` that `authorise.clientSelf` gave; false for a copy or a cast. */
export function isClientSelfScope(value: unknown): value is ClientSelfScope {
  return hasClientSelfMark(value);
}

/**
 * The owner's team change from the team overview: the client's id beside the owner's scope, the
 * one place a client's id travels next to a scope rather than in one.
 */
export type OwnerTeamTarget = {
  readonly owner: OwnerChangeScope;
  readonly clientId: string;
};

/**
 * A value that names one client's treatment team, with the kind it was found to be: a
 * `ClientScope`, which may read the team; a `ClientTeamScope`, whose practitioner acts on it; or
 * the owner's team target.
 */
export type CheckedTeamTarget =
  | { readonly kind: 'client'; readonly target: ClientScope }
  | { readonly kind: 'client-team'; readonly target: ClientTeamScope }
  | { readonly kind: 'owner'; readonly target: OwnerTeamTarget };

/**
 * Which kind of team target `value` is, for a data function about a client's team to check what
 * it was handed before anything else; anything else — a copy or a cast of one included, and an
 * owner's target whose scope is not a real `OwnerChangeScope` — is refused with a plain error.
 * An owner's target is a plain object, so its two members are read once and given back as a
 * frozen copy: the caller uses what was checked, whatever the object answers when read again.
 */
export function checkTeamTarget(value: unknown): CheckedTeamTarget {
  if (isClientScope(value)) {
    return { kind: 'client', target: value };
  }
  if (isClientTeamScope(value)) {
    return { kind: 'client-team', target: value };
  }
  if (typeof value === 'object' && value !== null && 'owner' in value && 'clientId' in value) {
    const { owner, clientId } = value;
    if (isOwnerChangeScope(owner) && typeof clientId === 'string') {
      return { kind: 'owner', target: Object.freeze({ owner, clientId }) };
    }
  }
  throw new Error('Not a scope of a team.');
}

/** Refuses anything that is not a real `Actor`, one cast or copied: a fault of the calling code. */
function trusted(actor: Actor): Actor {
  if (!isActor(actor)) {
    throw new Error('Not an Actor.');
  }
  return actor;
}

function requireOwner(actor: Actor): Actor {
  if (!trusted(actor).account.isOwner) {
    throw new NotAllowedError('Only the owner may do this.');
  }
  return actor;
}

/**
 * How the actor reaches the client `clientId`: as the client themself, or as an active member of
 * the client's treatment team. Anything else is not found — a text that is no id before any query,
 * and being the owner is not a way in.
 */
async function reachOf(
  ctx: OrganisationContext,
  actor: Actor,
  clientId: string,
): Promise<'self' | 'team'> {
  const { account } = trusted(actor);
  if (!isAccountId(clientId)) {
    throw new NotFoundError('No such client.');
  }
  if (account.role === 'client') {
    if (account.id !== clientId) {
      throw new NotFoundError('No such client.');
    }
    return 'self';
  }
  if (!(await isActiveMember(ctx, account.id, clientId))) {
    throw new NotFoundError('No such client.');
  }
  return 'team';
}

/** The one place access is decided: each function returns a scope or throws. */
export const authorise = {
  /** The client's data, for the client themself and for an active member of their team. */
  async client(ctx: OrganisationContext, actor: Actor, clientId: string): Promise<ClientScope> {
    return makeClientScope(clientId, await reachOf(ctx, actor, clientId));
  },

  /** The client's record, for an active member of their team; the client themself may not. */
  async clientAsPractitioner(
    ctx: OrganisationContext,
    actor: Actor,
    clientId: string,
  ): Promise<ClientTeamScope> {
    if ((await reachOf(ctx, actor, clientId)) === 'self') {
      throw new NotAllowedError('Only a practitioner may do this.');
    }
    return makeClientTeamScope(clientId, actor.account.id);
  },

  /** What a practitioner, the owner included, may do that is about no one client. */
  practitioner(actor: Actor): PractitionerScope {
    if (trusted(actor).account.role === 'client') {
      throw new NotAllowedError('Only a practitioner may do this.');
    }
    return makePractitionerScope(actor);
  },

  /** The client's own record, for the client themself; a practitioner, the owner included, may not. */
  clientSelf(actor: Actor): ClientSelfScope {
    if (trusted(actor).account.role !== 'client') {
      throw new NotAllowedError('Only the client may do this.');
    }
    return makeClientSelfScope(actor);
  },

  /** The owner's scope, for reading; any other signed-in person is not allowed. */
  owner(actor: Actor): OwnerScope {
    return makeOwnerScope(requireOwner(actor));
  },

  /**
   * The owner's scope for a change, when the session's last authenticator code is fresh at the
   * clock's time; any other signed-in person is not allowed.
   */
  ownerChange(actor: Actor, clock: Clock): OwnerChangeScope {
    if (!isFresh(requireOwner(actor).session.secondStepAt, clock.now())) {
      throw new SecondStepRequiredError('A fresh authenticator code is required.');
    }
    return makeOwnerChangeScope(actor);
  },

  /**
   * A change to `exercise`, the row read in the caller's organisation context: for its creator, and
   * for the owner on another's exercise with no fresh authenticator code asked. A client and any
   * other practitioner are not allowed.
   */
  exerciseChange(
    actor: Actor,
    exercise: { readonly id: string; readonly createdBy: string },
  ): ExerciseChangeScope {
    const { account } = trusted(actor);
    const { id, createdBy } = exercise;
    if (account.role === 'client') {
      throw new NotAllowedError('Only a practitioner may do this.');
    }
    if (account.id === createdBy) {
      return makeExerciseChangeScope(id, account.id, false);
    }
    if (!account.isOwner) {
      throw new NotAllowedError('Only the creator or the owner may change this exercise.');
    }
    return makeExerciseChangeScope(id, account.id, true);
  },
};
