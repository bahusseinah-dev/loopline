import {
  codeSentResponseSchema,
  openSignUpResponseSchema,
  userResponseSchema,
  type OpenSignUpResponse,
} from '@loopline/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { CURRENT_USER_KEY } from './use-current-user.ts';

const OPEN_SIGN_UP_KEY = ['open-sign-up'];
const CODE_KEY = ['sign-up-code'];

/** The requests of the code page. `openSignUp` always holds the newest state of the sending. */
export function useSignUpCode() {
  const queryClient = useQueryClient();

  const openSignUp = useQuery({
    queryKey: OPEN_SIGN_UP_KEY,
    queryFn: ({ signal }) => apiRequest(openSignUpResponseSchema, '/api/auth/sign-up', { signal }),
    retry: false,
    networkMode: 'always',
    // Forget it when the page closes: the next sign-up must not show this email.
    gcTime: 0,
    // An answer that arrives while a code is being sent would show the wrong screen.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  function saveSendingState(state: Omit<OpenSignUpResponse, 'email'>) {
    // This also sets dataUpdatedAt, the time from which the countdown counts.
    queryClient.setQueryData<OpenSignUpResponse>(OPEN_SIGN_UP_KEY, (old) =>
      old === undefined ? undefined : { ...old, ...state },
    );
  }

  const verify = useMutation({
    mutationKey: CODE_KEY,
    mutationFn: (code: string) =>
      apiRequest(userResponseSchema, '/api/auth/sign-up/verify', {
        method: 'POST',
        body: { code },
      }),
    onSuccess: async ({ user }) => {
      // A "who am I?" that was sent before the code would answer "nobody" and overwrite the user.
      await queryClient.cancelQueries({ queryKey: CURRENT_USER_KEY });
      queryClient.setQueryData(CURRENT_USER_KEY, user);
    },
    gcTime: 0,
    networkMode: 'always',
  });

  const resend = useMutation({
    mutationKey: CODE_KEY,
    mutationFn: () =>
      apiRequest(codeSentResponseSchema, '/api/auth/sign-up/resend', { method: 'POST' }),
    onSuccess: ({ resendInSeconds }) => {
      saveSendingState({ resendInSeconds, emailFailed: false });
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) return;
      if (error.code === 'EMAIL_FAILED') {
        saveSendingState({ resendInSeconds: 0, emailFailed: true });
      }
      // A code was sent a moment ago, for example from another tab. The server knows the time.
      if (error.code === 'RESEND_TOO_SOON') {
        saveSendingState({ resendInSeconds: error.retryAfterSeconds ?? 60, emailFailed: false });
      }
    },
    gcTime: 0,
    networkMode: 'always',
  });

  /** Asks React Query itself: two clicks can come before the page is drawn again. */
  const isBusy = () => queryClient.isMutating({ mutationKey: CODE_KEY }) > 0;

  return { openSignUp, verify, resend, isBusy };
}
