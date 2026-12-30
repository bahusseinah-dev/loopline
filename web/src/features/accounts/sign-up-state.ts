import { z } from 'zod';

/**
 * What the two sign-up pages pass to each other in the router's state. The browser keeps it with
 * the page in its history, so it survives a refresh. Never put the password in it.
 */
const signUpStateSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  /** The code page found no open sign-up, so the form says why the user is back. */
  ended: z.boolean().optional(),
});

export type SignUpState = z.infer<typeof signUpStateSchema>;

/** The router does not know what is in its state: it can be empty, or from an older version. */
export function readSignUpState(state: unknown): SignUpState {
  return signUpStateSchema.safeParse(state).data ?? {};
}
