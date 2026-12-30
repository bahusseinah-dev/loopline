import { createCompanyResponseSchema, type CreateCompanyRequest } from '@loopline/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { loadChangedUser, updateCurrentUser } from '@/features/accounts/use-current-user.ts';
import { ApiError, apiRequest } from '@/lib/api.ts';

const CREATE_COMPANY_KEY = ['create-company'];

export function useCreateCompany() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: CREATE_COMPANY_KEY,
    mutationFn: ({ userId, ...body }: CreateCompanyRequest & { userId: string }) =>
      apiRequest(createCompanyResponseSchema, '/api/companies', { method: 'POST', body, userId }),
    // React Query waits for both of these, so the button says "Creating…" until they are done.
    onSuccess: ({ user }) => updateCurrentUser(queryClient, user),
    onError: async (error) => {
      if (error instanceof ApiError && error.code === 'USER_CHANGED') {
        await loadChangedUser(queryClient);
      }
    },
    gcTime: 0,
    // Fail at once without a connection. The default would wait and send the form later.
    networkMode: 'always',
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isSending = () => queryClient.isMutating({ mutationKey: CREATE_COMPANY_KEY }) > 0;

  return { ...mutation, isSending };
}
