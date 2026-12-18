import { type SchemaView, schemaInputSchema } from '@herstelcoach/shared';
import { authorise } from '../access/authorise.ts';
import { bodyOf } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { saveSchema, schemaView } from './client-schema.service.ts';

/**
 * A client's schema in the editor, for a full session of an active member of the client's team;
 * the client themself is not allowed, and anyone else who may not reach the client is answered
 * `not_found`, a text that is no id included. Each opens the organisation's transaction and asks
 * `authorise.clientAsPractitioner` before it reads or changes anything.
 * `GET /clients/:clientId/schema`: the newest version, each line's exercise as the library holds
 * it now; no version and no workouts for a client with none.
 * `PUT /clients/:clientId/schema`: the whole schema, saved as the next version on the one it is
 * `basedOn`, and answered as `GET` reads it. The body is read first and parsed with the shared
 * `schemaInputSchema`, but a refused caller is answered so whatever it holds.
 */
export const clientSchemaRoutes = defineRoutes()
  .full('GET', '/clients/:clientId/schema', async (c, { db }, actor) => {
    const body: SchemaView = await db.inOrganisation(actor, async (ctx) =>
      schemaView(
        ctx,
        await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? ''),
      ),
    );
    return c.json(body);
  })
  .full('PUT', '/clients/:clientId/schema', async (c, { db, clock }, actor) => {
    const input = await bodyOf(c, schemaInputSchema);
    const body: SchemaView = await db.inOrganisation(actor, async (ctx) => {
      const scope = await authorise.clientAsPractitioner(ctx, actor, c.req.param('clientId') ?? '');
      return saveSchema(ctx, scope, input(), clock);
    });
    return c.json(body);
  });
