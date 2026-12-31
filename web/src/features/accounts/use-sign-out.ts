import { signOutResponseSchema, type SignOutResponse } from '@loopline/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { apiRequest } from '@/lib/api.ts';
import type { User } from './first-page.ts';
import { forgetInvitation } from './kept-invitation.ts';
import { tellOtherTabs } from './other-tabs.ts';
import { leaveSession, SIGN_OUT_KEY } from './session.ts';

/**
 * Nothing changes in the app before the server has answered: only it can delete the cookie.
 *
 * With `toAnswerInvitation` somebody signs out only to use the invited email. The invitation is
 * then kept, and its page decides where to go.
 */
export function useSignOut({ toAnswerInvitation = false } = {}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  // The user is only for onSuccess. The server knows them from the cookie.
  const mutation = useMutation<SignOutResponse, Error, User>({
    mutationKey: SIGN_OUT_KEY,
    mutationFn: () =>
      apiRequest(signOutResponseSchema, '/api/auth/sign-out', { method: 'POST', userId: null }),
    onSuccess: async (_answer, user) => {
      tellOtherTabs(user.id);
      // The next person in this tab must not get it.
      if (!toAnswerInvitation) forgetInvitation();
      await leaveSession(queryClient, user.id);
      if (toAnswerInvitation) return;
      // Most pages leave by themselves (RequireUser). The not-found page does not.
      await navigate('/sign-in', { replace: true });
    },
    gcTime: 0,
    // Fail at once without a connection. The default would wait and sign out some time later.
    networkMode: 'always',
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isSending = () => queryClient.isMutating({ mutationKey: SIGN_OUT_KEY }) > 0;

  return { ...mutation, isSending };
}
