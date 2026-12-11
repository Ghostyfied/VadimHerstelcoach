import type { QueryResultRow } from 'pg';
import { mintOrganisationRef, type OrganisationRef } from './organisation-ref.ts';
import type { AppPool } from './pool.ts';
import type { accounts, sessions } from './schema.ts';

type AccountRow = typeof accounts.$inferSelect;
type SessionRow = typeof sessions.$inferSelect;

export type AccountLookup = {
  readonly organisation: OrganisationRef;
  readonly account: {
    readonly id: string;
    readonly role: AccountRow['role'];
    readonly state: AccountRow['state'];
    readonly passwordHash: string | null;
    readonly secondStepConfirmed: boolean;
    readonly name: string;
    readonly language: AccountRow['language'];
    readonly email: string;
  };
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

/** The account a link belongs to, as every link lookup returns it. */
export type LinkAccount = {
  readonly id: string;
  readonly state: AccountRow['state'];
  readonly role: AccountRow['role'];
  readonly secondStepConfirmed: boolean;
  readonly name: string;
  readonly language: AccountRow['language'];
  readonly email: string;
};

export type InvitationLookup = {
  readonly organisation: OrganisationRef;
  readonly link: {
    readonly id: string;
    readonly expiresAt: Date;
    readonly usedAt: Date | null;
    readonly endedAt: Date | null;
  };
  readonly account: LinkAccount;
};

/** A password-reset or second-step setup link: an invitation's columns and when it was made. */
export type TimedLinkLookup = {
  readonly organisation: OrganisationRef;
  readonly link: InvitationLookup['link'] & { readonly createdAt: Date };
  readonly account: LinkAccount;
};

export type PasswordResetLookup = TimedLinkLookup;
export type SecondStepLinkLookup = TimedLinkLookup;

export type Identity = {
  accountByEmail(email: string): Promise<AccountLookup | null>;
  sessionByTokenHash(tokenHash: Buffer): Promise<SessionLookup | null>;
  invitationByTokenHash(tokenHash: Buffer): Promise<InvitationLookup | null>;
  passwordResetByTokenHash(tokenHash: Buffer): Promise<PasswordResetLookup | null>;
  secondStepLinkByTokenHash(tokenHash: Buffer): Promise<SecondStepLinkLookup | null>;
};

// The rows the database functions return, with the columns each names.
type AccountByEmailRow = {
  organisation_id: string;
  account_id: string;
  role: AccountRow['role'];
  state: AccountRow['state'];
  password_hash: string | null;
  second_step_confirmed: boolean;
  name: string;
  language: AccountRow['language'];
  email: string;
};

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

type LinkByTokenHashRow = {
  organisation_id: string;
  link_id: string;
  expires_at: Date;
  used_at: Date | null;
  ended_at: Date | null;
  account_id: string;
  state: AccountRow['state'];
  role: AccountRow['role'];
  second_step_confirmed: boolean;
  name: string;
  language: AccountRow['language'];
  email: string;
};

type TimedLinkByTokenHashRow = LinkByTokenHashRow & { created_at: Date };

function linkAccountOf(row: LinkByTokenHashRow): LinkAccount {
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

function linkOf(row: LinkByTokenHashRow): InvitationLookup['link'] {
  return { id: row.link_id, expiresAt: row.expires_at, usedAt: row.used_at, endedAt: row.ended_at };
}

function timedLinkOf(row: TimedLinkByTokenHashRow): TimedLinkLookup {
  return {
    organisation: mintOrganisationRef(row.organisation_id),
    link: { ...linkOf(row), createdAt: row.created_at },
    account: linkAccountOf(row),
  };
}

/**
 * The lookups that establish identity before an organisation is known. Each calls one database
 * function on the application pool, outside any organisation, and answers `null` or the one row
 * its exact key finds, with that row's organisation as an `OrganisationRef` for `inOrganisation`.
 * A key of the wrong kind — not a string, or not a `Buffer` — is answered `null` without a query.
 * Nothing is logged, and a database error is passed on as it is.
 */
export function createIdentity(pool: AppPool): Identity {
  async function first<Row extends object>(
    statement: string,
    key: string | Buffer,
  ): Promise<Row | undefined> {
    const { rows } = await pool.query<Row & QueryResultRow>(statement, [key]);
    return rows[0];
  }

  return {
    /**
     * The account whose stored address is exactly `email`. The comparison is plain equality:
     * the caller passes the address in its one stored form (trimmed and lower-cased), and any
     * other spelling finds nothing.
     */
    async accountByEmail(email) {
      if (typeof email !== 'string') {
        return null;
      }
      const row = await first<AccountByEmailRow>(
        'select * from public.account_by_email($1::text)',
        email,
      );
      if (row === undefined) {
        return null;
      }
      return {
        organisation: mintOrganisationRef(row.organisation_id),
        account: {
          id: row.account_id,
          role: row.role,
          state: row.state,
          passwordHash: row.password_hash,
          secondStepConfirmed: row.second_step_confirmed,
          name: row.name,
          language: row.language,
          email: row.email,
        },
      };
    },

    /** The session whose token hash is exactly `tokenHash`, ended or expired or not. */
    async sessionByTokenHash(tokenHash) {
      if (!Buffer.isBuffer(tokenHash)) {
        return null;
      }
      const row = await first<SessionByTokenHashRow>(
        'select * from public.session_by_token_hash($1::bytea)',
        tokenHash,
      );
      if (row === undefined) {
        return null;
      }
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
    },

    /** The invitation whose token hash is exactly `tokenHash`, used, ended or expired or not. */
    async invitationByTokenHash(tokenHash) {
      if (!Buffer.isBuffer(tokenHash)) {
        return null;
      }
      const row = await first<LinkByTokenHashRow>(
        'select * from public.invitation_by_token_hash($1::bytea)',
        tokenHash,
      );
      if (row === undefined) {
        return null;
      }
      return {
        organisation: mintOrganisationRef(row.organisation_id),
        link: linkOf(row),
        account: linkAccountOf(row),
      };
    },

    /** The password-reset link whose token hash is exactly `tokenHash`, in whatever state. */
    async passwordResetByTokenHash(tokenHash) {
      if (!Buffer.isBuffer(tokenHash)) {
        return null;
      }
      const row = await first<TimedLinkByTokenHashRow>(
        'select * from public.password_reset_by_token_hash($1::bytea)',
        tokenHash,
      );
      return row === undefined ? null : timedLinkOf(row);
    },

    /** The second-step setup link whose token hash is exactly `tokenHash`, in whatever state. */
    async secondStepLinkByTokenHash(tokenHash) {
      if (!Buffer.isBuffer(tokenHash)) {
        return null;
      }
      const row = await first<TimedLinkByTokenHashRow>(
        'select * from public.second_step_link_by_token_hash($1::bytea)',
        tokenHash,
      );
      return row === undefined ? null : timedLinkOf(row);
    },
  };
}
