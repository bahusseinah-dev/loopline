import { z } from 'zod';
import { ApiError } from '@/lib/api.ts';

/**
 * How an invitation ended for this person. It is in the router's state, in the place of the link:
 * the message is still there after a reload, and nothing is asked again.
 */
const outcomeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['oldLink', 'expired', 'cancelled', 'answered']) }),
  // These two name a company, so they are only for the person who saw them first.
  z.object({ kind: z.literal('declined'), userId: z.string(), companyName: z.string() }),
  z.object({
    kind: z.literal('already'),
    userId: z.string(),
    company: z.object({ id: z.string(), name: z.string() }),
  }),
]);

export type Outcome = z.infer<typeof outcomeSchema>;

const stateSchema = z.object({ outcome: outcomeSchema });

export function readOutcome(state: unknown): Outcome | undefined {
  return stateSchema.safeParse(state).data?.outcome;
}

/** Undefined for an error that says nothing about the invitation, as a lost connection. */
export function outcomeOf(error: Error | null, userId: string | undefined): Outcome | undefined {
  if (!(error instanceof ApiError)) return undefined;
  switch (error.code) {
    case 'NOT_FOUND':
      return { kind: 'oldLink' };
    case 'INVITATION_EXPIRED':
      return { kind: 'expired' };
    case 'INVITATION_CANCELLED':
      return { kind: 'cancelled' };
    case 'INVITATION_ALREADY_ANSWERED':
      return { kind: 'answered' };
    case 'ALREADY_MEMBER':
      return error.company && userId !== undefined
        ? { kind: 'already', userId, company: error.company }
        : undefined;
    default:
      return undefined;
  }
}
