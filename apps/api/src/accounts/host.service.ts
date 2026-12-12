import type { Pool } from 'pg';
import type { Clock } from '../clock.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { type HostContext, hostOrganisationSource, isHostContext } from '../db/host-context.ts';
import { ConflictError, EmailUnavailableError, InvalidInputError } from '../errors.ts';
import type { Mailer } from '../mail/mailer.ts';
import { findOwner, lockAccount, type OwnerAccount } from './accounts.data.ts';
import { addressHash } from './hashing.ts';
import {
  addressRefused,
  createInvitedOwner,
  type InvitedOwnerInput,
  issueNewInvitation,
  nameRefused,
} from './invitations.service.ts';
import { linkTo } from './links.ts';
import { insertOrganisation, organisationIdsAtMostTwo } from './organisations.data.ts';
import { resetSecondStep } from './second-step.service.ts';

/** What the setup command makes: the organisation, by its name, and its owner. */
export type SetupInput = {
  readonly organisationName: string;
  readonly owner: InvitedOwnerInput;
};

/**
 * What a command needs to send the owner an invitation: the stored address, name and language,
 * and the link's token, which goes no further than the send.
 */
export type OwnerInvitation = {
  readonly to: string;
  readonly toName: string;
  readonly language: OwnerAccount['language'];
  readonly token: string;
};

/** What an owner recovery did. */
export type OwnerRecovery =
  | {
      readonly done: 'invitation';
      readonly corrected: boolean;
      readonly invitation: OwnerInvitation;
    }
  | { readonly done: 'second-step-reset'; readonly email: string };

/** Each refusal of the host services that a command says in its own words. */
export type HostRefusal =
  | 'organisation-exists'
  | 'no-organisation'
  | 'several-organisations'
  | 'owner-not-recoverable'
  | 'active-owner-address'
  | 'address-refused'
  | 'name-refused'
  | 'address-unavailable';

const notAHostContext = 'The host services run only under a host context.';
const organisationExists = 'An organisation already exists.';
const noOrganisation = 'No organisation exists.';
const severalOrganisations = 'More than one organisation exists.';
const ownerNotRecoverable = 'The owner is neither invited nor active.';
const activeOwnerAddress = "An active owner's address is not corrected by a recovery.";

const conflicts: Readonly<Record<string, HostRefusal>> = {
  [organisationExists]: 'organisation-exists',
  [noOrganisation]: 'no-organisation',
  [severalOrganisations]: 'several-organisations',
  [ownerNotRecoverable]: 'owner-not-recoverable',
  [activeOwnerAddress]: 'active-owner-address',
};

const invalidInputs: Readonly<Record<string, HostRefusal>> = {
  [addressRefused]: 'address-refused',
  [nameRefused]: 'name-refused',
};

/**
 * Which refusal of the host services `error` is, read from its class and its fixed text — the
 * two `invalid_input` refusals share a class and a code — or undefined for any other error.
 */
export function hostRefusalOf(error: unknown): HostRefusal | undefined {
  if (error instanceof EmailUnavailableError) {
    return 'address-unavailable';
  }
  if (error instanceof ConflictError) {
    return Object.hasOwn(conflicts, error.message) ? conflicts[error.message] : undefined;
  }
  if (error instanceof InvalidInputError) {
    return Object.hasOwn(invalidInputs, error.message) ? invalidInputs[error.message] : undefined;
  }
  return undefined;
}

function refuseUnlessHostContext(ctx: HostContext): void {
  if (!isHostContext(ctx)) {
    throw new Error(notAHostContext);
  }
}

/** The organisation's owner as stored, who must be the account `accountId`. */
async function ownerAsStored(
  ctx: HostContext,
  organisationId: string,
  accountId: string,
): Promise<OwnerAccount> {
  const owner = await findOwner(ctx, organisationId);
  if (owner?.id !== accountId) {
    throw new Error('The owner changed during the command.');
  }
  return owner;
}

