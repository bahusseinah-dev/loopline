import type { z } from 'zod';
import { AppError } from './errors.ts';

/**
 * Checks the shape of a request body and returns the cleaned values. Throws VALIDATION with the
 * name of each wrong field and the rule it broke, never the value.
 */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  // A request without a JSON body has `undefined` here. {} makes the answer name every field.
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const fields = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      rule: issue.code,
    }));
    throw new AppError('VALIDATION', { fields });
  }
  return result.data;
}
