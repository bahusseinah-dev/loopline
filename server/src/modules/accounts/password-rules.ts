import { readFileSync } from 'node:fs';
import { passwordSchema } from '@loopline/shared';
import { AppError } from '../../errors.ts';

// Read once, when the server starts. Its source and licence are in common-passwords.LICENSE.txt.
const COMMON_PASSWORDS = new Set(
  readFileSync(new URL('./common-passwords.txt', import.meta.url), 'utf8')
    .trimEnd()
    .split('\n'),
);

/** Throws VALIDATION when the password is too short, too long or common. */
export function checkNewPassword(password: string): void {
  const result = passwordSchema.safeParse(password);
  if (!result.success) {
    const rules = result.error.issues.map((issue) => ({ path: 'password', rule: issue.code }));
    throw new AppError('VALIDATION', { fields: rules });
  }
  // The list is in lower case, so 'PassWord' counts as 'password'.
  if (COMMON_PASSWORDS.has(result.data.toLowerCase())) {
    throw new AppError('VALIDATION', { fields: [{ path: 'password', rule: 'too_common' }] });
  }
}
