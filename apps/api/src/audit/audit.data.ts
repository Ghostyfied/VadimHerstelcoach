import { isOwnerChangeScope, type OwnerChangeScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { organisationIdOf } from '../db/organisation-ref.ts';
import { auditLog } from '../db/schema.ts';

/** What an owner did that reached a client without team membership: the action, the client, whom it was about. */
export type AuditEntry = {
  readonly action: 'team_member_added' | 'team_member_removed';
  readonly clientId: string;
  readonly subjectId: string;
};

/**
 * Appends one entry to the audit log, in the scope's organisation, the scope's owner as its actor,
 * at `now`: the time the change it records was stamped with. A value that is not a real
 * `OwnerChangeScope` — a copy or a cast included — is refused with a plain error before any query.
 */
export async function appendAuditEntry(
  scope: OwnerChangeScope,
  ctx: OrganisationContext,
  entry: AuditEntry,
  now: Date,
): Promise<void> {
  if (!isOwnerChangeScope(scope)) {
    throw new Error('Not an owner change scope.');
  }
  await ctx.tx.insert(auditLog).values({
    organisationId: organisationIdOf(scope.organisation),
    action: entry.action,
    actorAccountId: scope.account.id,
    clientAccountId: entry.clientId,
    subjectAccountId: entry.subjectId,
    createdAt: now,
  });
}
