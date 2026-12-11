import type { SessionLookup } from '../db/identity.ts';

export type SessionKind = SessionLookup['session']['kind'];
export type Role = SessionLookup['account']['role'];

const minute = 60_000;
const day = 24 * 60 * minute;

/** How long a new session of `kind` lasts for an account of `role`, in milliseconds. */
export function lifetimeOf(kind: SessionKind, role: Role): number {
  switch (kind) {
    case 'full':
      return role === 'client' ? 90 * day : 30 * day;
    case 'second_step':
      return 10 * minute;
    case 'setup':
      return 30 * minute;
  }
}

/**
 * Whether a session may be used at `now`: it has no end, whatever time the end was written at;
 * `now` is before its expiry, so at the expiry itself it is over; and its account is active.
 */
export function isUsable(
  session: Pick<SessionLookup['session'], 'endedAt' | 'expiresAt'>,
  account: Pick<SessionLookup['account'], 'state'>,
  now: Date,
): boolean {
  return (
    session.endedAt === null &&
    now.getTime() < session.expiresAt.getTime() &&
    account.state === 'active'
  );
}
