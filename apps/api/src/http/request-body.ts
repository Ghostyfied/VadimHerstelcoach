import type { Context } from 'hono';
import type { z } from 'zod';
import { InvalidInputError } from '../errors.ts';

const invalidBody = 'The request body is not valid.';

/**
 * The request's JSON body, parsed with `schema`; `invalid_input` for a body that is not JSON or
 * does not fit the schema. What it held is neither logged nor repeated in the answer.
 */
export async function requestBody<Schema extends z.ZodType>(
  c: Context,
  schema: Schema,
): Promise<z.infer<Schema>> {
  const body: unknown = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new InvalidInputError(invalidBody);
  }
  return parsed.data;
}
