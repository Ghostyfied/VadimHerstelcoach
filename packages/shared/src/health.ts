import { z } from 'zod';

/** The answer of `GET /api/health`, with status 200 or 503. */
export const healthResponseSchema = z.object({
  database: z.enum(['reachable', 'unreachable']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
