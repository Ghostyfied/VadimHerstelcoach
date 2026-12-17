import type { SchemaDocument, SchemaInput, SchemaView } from '@herstelcoach/shared';
import { type ClientTeamScope, isClientTeamScope } from '../access/authorise.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { ConflictError } from '../errors.ts';
import { type ExerciseMeasures, settleLines } from './client-schema.rules.ts';
import { type ExerciseRowFacts, exercisesByIds } from './exercise-reads.data.ts';
import { insertVersion, newestVersion, type StoredVersion } from './schema-versions.data.ts';

function teamScopeChecked(scope: ClientTeamScope): ClientTeamScope {
  if (!isClientTeamScope(scope)) {
    throw new Error('Not a client team scope.');
  }
  return scope;
}

/** The exercise ids the lines of `workouts` name. */
function exerciseIdsOf(workouts: SchemaInput['workouts'] | SchemaDocument['workouts']): string[] {
  return workouts.flatMap((workout) =>
    workout.blocks.flatMap((block) => block.lines.map((line) => line.exerciseId)),
  );
}

/** `version` as the editor reads it, each line's exercise as `exercises` holds it now. */
function viewOf(
  version: StoredVersion | null,
  exercises: ReadonlyMap<string, ExerciseRowFacts>,
): SchemaView {
  if (version === null) {
    return { version: null, workouts: [] };
  }
  const { number, savedBy, savedAt, document } = version;
  return {
    version: {
      number,
      savedBy: { id: savedBy.id, name: savedBy.name },
      savedAt: savedAt.toISOString(),
    },
    workouts: document.workouts.map((workout) => ({
      key: workout.key,
      name: workout.name,
      weekdays: workout.weekdays,
      blocks: workout.blocks.map((block) => ({
        key: block.key,
        name: block.name,
        lines: block.lines.map((line) => {
          const exercise = exercises.get(line.exerciseId);
          // A stored line's exercise was the organisation's when it was saved, and is never deleted.
          if (exercise === undefined) {
            throw new Error('An exercise of a stored schema was not found.');
          }
          return {
            key: line.key,
            exerciseId: line.exerciseId,
            measure: line.measure,
            sets: line.sets,
            amount: line.amount,
            weightKg: line.weightKg,
            exercise: {
              id: exercise.id,
              name: exercise.name,
              archived: exercise.archivedAt !== null,
              measure: exercise.measure,
            },
          };
        }),
      })),
    })),
  };
}

/**
 * The scope's client's newest schema, each line's exercise with its name, archived mark and measure
 * as the library holds them now; no version and no workouts for a client with none. A value that is
 * not a real `ClientTeamScope` is refused before any query.
 */
export async function schemaView(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
): Promise<SchemaView> {
  const newest = await newestVersion(ctx, teamScopeChecked(scope));
  const exercises = await exercisesByIds(ctx, exerciseIdsOf(newest?.document.workouts ?? []));
  return viewOf(newest, exercises);
}

/**
 * Saves `input` as the scope's client's next version, by the scope's practitioner at the clock's
 * time, in the caller's transaction, and answers it as `schemaView` reads it. `ConflictError`
 * unless `input.basedOn` is the newest version's number, or null with none; the lines are settled
 * against the newest version by `settleLines`. `input` has passed `schemaInputSchema`. A value that
 * is not a real `ClientTeamScope` is refused before any query.
 */
export async function saveSchema(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  input: SchemaInput,
  clock: Clock,
): Promise<SchemaView> {
  const checked = teamScopeChecked(scope);
  const newest = await newestVersion(ctx, checked);
  if (input.basedOn !== (newest?.number ?? null)) {
    throw new ConflictError('The save is not based on the newest version.');
  }
  const exercises = await exercisesByIds(ctx, exerciseIdsOf(input.workouts));
  const measures: ExerciseMeasures = new Map(
    [...exercises].map(([id, { measure, archivedAt }]) => [
      id,
      { measure, archived: archivedAt !== null },
    ]),
  );
  const document = settleLines(input, newest?.document ?? null, measures);
  const saved = await insertVersion(ctx, checked, (newest?.number ?? 0) + 1, document, clock.now());
  return viewOf(saved, exercises);
}
