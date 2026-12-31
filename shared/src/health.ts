import { z } from 'zod';

// What GET /health answers, with 200 when the database works and 503 when it does not.
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']).meta({
    description: '`ok` when everything works, or `error`.',
    example: 'ok',
  }),
  database: z.enum(['ok', 'error']).meta({
    description: '`ok` when the server can reach its database, or `error`.',
    example: 'ok',
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
