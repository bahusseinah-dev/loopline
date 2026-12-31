import {
  codeSentResponseSchema,
  openCodeResponseSchema,
  userResponseSchema,
  type ConfirmPasswordResetRequest,
  type OpenCodeResponse,
} from '@loopline/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { tellOtherTabsToAskAgain } from './other-tabs.ts';
import { saveCurrentUser } from './use-current-user.ts';

/** What the code is for. Also the last part of its addresses, on the server and in the app. */
export type CodeFlow = 'sign-up' | 'sign-in' | 'password-reset';

/** What the code page sends. Only a password reset has a password. */
export type CodeInput = Pick<ConfirmPasswordResetRequest, 'code'> &
  Partial<Pick<ConfirmPasswordResetRequest, 'password'>>;

/** The requests of a code page. `openCode` always holds the newest state of the sending. */
export function useOpenCode(flow: CodeFlow) {
  const queryClient = useQueryClient();
  const openCodeKey = ['open-code', flow];
  const sendingKey = ['send-code', flow];

  const openCode = useQuery({
    queryKey: openCodeKey,
    queryFn: ({ signal }) => apiRequest(openCodeResponseSchema, `/api/auth/${flow}`, { signal }),
    retry: false,
    networkMode: 'always',
    // Forget it when the page closes: the next attempt must not show this email.
    gcTime: 0,
    // An answer that arrives while a code is being sent would show the wrong screen.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  function saveSendingState(state: Omit<OpenCodeResponse, 'email'>) {
    // This also sets dataUpdatedAt, the time from which the countdown counts.
    queryClient.setQueryData<OpenCodeResponse>(openCodeKey, (old) =>
      old === undefined ? undefined : { ...old, ...state },
    );
  }

  const verify = useMutation({
    mutationKey: sendingKey,
    mutationFn: (body: CodeInput) =>
      apiRequest(userResponseSchema, `/api/auth/${flow}/verify`, {
        method: 'POST',
        body,
        userId: null,
      }),
    onSuccess: async ({ user }) => {
      await saveCurrentUser(queryClient, user);
      // Somebody else may have been signed in here. Their data must not stay in an open tab.
      if (flow === 'password-reset') tellOtherTabsToAskAgain();
    },
    // What was sent can hold a password, so forget it when the page closes.
    gcTime: 0,
    networkMode: 'always',
  });

  const resend = useMutation({
    mutationKey: sendingKey,
    mutationFn: () =>
      apiRequest(codeSentResponseSchema, `/api/auth/${flow}/resend`, {
        method: 'POST',
        userId: null,
      }),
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
  const isBusy = () => queryClient.isMutating({ mutationKey: sendingKey }) > 0;

  return { openCode, verify, resend, isBusy };
}
