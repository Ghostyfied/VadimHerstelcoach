import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { newToken, tokenHash } from '../src/access/tokens.ts';
import { newRecoveryCode, recoveryCodeHash } from '../src/accounts/hashing.ts';
import { hash } from '../src/accounts/passwords.ts';
import { encryptSecret } from '../src/accounts/second-step-secret.ts';
import {
  accounts,
  auditLog,
  exerciseFavourites,
  exercises,
  invitations,
  organisations,
  passwordResets,
  recoveryCodes,
  secondStepLinks,
  sessions,
  teamMemberships,
} from '../src/db/schema.ts';
import { workerOwnerPool } from './databases.ts';
import { LOCAL_SECOND_STEP_KEY, LOCAL_SECOND_STEP_KEY_ID } from './local-settings.ts';

export type Organisation = typeof organisations.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type PasswordReset = typeof passwordResets.$inferSelect;
export type SecondStepLink = typeof secondStepLinks.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type RecoveryCode = typeof recoveryCodes.$inferSelect;
export type TeamMembership = typeof teamMemberships.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;
export type Exercise = typeof exercises.$inferSelect;
export type Favourite = typeof exerciseFavourites.$inferSelect;

/** The owner pool every factory inserts through. */
function factoryPool(): Pool {
  return workerOwnerPool();
}

function factoryDb() {
  return drizzle({ client: factoryPool() });
}

function inserted<T>(rows: T[], what: string): T {
  const [row] = rows;
  if (row === undefined) {
    throw new Error(`The insert returned no ${what}.`);
  }
  return row;
}

/** Inserts an organisation through the owner role and returns the inserted row. */
export async function makeOrganisation(
  fields: Partial<typeof organisations.$inferInsert> = {},
): Promise<Organisation> {
  const rows = await factoryDb()
    .insert(organisations)
    .values({ name: 'Fysiopraktijk Proefstad', ...fields })
    .returning();
  return inserted(rows, 'organisation');
}

/** Two organisations: the one a test works in, and a second whose rows it must leave alone. */
export async function twoOrganisations(): Promise<[Organisation, Organisation]> {
  return [
    await makeOrganisation({ name: 'Praktijk Een' }),
    await makeOrganisation({ name: 'Praktijk Twee' }),
  ];
}

type AccountFields = Partial<Omit<typeof accounts.$inferInsert, 'id' | 'organisationId'>>;

export type AccountOptions = AccountFields & {
  /** Stored as a real hash, made by the server's own `hash`. */
  password?: string;
  /**
   * A confirmed second step. The secret (base32) is encrypted under the local settings' key
   * (`LOCAL_SECOND_STEP_KEY`, id `LOCAL_SECOND_STEP_KEY_ID`), the one the test server runs with.
   */
  secondStep?: { secret: string; confirmedAt: Date; lastStep?: number };
};

let accountsMade = 0;

/**
 * Inserts an account of `organisation` through the owner role: an active client unless told
 * otherwise, a practitioner with the role label `physio` by default.
 */
export async function makeAccount(
  organisation: { readonly id: string },
  options: AccountOptions = {},
): Promise<Account> {
  const { password, secondStep, ...fields } = options;
  accountsMade += 1;
  const id = randomUUID();
  const role = fields.role ?? 'client';
  const values: typeof accounts.$inferInsert = {
    id,
    organisationId: organisation.id,
    email: `account-${accountsMade}-${id.slice(0, 8)}@example.test`,
    name: 'Sam Proef',
    role,
    roleLabel: role === 'practitioner' ? 'physio' : null,
    language: 'nl',
    state: 'active',
    ...fields,
  };
  if (password !== undefined) {
    values.passwordHash = await hash(password);
  }
  if (secondStep !== undefined) {
    values.secondStepSecret = encryptSecret(
      secondStep.secret,
      Buffer.from(LOCAL_SECOND_STEP_KEY, 'base64'),
      id,
    );
    values.secondStepKeyId = LOCAL_SECOND_STEP_KEY_ID;
    values.secondStepConfirmedAt = secondStep.confirmedAt;
    values.secondStepLastCounter = secondStep.lastStep ?? null;
  }
  return inserted(await factoryDb().insert(accounts).values(values).returning(), 'account');
}

type Owner = Pick<Account, 'id' | 'organisationId'>;

type LinkOptions = {
  /** The token's text; a new one unless given. Its SHA-256 is what is stored. */
  token?: string;
  expiresAt: Date;
  usedAt?: Date | null;
  endedAt?: Date | null;
};

function linkValues(account: Owner, token: string) {
  return {
    organisationId: account.organisationId,
    accountId: account.id,
    tokenHash: tokenHash(token),
  };
}

/** Inserts an invitation of `account` and returns it with its token's text. */
export async function makeInvitation(
  account: Owner,
  { token = newToken(), ...times }: LinkOptions,
): Promise<Invitation & { token: string }> {
  const rows = await factoryDb()
    .insert(invitations)
    .values({ ...linkValues(account, token), ...times })
    .returning();
  return { ...inserted(rows, 'invitation'), token };
}

/** Inserts a password-reset link of `account` and returns it with its token's text. */
export async function makePasswordReset(
  account: Owner,
  { token = newToken(), ...times }: LinkOptions & { createdAt: Date },
): Promise<PasswordReset & { token: string }> {
  const rows = await factoryDb()
    .insert(passwordResets)
    .values({ ...linkValues(account, token), ...times })
    .returning();
  return { ...inserted(rows, 'password reset'), token };
}

