import { signInResponseSchema, type SignInRequest } from '@loopline/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
import { saveCurrentUser } from './use-current-user.ts';

const SIGN_IN_KEY = ['sign-in'];

/** On a known device this also saves the user, so the page then leaves. */
export function useSignIn() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: SIGN_IN_KEY,
    mutationFn: (body: SignInRequest) =>
      apiRequest(signInResponseSchema, '/api/auth/sign-in', { method: 'POST', body, userId: null }),
    onSuccess: async (answer) => {
      if (answer.status === 'signed_in') await saveCurrentUser(queryClient, answer.user);
    },
    // As in sign-up: what was sent is a password, so forget it when the page closes.
    gcTime: 0,
    networkMode: 'always',
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isSending = () => queryClient.isMutating({ mutationKey: SIGN_IN_KEY }) > 0;

  return { ...mutation, isSending };
}
