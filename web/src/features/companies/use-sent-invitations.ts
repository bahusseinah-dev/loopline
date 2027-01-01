import {
  cancelInvitationResponseSchema,
  invitationResponseSchema,
  sentInvitationsResponseSchema,
  type CompanyResponse,
  type CreateInvitationRequest,
  type ErrorCode,
} from '@loopline/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { loadChangedUser } from '@/features/accounts/use-current-user.ts';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { companyInfoKey, companyKey } from './company-data.ts';

/** The invitations that this person sees: a CEO all of them, somebody else their own. */
export function useSentInvitations({ id: companyId, role }: CompanyResponse) {
  const queryClient = useQueryClient();
  return useQuery({
    // With the role: a CEO who becomes an employee may not see the others any more.
    queryKey: companyKey(companyId, 'invitations', role),
    queryFn: async ({ signal }) => {
      try {
        return await apiRequest(sentInvitationsResponseSchema, '/api/invitations', {
          signal,
          companyId,
        });
      } catch (error) {
        // The permission was taken away. RequireInviter reads this and shows the message.
        if (hasCode(error, 'FORBIDDEN')) {
          await queryClient.invalidateQueries({ queryKey: companyInfoKey(companyId) });
        }
        throw error;
      }
    },
    retry: false,
    networkMode: 'always',
  });
}

export function hasCode(error: unknown, ...codes: ErrorCode[]): boolean {
  return error instanceof ApiError && codes.includes(error.code);
}

const CHANGE_KEY = ['change-invitations'];

/** What the three requests that change something have in common. */
function useChange<Input extends { userId: string }, Answer>(
  companyId: string,
  send: (input: Input) => Promise<Answer>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    // One key for all, so that nobody can send again while cancelling.
    mutationKey: CHANGE_KEY,
    mutationFn: send,
    // React Query waits for both of these, so the page shows the new list and the message together.
    onSuccess: () => loadAgain(queryClient, companyId),
    onError: async (error) => {
      if (hasCode(error, 'USER_CHANGED')) await loadChangedUser(queryClient);
      // The saved invitation, the new state of one, or a permission that is gone.
      if (hasCode(error, 'EMAIL_FAILED', 'STALE_STATE', 'NOT_FOUND', 'FORBIDDEN')) {
        await loadAgain(queryClient, companyId);
      }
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
function useIsChanging(): () => boolean {
  const queryClient = useQueryClient();
  return () => queryClient.isMutating({ mutationKey: CHANGE_KEY }) > 0;
}

export function useSendInvitation(companyId: string) {
  const send = useChange(
    companyId,
    ({ userId, ...body }: CreateInvitationRequest & { userId: string }) =>
      apiRequest(invitationResponseSchema, '/api/invitations', {
        method: 'POST',
        body,
        userId,
        companyId,
      }),
  );
  return { ...send, isSending: useIsChanging() };
}

type Change = { userId: string; invitationId: string };

export function useChangeInvitation(companyId: string) {
  const resend = useChange(companyId, ({ userId, invitationId }: Change) =>
    apiRequest(invitationResponseSchema, `/api/invitations/${invitationId}/resend`, {
      method: 'POST',
      userId,
      companyId,
    }),
  );
  const cancel = useChange(companyId, ({ userId, invitationId }: Change) =>
    apiRequest(cancelInvitationResponseSchema, `/api/invitations/${invitationId}/cancel`, {
      method: 'POST',
      userId,
      companyId,
    }),
  );
  return { resend, cancel, isChanging: useIsChanging() };
}

/** What the form did, for the list that opens after it. */
export type SendResult = { kind: 'sent' | 'sendFailed'; email: string };

// Only in memory, and not in the router's state: that would bring the message back after a reload.
const resultKey = (companyId: string) => companyKey(companyId, 'invitation-result');

export function useKeepSendResult(companyId: string): (result: SendResult) => void {
  const queryClient = useQueryClient();
  return (result) => {
    queryClient.setQueryData(resultKey(companyId), result);
  };
}

/** Only the page that opens next knows it. Whoever opens the list later does not see it. */
export function useKeptSendResult(companyId: string): SendResult | undefined {
  const queryClient = useQueryClient();
  const [result] = useState(() => queryClient.getQueryData<SendResult>(resultKey(companyId)));
  useEffect(() => {
    queryClient.removeQueries({ queryKey: resultKey(companyId) });
  }, [queryClient, companyId]);
  return result;
}
