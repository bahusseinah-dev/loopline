import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { endSession, isUnauthenticated } from './session.ts';

/** The store of everything the app loads. It notices when any request says the session is over. */
export function createQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (isUnauthenticated(error)) endSession(queryClient);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _result, mutation) => {
        // A forgotten one was sent in an earlier session. It says nothing about the one now.
        const known = queryClient.getMutationCache().getAll();
        const isForgotten = !known.some((one) => one === mutation);
        if (isUnauthenticated(error) && !isForgotten) endSession(queryClient);
      },
    }),
    defaultOptions: {
      queries: {
        // Asking again cannot help without a session, and would only delay the sign-in page.
        // For other errors: 3 more times, the default of React Query.
        retry: (failures, error) => !isUnauthenticated(error) && failures < 3,
      },
    },
  });
  return queryClient;
}
