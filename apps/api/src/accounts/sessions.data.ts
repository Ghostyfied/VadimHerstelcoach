import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { accounts, sessions } from '../db/schema.ts';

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

/** A session as it stands with its row locked: whether it has not ended, and its wrong answers. */
export type LockedSession = { readonly open: boolean; readonly failedChecks: number };

/**
 * The account's session `sessionId` — whether it has not ended, and its count of wrong answers —
 * with its row locked until the transaction ends, so that it cannot be ended, nor its count
 * changed, before the work that judged it has been committed; null when the account has no such
 * session that the context may read. The caller locks the account's row first.
 */
export async function lockSession(
  ctx: OrganisationContext,
  accountId: string,
  sessionId: string,
): Promise<LockedSession | null> {
  const [row] = await ctx.tx
    .select({
      open: sql<boolean>`${sessions.endedAt} is null`,
      failedChecks: sessions.failedChecks,
    })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.accountId, accountId)))
    .for('update');
  return row ?? null;
}

/** A session as it stands: its end and its expiry, and the state of its account. */
export type SessionStanding = {
  readonly session: { readonly endedAt: Date | null; readonly expiresAt: Date };
  readonly account: { readonly state: (typeof accounts.$inferSelect)['state'] };
};

/**
 * The account's session `sessionId` as it stands, read without a lock, in the shape `isUsable`
 * takes; null when the account has no such session that the context may read.
 */
export async function sessionStanding(
  ctx: OrganisationContext,
  accountId: string,
  sessionId: string,
): Promise<SessionStanding | null> {
  const [row] = await ctx.tx
    .select({
      session: { endedAt: sessions.endedAt, expiresAt: sessions.expiresAt },
      account: { state: accounts.state },
    })
    .from(sessions)
    .innerJoin(
      accounts,
      and(
        eq(accounts.organisationId, sessions.organisationId),
        eq(accounts.id, sessions.accountId),
      ),
    )
    .where(and(eq(sessions.id, sessionId), eq(sessions.accountId, accountId)));
  return row ?? null;
}

/**
 * Raises the count of wrong answers of the account's session by one in one statement and answers
 * the new count. The caller holds the session's row through `lockSession`, so that the count it
 * judged is the one raised. A session that is not the account's, or that the context cannot
 * read, is a fault of the calling code.
 */
export async function addFailedCheck(
  ctx: OrganisationContext,
  accountId: string,
  sessionId: string,
): Promise<number> {
  const [row] = await ctx.tx
    .update(sessions)
    .set({ failedChecks: sql`${sessions.failedChecks} + 1` })
    .where(and(eq(sessions.id, sessionId), eq(sessions.accountId, accountId)))
    .returning({ failedChecks: sessions.failedChecks });
  if (row === undefined) {
    throw new Error('No count was raised: the session was not found.');
  }
  return row.failedChecks;
}

/**
 * Records on the account's session that an authenticator code was accepted at `at`, and sets its
 * count of wrong answers back to zero. A session that is not the account's is left as it is.
 */
export async function recordSecondStep(
  ctx: OrganisationContext,
  accountId: string,
  sessionId: string,
  at: Date,
): Promise<void> {
  await ctx.tx
    .update(sessions)
    .set({ secondStepAt: at, failedChecks: 0 })
    .where(and(eq(sessions.id, sessionId), eq(sessions.accountId, accountId)));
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
