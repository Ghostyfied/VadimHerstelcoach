import { and, eq, isNull, sql } from 'drizzle-orm';
import { isPractitionerScope, type PractitionerScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import { exerciseFavourites, exercises } from '../db/schema.ts';

function practitionerScopeChecked(scope: PractitionerScope): PractitionerScope {
  if (!isPractitionerScope(scope)) {
    throw new Error('Not a practitioner scope.');
  }
  return scope;
}

/**
 * Marks the exercise `exerciseId` a favourite of the scope's practitioner, made at `now`, in the
 * exercise's organisation, while the exercise is not archived; a mark that is there already is kept
 * as it was. Nothing for an exercise the context cannot read. A value that is not a real
 * `PractitionerScope` is refused before any query.
 */
export async function insertFavourite(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  exerciseId: string,
  now: Date,
): Promise<void> {
  const { practitionerId } = practitionerScopeChecked(scope);
  await ctx.tx
    .insert(exerciseFavourites)
    .select(
      ctx.tx
        .select({
          organisationId: exercises.organisationId,
          exerciseId: exercises.id,
          practitionerAccountId: sql<string>`${practitionerId}::uuid`.as('practitioner_account_id'),
          createdAt: sql<Date>`${now.toISOString()}::timestamptz`.as('created_at'),
        })
        .from(exercises)
        .where(and(eq(exercises.id, exerciseId), isNull(exercises.archivedAt))),
    )
    .onConflictDoNothing();
}

/**
 * Removes the scope's practitioner's favourite mark from the exercise `exerciseId`, archived or not;
 * nothing when there is none. A value that is not a real `PractitionerScope` is refused before any
 * query.
 */
export async function deleteFavourite(
  ctx: OrganisationContext,
  scope: PractitionerScope,
  exerciseId: string,
): Promise<void> {
  const { practitionerId } = practitionerScopeChecked(scope);
  await ctx.tx
    .delete(exerciseFavourites)
    .where(
      and(
        eq(exerciseFavourites.exerciseId, exerciseId),
        eq(exerciseFavourites.practitionerAccountId, practitionerId),
      ),
    );
}
