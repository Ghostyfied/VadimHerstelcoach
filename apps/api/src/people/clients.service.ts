import type { ClientRowOverview, Language } from '@herstelcoach/shared';
import type { Actor } from '../access/actor.ts';
import {
  authorise,
  type ClientScope,
  type ClientTeamScope,
  isClientScope,
  isClientTeamScope,
  type PractitionerScope,
} from '../access/authorise.ts';
import { clientsOf, type TeamMember, teamOf } from '../access/membership.data.ts';
import {
  type ActivePractitioner,
  clientSummaryFields,
  listActivePractitioners,
} from '../accounts/accounts.data.ts';
import {
  type InvitedAccount,
  inviteAccount,
  issueNewInvitation,
  type NewInvitation,
} from '../accounts/invitations.service.ts';
import { practiceInactivityDays } from '../accounts/organisations.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { NotFoundError } from '../errors.ts';
import { rowOf, todayOf } from '../overview/overview.service.ts';
import { addFirstMember } from './team-members.data.ts';

/** Whom a practitioner invites as a client. */
export type ClientInvite = {
  readonly name: string;
  readonly email: string;
  readonly language: Language;
};

/** A client as the client list shows them: id, name and state, and their row's overview. */
export type ListedClient = Awaited<ReturnType<typeof clientsOf>>[number] & {
  readonly overview: ClientRowOverview;
};

/** A client's summary: their name and state, and the open members of their treatment team. */
export type ClientSummary = {
  readonly name: string;
  readonly state: ListedClient['state'];
  readonly team: readonly TeamMember[];
};

/**
 * The shared check's scope of the client for the actor, or null when it answers that the actor
 * cannot reach them: a membership ended since the list's clients were read.
 */
async function teamScopeOrNone(
  ctx: OrganisationContext,
  actor: Actor,
  clientId: string,
): Promise<ClientTeamScope | null> {
  try {
    return await authorise.clientAsPractitioner(ctx, actor, clientId);
  } catch (error) {
    if (error instanceof NotFoundError) {
      return null;
    }
    throw error;
  }
}

/**
 * The clients on whose team the actor, a practitioner, is an active member, by name, each with
 * their row's overview on today in the organisation's time zone. Each client's facts are read with
 * the scope the shared access check gives for that client; a client it no longer gives, the
 * actor having left their team since the clients were read, is left out. A client's actor is not
 * allowed.
 */
export async function list(
  ctx: OrganisationContext,
  actor: Actor,
  clock: Clock,
): Promise<ListedClient[]> {
  const clients = await clientsOf(ctx, authorise.practitioner(actor));
  const practiceDays = await practiceInactivityDays(ctx);
  const today = await todayOf(ctx, clock);
  const listed: ListedClient[] = [];
  for (const client of clients) {
    const scope = await teamScopeOrNone(ctx, actor, client.id);
    if (scope === null) {
      continue;
    }
    listed.push({
      ...client,
      overview: await rowOf(ctx, scope, client.state, practiceDays, today),
    });
  }
  return listed;
}

/**
 * Invites a client and makes the scope's practitioner the one member of their team, both in the
 * caller's transaction; answers the client's id, the link's token and the recipient, for the route
 * to send once the transaction has committed. An address any account has is `email_unavailable`,
 * after which the transaction is failed and nothing more is written.
 */
export async function create(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  input: ClientInvite,
  clock: Clock,
): Promise<InvitedAccount> {
  const { newClient, ...invited } = await inviteAccount(
    ctx,
    scope,
    { role: 'client', ...input },
    clock,
  );
  await addFirstMember(ctx, newClient, scope, clock.now());
  return invited;
}

/**
 * The client's name and state and the open members of their team, the same for team and client. A
 * value that is not a real `ClientScope` is refused with a plain error before any query.
 */
export async function summary(
  ctx: OrganisationContext,
  scope: ClientScope,
): Promise<ClientSummary> {
  if (!isClientScope(scope)) {
    throw new Error('Not a client scope.');
  }
  const fields = await clientSummaryFields(ctx, scope);
  if (fields === null) {
    throw new NotFoundError('No such client.');
  }
  return { ...fields, team: await teamOf(ctx, scope) };
}

/**
 * A new link to the scope's client while they are invited, the earlier ones ended, at the corrected
 * address when one is given; answers its token and the recipient. A client who is not invited is a
 * conflict. The scope is checked first: the account function takes the client's id alone. The
 * scope was given before the client's row was held, so once the account function holds it the
 * member is looked up again: a practitioner who is no longer an active member of the team by then
 * is answered as someone the client does not exist for, and the transaction keeps nothing.
 */
export async function resendInvitation(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  { correctedEmail }: { readonly correctedEmail?: string },
  clock: Clock,
): Promise<NewInvitation> {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  const invitation = await issueNewInvitation(
    ctx,
    scope.clientId,
    correctedEmail === undefined ? {} : { correctedEmail },
    clock,
  );
  const team = await teamOf(ctx, scope);
  if (!team.some((member) => member.practitionerId === scope.practitionerId && member.active)) {
    throw new NotFoundError('No such client.');
  }
  return invitation;
}

/** The organisation's active practitioners, the owner included, by name. */
export async function activePractitioners(
  ctx: OrganisationContext,
  scope: PractitionerScope,
): Promise<ActivePractitioner[]> {
  return listActivePractitioners(ctx, scope);
}