/** Inserts a second-step setup link of `account` and returns it with its token's text. */
export async function makeSecondStepLink(
  account: Owner,
  { token = newToken(), ...times }: LinkOptions & { createdAt: Date },
): Promise<SecondStepLink & { token: string }> {
  const rows = await factoryDb()
    .insert(secondStepLinks)
    .values({ ...linkValues(account, token), ...times })
    .returning();
  return { ...inserted(rows, 'second-step link'), token };
}

type SessionOptions = {
  token?: string;
  kind?: Session['kind'];
  expiresAt: Date;
  endedAt?: Date | null;
  secondStepAt?: Date | null;
  failedChecks?: number;
};

/** Inserts a session of `account`, `full` unless told otherwise, and returns it with its token's text. */
export async function makeSession(
  account: Owner,
  { token = newToken(), kind = 'full', ...rest }: SessionOptions,
): Promise<Session & { token: string }> {
  const rows = await factoryDb()
    .insert(sessions)
    .values({ ...linkValues(account, token), kind, ...rest })
    .returning();
  return { ...inserted(rows, 'session'), token };
}

/** Inserts a recovery code of `account` and returns it with the code's text. */
export async function makeRecoveryCode(
  account: Owner,
  { code = newRecoveryCode(), usedAt = null }: { code?: string; usedAt?: Date | null } = {},
): Promise<RecoveryCode & { code: string }> {
  const rows = await factoryDb()
    .insert(recoveryCodes)
    .values({
      organisationId: account.organisationId,
      accountId: account.id,
      codeHash: recoveryCodeHash(code),
      usedAt,
    })
    .returning();
  return { ...inserted(rows, 'recovery code'), code };
}

type MembershipOptions = {
  /** A fixed time early in 2026 unless given. */
  startedAt?: Date;
  /** Open unless given; an ended membership is ended by `endedBy`, the practitioner by default. */
  endedAt?: Date | null;
  /** The practitioner unless given. */
  addedBy?: { readonly id: string };
  endedBy?: { readonly id: string };
};

const membershipStart = new Date('2026-01-01T09:00:00.000Z');

/** Inserts `practitioner`'s membership of `client`'s treatment team, open unless told otherwise. */
export async function makeMembership(
  client: Owner,
  practitioner: { readonly id: string },
  { startedAt = membershipStart, endedAt = null, addedBy, endedBy }: MembershipOptions = {},
): Promise<TeamMembership> {
  const rows = await factoryDb()
    .insert(teamMemberships)
    .values({
      organisationId: client.organisationId,
      clientAccountId: client.id,
      practitionerAccountId: practitioner.id,
      startedAt,
      addedBy: (addedBy ?? practitioner).id,
      endedAt,
      endedBy: endedAt === null ? null : (endedBy ?? practitioner).id,
    })
    .returning();
  return inserted(rows, 'team membership');
}

type AuditEntryOptions = Partial<
  Pick<typeof auditLog.$inferInsert, 'action' | 'clientAccountId' | 'subjectAccountId'>
> & {
  /** When the entry was written; a factory reads no clock. */
  createdAt: Date;
};

/** Inserts an audit-log entry of `actor`'s organisation, `team_member_added` unless told otherwise. */
export async function makeAuditEntry(
  actor: Owner,
  { action = 'team_member_added', ...fields }: AuditEntryOptions,
): Promise<AuditEntry> {
  const rows = await factoryDb()
    .insert(auditLog)
    .values({
      organisationId: actor.organisationId,
      actorAccountId: actor.id,
      action,
      ...fields,
    })
    .returning();
  return inserted(rows, 'audit-log entry');
}

type ExerciseFields = Partial<
  Omit<typeof exercises.$inferInsert, 'id' | 'organisationId' | 'createdBy'>
>;

const exerciseCreated = new Date('2026-01-01T09:00:00.000Z');

/**
 * Inserts an exercise made by `creator`, in the creator's organisation: a named exercise counted
 * in repetitions, made at a fixed time early in 2026, with no instructions and no video unless
 * told otherwise.
 */
export async function makeExercise(creator: Owner, fields: ExerciseFields = {}): Promise<Exercise> {
  const rows = await factoryDb()
    .insert(exercises)
    .values({
      organisationId: creator.organisationId,
      createdBy: creator.id,
      name: 'Kniebuiging',
      measure: 'repetitions',
      createdAt: exerciseCreated,
      ...fields,
    })
    .returning();
  return inserted(rows, 'exercise');
}

/** Inserts `practitioner`'s favourite mark on `exercise`, made at a fixed time unless given. */
export async function makeFavourite(
  exercise: Pick<Exercise, 'id' | 'organisationId'>,
  practitioner: { readonly id: string },
  { createdAt = exerciseCreated }: { createdAt?: Date } = {},
): Promise<Favourite> {
  const rows = await factoryDb()
    .insert(exerciseFavourites)
    .values({
      organisationId: exercise.organisationId,
      exerciseId: exercise.id,
      practitionerAccountId: practitioner.id,
      createdAt,
    })
    .returning();
  return inserted(rows, 'favourite');
}
