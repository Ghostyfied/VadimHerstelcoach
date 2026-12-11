import type { QueryResultRow } from 'pg';
import { mintOrganisationRef, type OrganisationRef } from './organisation-ref.ts';
import type { AppPool } from './pool.ts';
import type { accounts, sessions } from './schema.ts';

type AccountRow = typeof accounts.$inferSelect;
type SessionRow = typeof sessions.$inferSelect;

/** The account that the lookup by an address and the lookups by a link's token return. */
export type LookedUpAccount = {
  readonly id: string;
  readonly state: AccountRow['state'];
  readonly role: AccountRow['role'];
  readonly secondStepConfirmed: boolean;
  readonly name: string;
  readonly language: AccountRow['language'];
  readonly email: string;
};

export type AccountLookup = {
  readonly organisation: OrganisationRef;
  readonly account: LookedUpAccount & { readonly passwordHash: string | null };
};

export type SessionLookup = {
  readonly organisation: OrganisationRef;
  readonly session: {
    readonly id: string;
    readonly kind: SessionRow['kind'];
    readonly expiresAt: Date;
    readonly endedAt: Date | null;
    readonly secondStepAt: Date | null;
  };
  readonly account: {
    readonly id: string;
    readonly role: AccountRow['role'];
    readonly isOwner: boolean;
    readonly state: AccountRow['state'];
    readonly name: string;
    readonly language: AccountRow['language'];
    readonly email: string;
  };
};

export type InvitationLookup = {
  readonly organisation: OrganisationRef;
  readonly link: {
    readonly id: string;
    readonly expiresAt: Date;
    readonly usedAt: Date | null;
    readonly endedAt: Date | null;
  };
  readonly account: LookedUpAccount;
};

/** A password-reset or second-step setup link: an invitation's columns and when it was made. */
export type TimedLinkLookup = {
  readonly organisation: OrganisationRef;
  readonly link: InvitationLookup['link'] & { readonly createdAt: Date };
  readonly account: LookedUpAccount;
};

export type Identity = {
  /**
   * The account whose stored address is exactly `email`. The comparison is plain equality: the
   * caller passes the address in its one stored form (trimmed and lower-cased), and any other
   * spelling finds nothing.
   */
  accountByEmail(email: string): Promise<AccountLookup | null>;
  /** The session whose token hash is exactly `tokenHash`, ended or expired or not. */
  sessionByTokenHash(tokenHash: Buffer): Promise<SessionLookup | null>;
  /** The invitation whose token hash is exactly `tokenHash`, used, ended or expired or not. */
  invitationByTokenHash(tokenHash: Buffer): Promise<InvitationLookup | null>;
  /** The password-reset link whose token hash is exactly `tokenHash`, in whatever state. */
  passwordResetByTokenHash(tokenHash: Buffer): Promise<TimedLinkLookup | null>;
  /** The second-step setup link whose token hash is exactly `tokenHash`, in whatever state. */
  secondStepLinkByTokenHash(tokenHash: Buffer): Promise<TimedLinkLookup | null>;
};

// The rows the database functions return, with the columns each names.
type AccountColumns = {
  account_id: string;
  state: AccountRow['state'];
  role: AccountRow['role'];
  second_step_confirmed: boolean;
  name: string;
  language: AccountRow['language'];
  email: string;
};

type AccountByEmailRow = AccountColumns & { organisation_id: string; password_hash: string | null };

type SessionByTokenHashRow = {
  organisation_id: string;
  session_id: string;
  kind: SessionRow['kind'];
  expires_at: Date;
  ended_at: Date | null;
  second_step_at: Date | null;
  account_id: string;
  role: AccountRow['role'];
  is_owner: boolean;
  state: AccountRow['state'];
  name: string;
  language: AccountRow['language'];
  email: string;
};

