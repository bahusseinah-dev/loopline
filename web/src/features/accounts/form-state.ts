import { z } from 'zod';

const returnToSchema = z.object({
  /** The address inside the app, as `/companies/<id>/profile`. */
  path: z.string(),
  /** Whose session ended there. Without it, a visitor opened the address: it is for anybody. */
  userId: z.string().optional(),
});

/** The page that somebody wanted to see before they had to sign in. */
export type ReturnTo = z.infer<typeof returnToSchema>;

/**
 * What a form and its code page pass to each other in the router's state. The browser keeps it with
 * the page in its history, so it survives a refresh. Never put the password in it.
 */
const formStateSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  /** The code page found no open attempt, so the form says why the user is back. */
  ended: z.boolean().optional(),
  /** They came from the link of an invitation. The link itself is in `kept-invitation.ts`. */
  invited: z.boolean().optional(),
  /** `firstPageFor` decides whether it is used. Broken, it must not take the email with it. */
  returnTo: returnToSchema.optional().catch(undefined),
});

export type FormState = z.infer<typeof formStateSchema>;

/** The router does not know what is in its state: it can be empty, or from an older version. */
export function readFormState(state: unknown): FormState {
  return formStateSchema.safeParse(state).data ?? {};
}
