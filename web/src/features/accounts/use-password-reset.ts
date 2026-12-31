import { codeSentResponseSchema, type PasswordResetRequest } from '@loopline/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';

const PASSWORD_RESET_KEY = ['password-reset'];

/** Asks for the email with the code. The answer is the same with and without an account (D153). */
export function usePasswordReset() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: PASSWORD_RESET_KEY,
    mutationFn: (body: PasswordResetRequest) =>
      apiRequest(codeSentResponseSchema, '/api/auth/password-reset', {
        method: 'POST',
        body,
        userId: null,
      }),
    // Forget the email when the page closes, and not five minutes later.
    gcTime: 0,
    // Fail at once without a connection. The default would wait and send the form later.
    networkMode: 'always',
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isSending = () => queryClient.isMutating({ mutationKey: PASSWORD_RESET_KEY }) > 0;

  return { ...mutation, isSending };
}
