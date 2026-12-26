import { z } from 'zod';

// What GET /health answers, with 200 when the database works and 503 when it does not.
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  database: z.enum(['ok', 'error']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
