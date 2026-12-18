import { and, asc, eq, isNull, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { isAccountId as isIdInTheDatabasesForm } from '../access/access.rules.ts';
import { type ClientTeamScope, isClientTeamScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { accounts, handledMarks } from '../db/schema.ts';
import { ConflictError } from '../errors.ts';
import type { MarkFacts } from './overview.rules.ts';

const laterMarks = alias(handledMarks, 'later_marks');

// The first key of a client's marking lock, an advisory lock whose second key is the client id's
// hash; "mark" in ASCII, apart from the host lock's first key.
const MARKING_LOCK_CLASS = 0x6d61726b;

const notTheNewest = "The mark is not the client's newest, or is undone.";

function teamScopeChecked(scope: ClientTeamScope): ClientTeamScope {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  return scope;
}

/**
 * Stores the scope's practitioner's "handled" mark of the scope's client, up to `upTo`, made at
 * `now`, and answers its id. A value that is not a real `ClientTeamScope` is refused before any
 * query.
 */
export async function insertMark(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  upTo: Date,
  now: Date,
): Promise<{ id: string }> {
  const { clientId, practitionerId } = teamScopeChecked(scope);
  const [row] = await ctx.tx
    .insert(handledMarks)
    .values({
      // The client's own organisation. The context reads no account of another, so a client of
      // another organisation gives none here and the database refuses the row.
      organisationId: sql`(select ${accounts.organisationId} from ${accounts} where ${accounts.id} = ${clientId})`,
      clientAccountId: clientId,
      upTo,
      markedBy: practitionerId,
      markedAt: now,
    })
    .returning({ id: handledMarks.id });
  if (row === undefined) {
    throw new Error('The mark was not stored.');
  }
  return row;
}

/**
 * Waits for the scope's client's marking lock and holds it until the transaction ends, so that of
 * two transactions that take it, the second runs its next statements after the first has ended and
 * reads the marks it stored. It is a statement of its own: a read after it sees what was committed
 * while it waited. A value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function lockMarking(ctx: OrganisationContext, scope: ClientTeamScope): Promise<void> {
  const { clientId } = teamScopeChecked(scope);
  await ctx.tx.execute(
    sql`select pg_advisory_xact_lock(${MARKING_LOCK_CLASS}::int, hashtext(${clientId}::text))`,
  );
}

/**
 * Every mark of the scope's client, undone ones among them, in the order they were made. A value
 * that is not a real `ClientTeamScope` is refused before any query.
 */
export async function marksOf(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<MarkFacts[]> {
  const { clientId } = teamScopeChecked(scope);
  return ctx.tx
    .select({
      id: handledMarks.id,
      upTo: handledMarks.upTo,
      markedBy: handledMarks.markedBy,
      markedAt: handledMarks.markedAt,
      undoneBy: handledMarks.undoneBy,
      undoneAt: handledMarks.undoneAt,
    })
    .from(handledMarks)
    .where(eq(handledMarks.clientAccountId, clientId))
    .orderBy(asc(handledMarks.markedAt), asc(handledMarks.id));
}

/**
 * Undoes the scope's client's mark `markId`, by the scope's practitioner at `now`, in one
 * conditional update: only while it is not undone and no mark of the client is later by when it
 * was made, then id — undone or not — so a mark made after the caller read the marks keeps this
 * one in force. `ConflictError` when no row comes back, and, before any query, for a text that is
 * not an id in the database's form. A value that is not a real `ClientTeamScope` is refused
 * before any query.
 */
export async function undoMark(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  markId: string,
  now: Date,
): Promise<void> {
  const { clientId, practitionerId } = teamScopeChecked(scope);
  if (!isIdInTheDatabasesForm(markId)) {
    throw new ConflictError(notTheNewest);
  }
  const [undone] = await ctx.tx
    .update(handledMarks)
    .set({ undoneAt: now, undoneBy: practitionerId })
    .where(
      and(
        eq(handledMarks.id, markId),
        eq(handledMarks.clientAccountId, clientId),
        isNull(handledMarks.undoneAt),
        notExists(
          ctx.tx
            .select({ id: laterMarks.id })
            .from(laterMarks)
            .where(
              and(
                eq(laterMarks.clientAccountId, clientId),
                sql`(${laterMarks.markedAt}, ${laterMarks.id}) > (${handledMarks.markedAt}, ${handledMarks.id})`,
              ),
            ),
        ),
      ),
    )
    .returning({ id: handledMarks.id });
  if (undone === undefined) {
    throw new ConflictError(notTheNewest);
  }
}
