import { z } from 'zod';
import { AppError } from '../../errors.ts';

/** The id of a row in the address of a route, such as an invitation or a membership. */
export function rowId(value: unknown): string {
  // PostgreSQL would fail on text that is not an id.
  const id = z.uuid().safeParse(value);
  if (!id.success) throw new AppError('NOT_FOUND');
  return id.data;
}
