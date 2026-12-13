import { type Actor, makeActor } from '../src/access/actor.ts';
import { lifetimeOf, type SessionKind } from '../src/access/session.rules.ts';
import type { Clock } from '../src/clock.ts';
import { mintOrganisationRef } from '../src/db/organisation-ref.ts';
import {
  type Account,
  type AccountOptions,
  makeAccount,
  makeMembership,
  makeSession,
  type Session,
  twoOrganisations,
} from './factories.ts';

/** Who is signed in: a client, a practitioner, or the practitioner with the owner mark. */
export type SignedInPerson = 'client' | 'practitioner' | 'owner';

export type SignInOptions = {
  /** The clock the app under test is given: the session lasts its kind's lifetime from its time. */
  readonly clock: Clock;
  /** `full` unless told otherwise. */
  readonly kind?: SessionKind;
  /** When an authenticator code was last accepted on the session: a fresh or a stale owner. */
  readonly secondStepAt?: Date | null;
  /** More fields of the account, a password for one. */
  readonly account?: AccountOptions;
  /**
   * A client of the same organisation whose treatment team the practitioner or owner is on, with
   * an open membership; without it they are on no team.
   */
  readonly memberOf?: Pick<Account, 'id' | 'organisationId'>;
};

export type SignedIn = {
  readonly account: Account;
  readonly session: Session & { readonly token: string };
  /** The `Cookie` header that carries the session, as the browser sends it. */
  readonly cookie: string;
};

/**
 * A new active account of `organisation` for `person`, with a session of `kind` made by the
 * factories, and the cookie header with which a test calls the app as that person: a practitioner
 * or the owner on the treatment team of the client `memberOf` when it is given, on no team when
 * it is not.
 */
export async function signInAs(
  organisation: { readonly id: string },
  person: SignedInPerson,
  { clock, kind = 'full', secondStepAt = null, account: fields = {}, memberOf }: SignInOptions,
): Promise<SignedIn> {
  const role = person === 'client' ? 'client' : 'practitioner';
  if (memberOf !== undefined && role !== 'practitioner') {
    throw new Error('Only a practitioner is on a treatment team.');
  }
  const account = await makeAccount(organisation, {
    role,
    isOwner: person === 'owner',
    ...fields,
  });
  if (memberOf !== undefined) {
    await makeMembership(memberOf, account);
  }
  const session = await makeSession(account, {
    kind,
    expiresAt: new Date(clock.now().getTime() + lifetimeOf(kind, role)),
    secondStepAt,
  });
  return { account, session, cookie: `__Host-session=${session.token}` };
}

/** The `Actor` session resolution would make of a full session `signInAs` made. */
export function actorOf({ account, session }: SignedIn): Actor {
  return makeActor({
    organisation: mintOrganisationRef(account.organisationId),
    account: {
      id: account.id,
      role: account.role,
      isOwner: account.isOwner,
      name: account.name,
      language: account.language,
    },
    session: { id: session.id, secondStepAt: session.secondStepAt },
  });
}

/**
 * A practitioner of the first of two organisations with a pending session of `kind`, and a
 * practitioner of the second with the same of its own, which nothing a test does may reach.
 */
export async function pendingInTwoOrganisations(
  clock: Clock,
  kind: 'second_step' | 'setup',
  account: AccountOptions,
  other: AccountOptions = {},
) {
  const [first, second] = await twoOrganisations();
  const signedIn = await signInAs(first, 'practitioner', { clock, kind, account });
  await signInAs(second, 'practitioner', { clock, kind, account: other });
  return { first, second, signedIn, account: signedIn.account };
}