type LinkByTokenHashRow = AccountColumns & {
  organisation_id: string;
  link_id: string;
  expires_at: Date;
  used_at: Date | null;
  ended_at: Date | null;
};

type TimedLinkByTokenHashRow = LinkByTokenHashRow & { created_at: Date };

function accountOf(row: AccountColumns): LookedUpAccount {
  return {
    id: row.account_id,
    state: row.state,
    role: row.role,
    secondStepConfirmed: row.second_step_confirmed,
    name: row.name,
    language: row.language,
    email: row.email,
  };
}

function accountLookupOf(row: AccountByEmailRow): AccountLookup {
  return {
    organisation: mintOrganisationRef(row.organisation_id),
    account: { ...accountOf(row), passwordHash: row.password_hash },
  };
}

function sessionLookupOf(row: SessionByTokenHashRow): SessionLookup {
  return {
    organisation: mintOrganisationRef(row.organisation_id),
    session: {
      id: row.session_id,
      kind: row.kind,
      expiresAt: row.expires_at,
      endedAt: row.ended_at,
      secondStepAt: row.second_step_at,
    },
    account: {
      id: row.account_id,
      role: row.role,
      isOwner: row.is_owner,
      state: row.state,
      name: row.name,
      language: row.language,
      email: row.email,
    },
  };
}

function invitationLookupOf(row: LinkByTokenHashRow): InvitationLookup {
  return {
    organisation: mintOrganisationRef(row.organisation_id),
    link: {
      id: row.link_id,
      expiresAt: row.expires_at,
      usedAt: row.used_at,
      endedAt: row.ended_at,
    },
    account: accountOf(row),
  };
}

function timedLinkLookupOf(row: TimedLinkByTokenHashRow): TimedLinkLookup {
  const { organisation, link, account } = invitationLookupOf(row);
  return { organisation, link: { ...link, createdAt: row.created_at }, account };
}

// A text key the database can be asked for: its text holds no NUL character, and a query with one
// fails instead of finding nothing.
function isText(key: unknown): key is string {
  return typeof key === 'string' && !key.includes('\u0000');
}

function isBytes(key: unknown): key is Buffer {
  return Buffer.isBuffer(key);
}

/**
 * The lookups that establish identity before an organisation is known. Each calls one database
 * function on the application pool, outside any organisation, and answers `null` or the one row
 * its exact key finds, with that row's organisation as an `OrganisationRef` for `inOrganisation`.
 * A key the database cannot be asked for — not a string, a string with a NUL character, or not a
 * `Buffer` — is answered `null` without a query. Nothing is logged, and a database error is
 * passed on as it is.
 */
export function createIdentity(pool: AppPool): Identity {
  function lookup<Key extends string | Buffer, Row extends QueryResultRow, Result>(
    statement: string,
    isKey: (key: unknown) => key is Key,
    toResult: (row: Row) => Result,
  ) {
    return async (key: Key): Promise<Result | null> => {
      if (!isKey(key)) {
        return null;
      }
      const { rows } = await pool.query<Row>(statement, [key]);
      return rows[0] === undefined ? null : toResult(rows[0]);
    };
  }

  return {
    accountByEmail: lookup(
      'select * from public.account_by_email($1::text)',
      isText,
      accountLookupOf,
    ),
    sessionByTokenHash: lookup(
      'select * from public.session_by_token_hash($1::bytea)',
      isBytes,
      sessionLookupOf,
    ),
    invitationByTokenHash: lookup(
      'select * from public.invitation_by_token_hash($1::bytea)',
      isBytes,
      invitationLookupOf,
    ),
    passwordResetByTokenHash: lookup(
      'select * from public.password_reset_by_token_hash($1::bytea)',
      isBytes,
      timedLinkLookupOf,
    ),
    secondStepLinkByTokenHash: lookup(
      'select * from public.second_step_link_by_token_hash($1::bytea)',
      isBytes,
      timedLinkLookupOf,
    ),
  };
}
