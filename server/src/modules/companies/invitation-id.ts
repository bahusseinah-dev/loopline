import { z } from 'zod';
import { AppError } from '../../errors.ts';

/** The id in the address of a route about one invitation. */
export function invitationId(value: unknown): string {
  // PostgreSQL would fail on text that is not an id.
  const id = z.uuid().safeParse(value);
  if (!id.success) throw new AppError('NOT_FOUND');
  return id.data;
}
