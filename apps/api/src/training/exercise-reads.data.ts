import { inArray } from 'drizzle-orm';
// The one form the database gives an id, an account's or an exercise's alike.
import { isAccountId as isIdInTheDatabasesForm } from '../access/access.rules.ts';
import type { OrganisationContext } from '../db/database.ts';
import { exercises } from '../db/schema.ts';

/** An exercise of the library as stored: what a client's schema shows of it. */
export type ExerciseRowFacts = Pick<
  typeof exercises.$inferSelect,
  | 'id'
  | 'name'
  | 'measure'
  | 'instructions'
  | 'archivedAt'
  | 'videoSite'
  | 'videoRef'
  | 'videoKey'
  | 'videoId'
  | 'videoState'
  | 'videoUploadedAt'
>;

/**
 * The organisation's exercises `ids`, archived or not, by id, with their columns as stored; an id
 * the context reads no exercise of is left out, and so, before any query, is a text that is not an
 * id in the database's form. The ids come from a stored schema document or from the lines of a
 * parsed save; the read is bounded by the organisation's context and returns only the columns of
 * `ExerciseRowFacts`, and what a client sees of a row goes through `exerciseFacts`.
 */
export async function exercisesByIds(
  ctx: OrganisationContext,
  ids: readonly string[],
): Promise<Map<string, ExerciseRowFacts>> {
  const wanted = [...new Set(ids.filter(isIdInTheDatabasesForm))];
  if (wanted.length === 0) {
    return new Map();
  }
  const rows = await ctx.tx
    .select({
      id: exercises.id,
      name: exercises.name,
      measure: exercises.measure,
      instructions: exercises.instructions,
      archivedAt: exercises.archivedAt,
      videoSite: exercises.videoSite,
      videoRef: exercises.videoRef,
      videoKey: exercises.videoKey,
      videoId: exercises.videoId,
      videoState: exercises.videoState,
      videoUploadedAt: exercises.videoUploadedAt,
    })
    .from(exercises)
    .where(inArray(exercises.id, wanted));
  return new Map(rows.map((row) => [row.id, row]));
}