/**
 * Makes the first organisation and its owner, in the host context's one transaction, which the
 * host lock makes the only one running: refused when any organisation exists; otherwise the
 * organisation is inserted and its owner made by `createInvitedOwner`, the one way an owner is
 * made, with the source of the row just inserted. An address or a name the invitation service
 * refuses, and any failure of the database, end the transaction and keep nothing.
 */
export async function createOrganisationWithOwner(
  ctx: HostContext,
  input: SetupInput,
  clock: Clock,
): Promise<OwnerInvitation> {
  refuseUnlessHostContext(ctx);
  if ((await organisationIdsAtMostTwo(ctx)).length > 0) {
    throw new ConflictError(organisationExists);
  }
  const { id } = await insertOrganisation(ctx, input.organisationName);
  const made = await createInvitedOwner(
    ctx,
    await hostOrganisationSource(ctx, id),
    input.owner,
    clock,
  );
  const owner = await ownerAsStored(ctx, id, made.accountId);
  return { to: owner.email, toName: owner.name, language: owner.language, token: made.token };
}

/**
 * Recovers the owner of the one organisation, in the host context's one transaction: refused
 * unless exactly one organisation exists. The owner is found by that organisation and the owner
 * mark, and their row locked and judged before anything changes. An invited owner is sent a new
 * invitation, to the corrected address when one is given, which ends the earlier links; an
 * active owner's second step is reset, which ends their sessions and open setup links, and a
 * corrected address is refused for them. Any other owner, or none, is refused.
 */
export async function recoverOwner(
  ctx: HostContext,
  { correctedEmail }: { readonly correctedEmail?: string },
  clock: Clock,
): Promise<OwnerRecovery> {
  refuseUnlessHostContext(ctx);
  const ids = await organisationIdsAtMostTwo(ctx);
  const [organisationId] = ids;
  if (organisationId === undefined) {
    throw new ConflictError(noOrganisation);
  }
  if (ids.length > 1) {
    throw new ConflictError(severalOrganisations);
  }
  const found = await findOwner(ctx, organisationId);
  const locked = found === null ? null : await lockAccount(ctx, found.id);
  if (
    found === null ||
    locked === null ||
    locked.organisationId !== organisationId ||
    !locked.isOwner ||
    locked.role !== 'practitioner'
  ) {
    throw new ConflictError(ownerNotRecoverable);
  }
  if (locked.state === 'invited') {
    const { token } = await issueNewInvitation(
      ctx,
      found.id,
      correctedEmail === undefined ? {} : { correctedEmail },
      clock,
    );
    const owner = await ownerAsStored(ctx, organisationId, found.id);
    return {
      done: 'invitation',
      corrected: correctedEmail !== undefined,
      invitation: { to: owner.email, toName: owner.name, language: owner.language, token },
    };
  }
  if (locked.state !== 'active') {
    throw new ConflictError(ownerNotRecoverable);
  }
  if (correctedEmail !== undefined) {
    throw new ConflictError(activeOwnerAddress);
  }
  await resetSecondStep(ctx, found.id, clock);
  const owner = await ownerAsStored(ctx, organisationId, found.id);
  return { done: 'second-step-reset', email: owner.email };
}

/**
 * Sends the owner their invitation, with the link built from the configured public address and
 * the token; answers whether the mailer handed it on.
 */
export function sendOwnerInvitation(
  { mailer, publicBaseUrl }: { readonly mailer: Mailer; readonly publicBaseUrl: string },
  invitation: OwnerInvitation,
): Promise<boolean> {
  return mailer.send({
    to: invitation.to,
    toName: invitation.toName,
    template: 'invitation',
    language: invitation.language,
    link: linkTo(publicBaseUrl, 'invitation', invitation.token),
  });
}

/**
 * Removes the failed sign-in attempts of the owner's address, through an attempt store on the
 * pool given — the owner pool, which is the one a host command holds. Called after the recovery's
 * transaction has returned.
 */
export async function clearOwnerAttempts(
  ownerPool: Pool,
  email: string,
  addressHashKey: Buffer,
): Promise<void> {
  await createAttemptStore(ownerPool).clear(addressHash(email, addressHashKey));
}
