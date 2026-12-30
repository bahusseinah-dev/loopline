import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isNotAMember, leaveCompany } from '@/features/companies/company-data.ts';
import { endSession, HAD_USER_KEY, isUnauthenticated } from './session.ts';

/**
 * The store of everything the app loads. It notices when any request says that
 * the session is over, or that the user is not a member of the company any more.
 */
export function createQueryClient(): QueryClient {
  function noticeEnd(error: Error): void {
    if (isUnauthenticated(error)) endSession(queryClient);
    if (isNotAMember(error) && error.companyId !== undefined) {
      void leaveCompany(queryClient, error.companyId);
    }
  }

  const queryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        noticeEnd(error);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _result, mutation) => {
        // A forgotten one was sent in an earlier session. It says nothing about the one now.
        const known = queryClient.getMutationCache().getAll();
        const isForgotten = !known.some((one) => one === mutation);
        if (!isForgotten) noticeEnd(error);
      },
    }),
    defaultOptions: {
      queries: {
        // Asking again cannot help without a session or a membership, and would only delay the
        // page that says so.
        // For other errors: 3 more times, the default of React Query.
        retry: (failures, error) =>
          !isUnauthenticated(error) && !isNotAMember(error) && failures < 3,
      },
    },
  });
  // No page reads it all the time, and React Query would forget it after five minutes.
  queryClient.setQueryDefaults(HAD_USER_KEY, { gcTime: Infinity });
  return queryClient;
}
