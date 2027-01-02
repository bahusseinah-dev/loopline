import type { ErrorCode } from '@loopline/shared';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { loadChangedUser } from '@/features/accounts/use-current-user.ts';
import { ApiError } from '@/lib/api.ts';
import { companyKey } from './company-data.ts';

export function hasCode(error: unknown, ...codes: ErrorCode[]): boolean {
  return error instanceof ApiError && codes.includes(error.code);
}

/** After these the page shows something that is not true any more. */
const OLD_LIST: ErrorCode[] = [
  'EMAIL_FAILED',
  'STALE_STATE',
  'ALREADY_GRANTED',
  'LAST_CEO',
  'NOT_FOUND',
  'FORBIDDEN',
];

const CHANGE_KEY = ['change-company'];

/** What every request that changes invitations or members has in common. */
export function useChange<Input extends { userId: string }, Answer>(
  companyId: string,
  send: (input: Input) => Promise<Answer>,
  /** Instead of loading the company again. */
  afterwards?: (input: Input) => Promise<void>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    // One key for all, so that nobody can send again while cancelling, for example.
    mutationKey: CHANGE_KEY,
    mutationFn: send,
    // React Query waits for both of these, so the page shows the new list and the message together.
    onSuccess: (_answer, input) =>
      afterwards ? afterwards(input) : loadAgain(queryClient, companyId),
    onError: async (error) => {
      if (hasCode(error, 'USER_CHANGED')) await loadChangedUser(queryClient);
      // The saved invitation, the new state of a row, or a permission that is gone.
      if (hasCode(error, ...OLD_LIST)) await loadAgain(queryClient, companyId);
    },
    gcTime: 0,
    // Fail at once without a connection. The default would wait and send it some time later.
    networkMode: 'always',
  });
}

/** The list, and what this person may do. A failure is no problem: the old answers stay. */
async function loadAgain(queryClient: QueryClient, companyId: string): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: companyKey(companyId) });
}

/** Asks React Query itself: two clicks can come before the page is drawn again. */
export function useIsChanging(): () => boolean {
  const queryClient = useQueryClient();
  return () => queryClient.isMutating({ mutationKey: CHANGE_KEY }) > 0;
}
