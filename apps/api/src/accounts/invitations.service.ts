import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import type { Clock } from '../clock.ts';
import { bareAddressSchema } from '../config.ts';
import type { Database, OrganisationContext, OrganisationSource } from '../db/database.ts';
import { type HostContext, isHostContext } from '../db/host-context.ts';
import type { Identity, InvitationLookup } from '../db/identity.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import type { accounts } from '../db/schema.ts';
import {
  ConflictError,
  EmailUnavailableError,
  InvalidInputError,
  LinkInvalidError,
  NotFoundError,
} from '../errors.ts';
import {
  activateInvitedAccount,
  insertInvitedAccount,
  lockAccount,
  setAccountEmail,
} from './accounts.data.ts';
import { addressForm } from './hashing.ts';
import { consumeInvitation, endOpenInvitations, insertInvitation } from './invitations.data.ts';
import { isUsableLink } from './links.rules.ts';
import { hashNewPassword } from './passwords.ts';
import { createSession, type NewSession } from './sessions.service.ts';

type AccountRow = typeof accounts.$inferSelect;

/** Whom to invite. */
export type InvitedAccountInput = {
  readonly email: string;
  readonly name: string;
  readonly language: AccountRow['language'];
} & (
  | { readonly role: 'client' }
  | { readonly role: 'practitioner'; readonly roleLabel: NonNullable<AccountRow['roleLabel']> }
);

/** Whom the setup command makes the owner: a practitioner. */
export type InvitedOwnerInput = Extract<InvitedAccountInput, { role: 'practitioner' }>;

/** An accepted invitation: the session made, its kind, and the address whose attempts may go. */
export type AcceptedInvitation = {
  readonly kind: 'full' | 'setup';
  readonly session: NewSession;
  readonly email: string;
};

type LinkDependencies = { readonly identity: Pick<Identity, 'invitationByTokenHash'> };

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const longestAddress = 254;
const longestName = 100;
// Unicode's control characters, the line and paragraph separators, and the characters that turn
// the direction of text: what the table's check on a name refuses, and NUL, which no text column
// can hold.
const refusedInName = /[\p{Cc}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u;
const letterOrDigit = /[\p{L}\p{N}]/u;
const printableAscii = /^[\x21-\x7e]+$/;
const hostLabel = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const digitsOnly = /^[0-9]+$/;

/**
 * The fixed texts of the two `invalid_input` refusals of what a person typed: they share a class
 * and a code, and a host command tells them apart by these to say which was refused.
 */
export const addressRefused = 'The address is not a valid email address.';
export const nameRefused = 'The name is not valid.';

/** Whether the part after the `@` is a host's name: labels of letters, digits and hyphens. */
function isHostName(host: string): boolean {
  const labels = host.split('.');
  // A host of numbers alone is an address of a machine, not a name.
  return labels.every((label) => hostLabel.test(label)) && !labels.every((l) => digitsOnly.test(l));
}

/**
 * The address in its one stored form, when that is one bare address of printable ASCII that a
 * mail server will take as a recipient; otherwise `invalid_input`. An address outside ASCII is
 * refused, so that the database's lower-casing and ours can never differ. The part before the
 * `@` neither starts nor ends with a dot nor has two in a row, and the part after it is a host's
 * name — without a dot at its end, which would be the same mailbox under a second spelling.
 */
function storedAddress(email: string): string {
  const form = addressForm(email);
  const at = form.lastIndexOf('@');
  const local = form.slice(0, at);
  if (
    form.length > longestAddress ||
    !printableAscii.test(form) ||
    !bareAddressSchema.safeParse(form).success ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !isHostName(form.slice(at + 1))
  ) {
    throw new InvalidInputError(addressRefused);
  }
  return form;
}

/**
 * Whether a name can be stored and shown: well-formed text of at most 100 characters that holds
 * a letter or a digit and no control or direction character. A person's name is judged by it,
 * and the organisation's.
 */
export function isStorableName(name: string): boolean {
  return (
    name.isWellFormed() &&
    [...name].length <= longestName &&
    name.trim() !== '' &&
    !refusedInName.test(name) &&
    letterOrDigit.test(name)
  );
}

/**
 * Refuses with `invalid_input` a name the table's checks would refuse with an error, and one
 * without a single letter or digit, which would show as nothing.
 */
function checkName(name: string): void {
  if (!isStorableName(name)) {
    throw new InvalidInputError(nameRefused);
  }
}

/**
 * `work`, except that the address's unique index refusing it becomes `EmailUnavailableError`,
 * which carries nothing of the database's error: that error's message holds the statement's
 * values, and the owner role is shown the address in its detail.
 */
async function addressMayBeTaken<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    const reasons = [error, error instanceof Error ? error.cause : undefined];
    if (
      reasons.some(
        (reason) =>
          typeof reason === 'object' &&
          reason !== null &&
          'code' in reason &&
          reason.code === '23505' &&
          'constraint' in reason &&
          reason.constraint === 'accounts_email_unique',
      )
    ) {
      throw new EmailUnavailableError('The address is not available.');
    }
    throw error;
  }
}

/** Stores a new link to the account, valid for 7 days from the clock's time; returns its token. */
async function newInvitation(
  ctx: OrganisationContext | HostContext,
  organisationId: string,
  accountId: string,
  clock: Clock,
): Promise<string> {
  const token = newToken();
  await insertInvitation(ctx, organisationId, {
    accountId,
    tokenHash: tokenHash(token),
    expiresAt: new Date(clock.now().getTime() + invitationLifetimeMs),
  });
  return token;
}

