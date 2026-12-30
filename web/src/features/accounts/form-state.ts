import { z } from 'zod';

/**
 * What a form and its code page pass to each other in the router's state. The browser keeps it with
 * the page in its history, so it survives a refresh. Never put the password in it.
 */
const formStateSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  /** The code page found no open attempt, so the form says why the user is back. */
  ended: z.boolean().optional(),
});

export type FormState = z.infer<typeof formStateSchema>;

/** The router does not know what is in its state: it can be empty, or from an older version. */
export function readFormState(state: unknown): FormState {
  return formStateSchema.safeParse(state).data ?? {};
}
