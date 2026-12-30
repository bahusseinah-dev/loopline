import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * The length rules for a new password. Any characters are allowed. One letter can be typed in more
 * than one way, above all in Arabic, so the text is first brought to one form (NFKC) and the
 * length is counted on that. The server also refuses common passwords; that list stays there.
 */
export const passwordSchema = z
  .string()
  .normalize('NFKC')
  .min(PASSWORD_MIN_LENGTH)
  .max(PASSWORD_MAX_LENGTH);
