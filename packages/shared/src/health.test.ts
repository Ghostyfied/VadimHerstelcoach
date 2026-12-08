import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './health.ts';

describe('healthResponseSchema', () => {
  it.each(['reachable', 'unreachable'])('accepts a database that is %s', (database) => {
    expect(healthResponseSchema.parse({ database })).toEqual({ database });
  });

  it.each([
    ['another word for the database', { database: 'up' }],
    ['a database that is not a text', { database: true }],
    ['no database', {}],
    ['an error envelope', { error: { code: 'unexpected', message: 'Something happened.' } }],
  ])('rejects a body with %s', (_name, body) => {
    expect(healthResponseSchema.safeParse(body).success).toBe(false);
  });
});
