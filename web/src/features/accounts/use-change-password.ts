import { userResponseSchema, type ChangePasswordRequest } from '@loopline/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { loadChangedUser } from './use-current-user.ts';

const CHANGE_PASSWORD_KEY = ['change-password'];

/** The answer also brings a new session cookie, which all tabs of the browser share. */
export function useChangePassword() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: CHANGE_PASSWORD_KEY,
    mutationFn: ({ userId, ...body }: ChangePasswordRequest & { userId: string }) =>
      apiRequest(userResponseSchema, '/api/auth/password', { method: 'POST', body, userId }),
    onError: async (error) => {
      if (error instanceof ApiError && error.code === 'USER_CHANGED') {
        await loadChangedUser(queryClient);
      }
    },
    // Forget the passwords when the form closes, and not five minutes later.
    gcTime: 0,
    // Fail at once without a connection. The default would wait and send the form later.
    networkMode: 'always',
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isSending = () => queryClient.isMutating({ mutationKey: CHANGE_PASSWORD_KEY }) > 0;

  return { ...mutation, isSending };
}
