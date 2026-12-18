import { type SchemaDocument, schemaDocumentSchema } from '@herstelcoach/shared';
import { and, desc, eq, gt, type SQL, sql } from 'drizzle-orm';
import {
  type ClientSelfScope,
  type ClientTeamScope,
  isClientSelfScope,
  isClientTeamScope,
} from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { accounts, schemaVersions } from '../db/schema.ts';
import { ConflictError } from '../errors.ts';

/** A version of a client's schema as stored, with who saved it: their account's name as it is now. */
export type StoredVersion = {
  readonly id: string;
  readonly number: number;
  readonly document: SchemaDocument;
  readonly savedBy: { readonly id: string; readonly name: string };
  readonly savedAt: Date;
};

/** A version without its document: what a list of what changed shows. */
export type VersionSummary = Omit<StoredVersion, 'document'>;

/** A version's saver, joined in the same statement: deactivated or not, by the name the account holds. */
const saverJoin = and(
  eq(accounts.organisationId, schemaVersions.organisationId),
  eq(accounts.id, schemaVersions.savedBy),
);

function teamScopeChecked(scope: ClientTeamScope): ClientTeamScope {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  return scope;
}

function selfScopeChecked(scope: ClientSelfScope): ClientSelfScope {
  if (!isClientSelfScope(scope)) {
    throw new Error('Not a client self scope.');
  }
  return scope;
}

/** The stored document, parsed; one that does not parse is a fault, never an empty schema. */
function parsedDocument(stored: unknown): SchemaDocument {
  const parsed = schemaDocumentSchema.safeParse(stored);
  if (!parsed.success) {
    throw new Error('A stored schema document does not parse.');
  }
  return parsed.data;
}

/**
 * The client `clientId`'s versions that meet `condition`, the highest number first, each with the
 * name its saver's account holds, deactivated or not, read in the same statement.
 */
async function versionsOf(
  ctx: OrganisationContext,
  clientId: string,
  condition?: SQL,
  limit?: number,
): Promise<StoredVersion[]> {
  const query = ctx.tx
    .select({
      id: schemaVersions.id,
      number: schemaVersions.number,
      document: schemaVersions.document,
      saverId: schemaVersions.savedBy,
      saverName: accounts.name,
      savedAt: schemaVersions.savedAt,
    })
    .from(schemaVersions)
    .innerJoin(accounts, saverJoin)
    .where(and(eq(schemaVersions.clientAccountId, clientId), condition))
    .orderBy(desc(schemaVersions.number));
  const rows = limit === undefined ? await query : await query.limit(limit);
  return rows.map(({ id, number, document, saverId, saverName, savedAt }) => ({
    id,
    number,
    document: parsedDocument(document),
    savedBy: { id: saverId, name: saverName },
    savedAt,
  }));
}

/**
 * The scope's client's version of the highest number, or null for none. A value that is not a real
 * `ClientTeamScope` or `ClientSelfScope` is refused before any query.
 */
export async function newestVersion(
  ctx: OrganisationContext,
  scope: ClientTeamScope | ClientSelfScope,
): Promise<StoredVersion | null> {
  if (!isClientTeamScope(scope) && !isClientSelfScope(scope)) {
    throw new Error('Not a client team or client self scope.');
  }
  const [newest] = await versionsOf(ctx, scope.clientId, undefined, 1);
  return newest ?? null;
}

/**
 * The scope's client's version `number`, or null for none. A value that is not a real
 * `ClientSelfScope` is refused before any query.
 */
export async function versionByNumber(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  number: number,
): Promise<StoredVersion | null> {
  const { clientId } = selfScopeChecked(scope);
  const [version] = await versionsOf(ctx, clientId, eq(schemaVersions.number, number));
  return version ?? null;
}

/**
 * The scope's client's versions saved strictly after `since`, every one for null, the highest number
 * first, without their documents: what the list of what changed shows, so an old document that does
 * not parse cannot break it. A value that is not a real `ClientSelfScope` is refused before any query.
 */
export async function versionsSavedAfter(
  ctx: OrganisationContext,
  scope: ClientSelfScope,
  since: Date | null,
): Promise<VersionSummary[]> {
  const { clientId } = selfScopeChecked(scope);
  const rows = await ctx.tx
    .select({
      id: schemaVersions.id,
      number: schemaVersions.number,
      saverId: schemaVersions.savedBy,
      saverName: accounts.name,
      savedAt: schemaVersions.savedAt,
    })
    .from(schemaVersions)
    .innerJoin(accounts, saverJoin)
    .where(
      and(
        eq(schemaVersions.clientAccountId, clientId),
        since === null ? undefined : gt(schemaVersions.savedAt, since),
      ),
    )
    .orderBy(desc(schemaVersions.number));
  return rows.map(({ id, number, saverId, saverName, savedAt }) => ({
    id,
    number,
    savedBy: { id: saverId, name: saverName },
    savedAt,
  }));
}

/**
 * Stores `document` as the scope's client's version `number`, saved by the scope's practitioner at
 * `now`, and answers it as read; `ConflictError` when the client has a version of that number. A
 * value that is not a real `ClientTeamScope` is refused before any query.
 */
export async function insertVersion(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  number: number,
  document: SchemaDocument,
  now: Date,
): Promise<StoredVersion> {
  const { clientId, practitionerId } = teamScopeChecked(scope);
  // A version is never changed or removed, so one that would not parse is never stored.
  if (!schemaDocumentSchema.safeParse(document).success) {
    throw new Error('A schema document to store does not parse.');
  }
  const [row] = await ctx.tx
    .insert(schemaVersions)
    .values({
      // The client's own organisation. The context reads no account of another, so a client of
      // another organisation gives none here and the database refuses the row.
      organisationId: sql`(select ${accounts.organisationId} from ${accounts} where ${accounts.id} = ${clientId})`,
      clientAccountId: clientId,
      number,
      document,
      savedBy: practitionerId,
      savedAt: now,
    })
    .onConflictDoNothing({
      target: [
        schemaVersions.organisationId,
        schemaVersions.clientAccountId,
        schemaVersions.number,
      ],
    })
    .returning({ id: schemaVersions.id });
  if (row === undefined) {
    throw new ConflictError('The client has a version of this number.');
  }
  const [inserted] = await versionsOf(ctx, clientId, eq(schemaVersions.id, row.id));
  if (inserted === undefined) {
    throw new Error('The inserted version was not read back.');
  }
  return inserted;
}
