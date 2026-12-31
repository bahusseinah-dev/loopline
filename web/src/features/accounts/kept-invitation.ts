import { z } from 'zod';

const STORAGE_KEY = 'loopline-invitation';

const keptInvitationSchema = z.object({
  /** The secret part of the link in the email. Send it only in the body of a request. */
  token: z.string(),
  /** For the box above the forms. Known after the server read the link. */
  companyName: z.string().optional(),
});

export type KeptInvitation = z.infer<typeof keptInvitationSchema>;

/**
 * The invitation whose link was opened in this tab, until it is answered. It must survive signing
 * up and signing in, also after a reload.
 *
 * In this one place and not in the router's state: older pages in the browser's history keep their
 * own copy of that state, so Back would use the token again after it was removed (D175).
 */
export function readInvitation(): KeptInvitation | undefined {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    return keptInvitationSchema.safeParse(saved).data;
  } catch {
    // The browser refuses the storage. It refuses our cookies too, so nobody can sign in either.
    return undefined;
  }
}

export function keepInvitation(invitation: KeptInvitation): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(invitation));
  } catch {
    // As above.
  }
}

/** Call it as soon as nobody needs the link any more. */
export function forgetInvitation(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // As above.
  }
}
