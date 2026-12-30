import { codeSentResponseSchema, type SignUpRequest } from '@loopline/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';

const SIGN_UP_KEY = ['sign-up'];

export function useSignUp() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: SIGN_UP_KEY,
    mutationFn: (body: SignUpRequest) =>
      apiRequest(codeSentResponseSchema, '/api/auth/sign-up', {
        method: 'POST',
        body,
        userId: null,
      }),
    // React Query remembers what was sent, and here that is a password. Forget it when the page
    // closes, and not five minutes later.
    gcTime: 0,
    // Fail at once without a connection. The default would wait and send the form later.
    networkMode: 'always',
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isSending = () => queryClient.isMutating({ mutationKey: SIGN_UP_KEY }) > 0;

  return { ...mutation, isSending };
}
