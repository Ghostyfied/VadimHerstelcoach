import {
  type ExerciseCreateResponse,
  type ExerciseListResponse,
  type ExerciseResponse,
  exerciseCreateRequestSchema,
  exerciseListQuerySchema,
} from '@herstelcoach/shared';
import type { Context } from 'hono';
import type { Actor } from '../access/actor.ts';
import { authorise } from '../access/authorise.ts';
import { InvalidInputError, NotAllowedError } from '../errors.ts';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import type { ExerciseListQuery, ExerciseRow } from './exercises.data.ts';
import { create, list, open } from './exercises.service.ts';

/**
 * The list's query, parsed with its shared schema; `invalid_input` for one that does not fit it,
 * and for the `favourites` filter, which the list does not offer yet.
 */
function listQuery(c: Context): ExerciseListQuery {
  const parsed = exerciseListQuerySchema.safeParse(c.req.query());
  if (!parsed.success || parsed.data.filter === 'favourites') {
    throw new InvalidInputError('The query is not valid.');
  }
  const { filter, search } = parsed.data;
  return search === undefined ? { filter } : { filter, search };
}

/**
 * Whether the actor may change the exercise: whether `authorise.exerciseChange`, which alone
 * decides it, gives a scope for the row.
 */
function mayChange(actor: Actor, exercise: ExerciseRow): boolean {
  try {
    authorise.exerciseChange(actor, exercise);
    return true;
  } catch (error) {
    if (error instanceof NotAllowedError) {
      return false;
    }
    throw error;
  }
}

/**
 * The exercise library's routes, for a practitioner with a full session, the owner included; a
 * client is not allowed, and the access check comes before the query or the body is read.
 * `GET /exercises?filter=all|mine|archived&search=`: the organisation's exercises of the filter,
 * each with its creator's name, the kind of its video and the caller's own favourite mark.
 * `POST /exercises`: a new exercise of the caller's, with a name, a measure and instructions; 201
 * with its id. A video with it is refused as `invalid_input` for now.
 * `GET /exercises/:exerciseId`: one exercise, archived or not, with the caller's favourite mark and
 * whether the caller may change it. An id of another organisation, and a text that is no id, are
 * `not_found`.
 */
export const exercisesRoutes = defineRoutes()
  .full('GET', '/exercises', async (c, { db }, actor) => {
    const scope = authorise.practitioner(actor);
    const query = listQuery(c);
    const exercises = await db.inOrganisation(actor, (ctx) => list(ctx, scope, query));
    const body: ExerciseListResponse = {
      exercises: exercises.map(
        ({ id, name, measure, creatorName, video, favourite, archived }) => ({
          id,
          name,
          measure,
          creatorName,
          video,
          favourite,
          archived,
        }),
      ),
    };
    return c.json(body);
  })
  .full('POST', '/exercises', async (c, { db, clock }, actor) => {
    const scope = authorise.practitioner(actor);
    const { videoAddress, videoOf, ...input } = await requestBody(c, exerciseCreateRequestSchema);
    if (videoAddress !== undefined || videoOf !== undefined) {
      throw new InvalidInputError('A new exercise takes no video yet.');
    }
    const id = await db.inOrganisation(actor, (ctx) => create(ctx, scope, input, clock));
    const body: ExerciseCreateResponse = { id, videoCopied: false };
    return c.json(body, 201);
  })
  .full('GET', '/exercises/:exerciseId', async (c, { db }, actor) => {
    const scope = authorise.practitioner(actor);
    const exercise = await db.inOrganisation(actor, (ctx) =>
      open(ctx, scope, c.req.param('exerciseId') ?? ''),
    );
    const body: ExerciseResponse = {
      id: exercise.id,
      name: exercise.name,
      measure: exercise.measure,
      instructions: exercise.instructions,
      creatorName: exercise.creatorName,
      createdAt: exercise.createdAt.toISOString(),
      archived: exercise.archivedAt !== null,
      favourite: exercise.favourite,
      canChange: mayChange(actor, exercise),
      video: null,
    };
    return c.json(body);
  });
