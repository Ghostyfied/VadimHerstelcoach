import { and, eq, isNull, ne } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { sessions } from '../db/schema.ts';

type SessionRow = typeof sessions.$inferSelect;

export type NewSessionRow = {
  readonly accountId: string;
  readonly tokenHash: Buffer;
  readonly kind: SessionRow['kind'];
  readonly expiresAt: Date;
  readonly secondStepAt: Date | null;
};

/** Inserts a session of the organisation `organisationId` and returns its id. */
export async function insertSession(
  ctx: OrganisationContext,
  organisationId: string,
  session: NewSessionRow,
): Promise<{ id: string }> {
  const [row] = await ctx.tx
    .insert(sessions)
    .values({ organisationId, ...session })
    .returning({ id: sessions.id });
  if (row === undefined) {
    throw new Error('The session was not stored.');
  }
  return row;
}

/**
 * Ends the session at `at` unless it has already ended; true when this call ended it. A session
 * that had ended keeps its first end.
 */
export async function endOpenSession(
  ctx: OrganisationContext,
  sessionId: string,
  at: Date,
): Promise<boolean> {
  const rows = await ctx.tx
    .update(sessions)
    .set({ endedAt: at })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.endedAt)))
    .returning({ id: sessions.id });
  return rows.length === 1;
}

/**
 * Whether the session has not ended, with its row locked until the transaction ends, so that it
 * cannot be ended before the work that needs it open has been committed. The caller locks the
 * account's row first.
 */
export async function sessionIsOpen(ctx: OrganisationContext, sessionId: string): Promise<boolean> {
  const rows = await ctx.tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), isNull(sessions.endedAt)))
    .for('update');
  return rows.length === 1;
}

/**
 * Ends at `at` every session of the account that has not ended, except the session `except`
 * names; answers how many it ended. A value that is not a string excepts nothing, so that a
 * missing one can only end more sessions, never fewer.
 */
export async function endOpenSessionsOfAccount(
  ctx: OrganisationContext | HostContext,
  accountId: string,
  at: Date,
  except?: string,
): Promise<number> {
  const rows = await ctx.tx
    .update(sessions)
    .set({ endedAt: at })
    .where(
      and(
        eq(sessions.accountId, accountId),
        isNull(sessions.endedAt),
        typeof except === 'string' ? ne(sessions.id, except) : undefined,
      ),
    )
    .returning({ id: sessions.id });
  return rows.length;
}

/**
 * Ends at `at` every session of the account of `kind` that has not ended; answers how many it
 * ended.
 */
export async function endOpenSessionsOfKind(
  ctx: OrganisationContext,
  accountId: string,
  kind: SessionRow['kind'],
  at: Date,
): Promise<number> {
  const rows = await ctx.tx
    .update(sessions)
    .set({ endedAt: at })
    .where(
      and(eq(sessions.accountId, accountId), eq(sessions.kind, kind), isNull(sessions.endedAt)),
    )
    .returning({ id: sessions.id });
  return rows.length;
}