async function createInvited(
  ctx: OrganisationContext | HostContext,
  organisation: OrganisationSource,
  input: InvitedAccountInput,
  isOwner: boolean,
  clock: Clock,
): Promise<{ accountId: string; token: string }> {
  const organisationId = organisationIdOf(organisation.organisation);
  const email = storedAddress(input.email);
  checkName(input.name);
  const { id } = await addressMayBeTaken(
    insertInvitedAccount(ctx, organisationId, {
      email,
      name: input.name,
      role: input.role,
      roleLabel: input.role === 'practitioner' ? input.roleLabel : null,
      language: input.language,
      isOwner,
    }),
  );
  return { accountId: id, token: await newInvitation(ctx, organisationId, id, clock) };
}

/**
 * Makes an invited account of the organisation `organisation` names and its first link, valid
 * for 7 days, and returns the account's id and the link's token, which the database holds only
 * as its hash. An address that any organisation's account already has is `email_unavailable`.
 * Under an organisation context the organisation named must be the context's own: the table's
 * policy refuses any other. The account is never the owner: `createInvitedOwner` makes that one.
 */
export function createInvitedAccount(
  ctx: OrganisationContext | HostContext,
  organisation: OrganisationSource,
  input: InvitedAccountInput,
  clock: Clock,
): Promise<{ accountId: string; token: string }> {
  return createInvited(ctx, organisation, input, false, clock);
}

/**
 * Makes the organisation's owner, invited like any practitioner. It takes a host context and
 * nothing else — for the compiler, and again when it runs — so only the setup command, which
 * alone may open one, can make an owner.
 */
export function createInvitedOwner(
  ctx: HostContext,
  organisation: OrganisationSource,
  input: InvitedOwnerInput,
  clock: Clock,
): Promise<{ accountId: string; token: string }> {
  if (!isHostContext(ctx)) {
    throw new Error('An owner is made only under a host context.');
  }
  return createInvited(ctx, organisation, input, true, clock);
}

/**
 * Ends the open links of an invited account, expired ones too, changes its address when a
 * corrected one is given, and makes a new link in the account's own organisation, valid for 7
 * days; returns its token. An account the context cannot read is `not_found`, one that is no
 * longer invited a conflict, and a corrected address another account has `email_unavailable`.
 * Under a host context every organisation's account can be read: the command that calls this
 * finds the account itself, in the same transaction, and never takes its id from outside.
 */
export async function issueNewInvitation(
  ctx: OrganisationContext | HostContext,
  accountId: string,
  { correctedEmail }: { readonly correctedEmail?: string },
  clock: Clock,
): Promise<{ token: string }> {
  const email = correctedEmail === undefined ? undefined : storedAddress(correctedEmail);
  const account = await lockAccount(ctx, accountId);
  if (account === null) {
    throw new NotFoundError('No such account.');
  }
  if (account.state !== 'invited') {
    throw new ConflictError('Only an invited account is sent a new invitation.');
  }
  await endOpenInvitations(ctx, accountId, clock.now());
  if (email !== undefined) {
    await addressMayBeTaken(setAccountEmail(ctx, accountId, email));
  }
  return { token: await newInvitation(ctx, account.organisationId, accountId, clock) };
}

/**
 * The invitation `token` names, when it is neither used nor ended, expires after `now` and its
 * account is still invited; otherwise `link_invalid`. A text that is not a token's shape is
 * refused without being hashed or looked up.
 */
async function usableInvitation(
  { identity }: LinkDependencies,
  token: string,
  now: Date,
): Promise<InvitationLookup> {
  const found = isTokenText(token) ? await identity.invitationByTokenHash(tokenHash(token)) : null;
  if (found === null || !isUsableLink(found.link, found.account, now, 'invited')) {
    throw new LinkInvalidError('The link is not valid.');
  }
  return found;
}

/** The name and language of a usable invitation's account; uses nothing up. */
export async function inspectInvitation(
  deps: LinkDependencies,
  token: string,
  clock: Clock,
): Promise<{ name: string; language: AccountRow['language'] }> {
  const { account } = await usableInvitation(deps, token, clock.now());
  return { name: account.name, language: account.language };
}

/**
 * Accepts an invitation: the token and the new password are checked before the password is
 * hashed, outside any transaction; then, in the organisation's one transaction, the account's row
 * is locked, the link used by one conditional update, the password set, the account made active,
 * and a session made — full for a client, setup for a practitioner. A link that is not usable,
 * also one used by another accept meanwhile, is `link_invalid`.
 */
export async function acceptInvitation(
  deps: LinkDependencies & { readonly db: Database },
  { token, password }: { readonly token: string; readonly password: string },
  clock: Clock,
): Promise<AcceptedInvitation> {
  const found = await usableInvitation(deps, token, clock.now());
  const passwordHash = await hashNewPassword(password);
  return deps.db.inOrganisation(found, async (ctx) => {
    const account = await lockAccount(ctx, found.account.id);
    if (
      account?.state !== 'invited' ||
      !(await consumeInvitation(ctx, found.link.id, clock.now())) ||
      !(await activateInvitedAccount(ctx, found.account.id, passwordHash))
    ) {
      throw new LinkInvalidError('The link is not valid.');
    }
    const kind = account.role === 'client' ? 'full' : 'setup';
    const session = await createSession(ctx, found, kind, {}, clock);
    return { kind, session, email: found.account.email };
  });
}
