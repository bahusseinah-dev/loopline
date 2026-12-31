import {
  acceptInvitationResponseSchema,
  declineInvitationResponseSchema,
  openInvitationResponseSchema,
  receivedInvitationsResponseSchema,
  type OpenInvitationRequest,
} from '@loopline/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  forgetInvitation,
  keepInvitation,
  readInvitation,
} from '@/features/accounts/kept-invitation.ts';
import { loadChangedUser, updateCurrentUser } from '@/features/accounts/use-current-user.ts';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { companyInfoKey } from './company-data.ts';

const WAITING_KEY = 'received-invitations';
const ANSWER_KEY = ['answer-invitation'];

/** What this link is for the person who is signed in, or for a visitor (`userId` is null). */
export function useOpenedInvitation(token: string, userId: string | null) {
  return useQuery({
    queryKey: ['opened-invitation', token, userId],
    queryFn: async ({ signal }) => {
      const answer = await apiRequest(
        openInvitationResponseSchema,
        '/api/received-invitations/open',
        // In the body, because addresses are written into logs.
        {
          method: 'POST',
          body: { token } satisfies OpenInvitationRequest,
          userId: null,
          signal,
        },
      );
      // For the box above the forms. Not if the link was given up meanwhile.
      if (answer.status === 'sign_in_first' && readInvitation()?.token === token) {
        keepInvitation({ token, companyName: answer.companyName });
      }
      return answer;
    },
    retry: false,
    networkMode: 'always',
    // Ask again whenever the page opens, but not while somebody reads it: accepting checks it all.
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Every invitation to the email of this user that can be answered now. */
export function useReceivedInvitations(userId: string) {
  return useQuery({
    queryKey: [WAITING_KEY, userId],
    queryFn: ({ signal }) =>
      apiRequest(receivedInvitationsResponseSchema, '/api/received-invitations', { signal }),
    retry: false,
    networkMode: 'always',
  });
}

type Answer = { invitationId: string; userId: string };

/** The link and the list both know an invitation that is over now. */
function forgetAnswered(queryClient: QueryClient): void {
  forgetInvitation();
  queryClient.removeQueries({ queryKey: [WAITING_KEY] });
}

export function useAnswerInvitation() {
  const queryClient = useQueryClient();

  const options = {
    // One key for both, so that nobody can accept while declining.
    mutationKey: ANSWER_KEY,
    onError: async (error: Error) => {
      if (error instanceof ApiError && error.code === 'USER_CHANGED') {
        await loadChangedUser(queryClient);
      }
    },
    gcTime: 0,
    // Fail at once without a connection. The default would wait and answer some time later.
    networkMode: 'always' as const,
  };

  const accept = useMutation({
    ...options,
    mutationFn: ({ invitationId, userId }: Answer) =>
      apiRequest(
        acceptInvitationResponseSchema,
        `/api/received-invitations/${invitationId}/accept`,
        { method: 'POST', userId },
      ),
    onSuccess: async ({ user, company }) => {
      forgetAnswered(queryClient);
      // It can still say "not a member", for somebody who opened its address before.
      queryClient.removeQueries({ queryKey: companyInfoKey(company.id) });
      await updateCurrentUser(queryClient, user);
    },
  });

  const decline = useMutation({
    ...options,
    mutationFn: ({ invitationId, userId }: Answer) =>
      apiRequest(
        declineInvitationResponseSchema,
        `/api/received-invitations/${invitationId}/decline`,
        { method: 'POST', userId },
      ),
    onSuccess: () => {
      forgetAnswered(queryClient);
    },
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isAnswering = () => queryClient.isMutating({ mutationKey: ANSWER_KEY }) > 0;

  return { accept, decline, isAnswering };
}
