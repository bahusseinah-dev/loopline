import { profileResponseSchema, type SaveProfileRequest } from '@loopline/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { loadChangedUser, saveCurrentUser, updateCurrentUser } from './use-current-user.ts';

const SAVE_PROFILE_KEY = ['save-profile'];

/** The saved profile of this user, loaded each time the page opens. */
export function useProfile(userId: string) {
  return useQuery({
    queryKey: ['profile', userId],
    queryFn: async ({ client, signal }) => {
      const profile = await apiRequest(profileResponseSchema, '/api/profile', { signal });
      signal.throwIfAborted();
      // Somebody else signed in from another tab, and this is the first request that shows it.
      if (profile.user.id !== userId) await saveCurrentUser(client, profile.user);
      return profile;
    },
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    // The form is filled once. A later answer must not replace what the user is typing.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useSaveProfile() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationKey: SAVE_PROFILE_KEY,
    mutationFn: ({ userId, ...body }: SaveProfileRequest & { userId: string }) =>
      apiRequest(profileResponseSchema, '/api/profile', { method: 'PUT', body, userId }),
    // React Query waits for both of these, so the button says "Saving…" until they are done.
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
  const isSending = () => queryClient.isMutating({ mutationKey: SAVE_PROFILE_KEY }) > 0;

  return { ...mutation, isSending };
}
