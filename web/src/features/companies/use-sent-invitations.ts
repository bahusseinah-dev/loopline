import {
  cancelInvitationResponseSchema,
  invitationResponseSchema,
  sentInvitationsResponseSchema,
  type CompanyResponse,
  type CreateInvitationRequest,
} from '@loopline/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api.ts';
import { hasCode, useChange, useIsChanging } from './company-change.ts';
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
