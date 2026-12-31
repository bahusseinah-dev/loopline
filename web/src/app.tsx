import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { i18n } from 'i18next';
import { useEffect, type ComponentProps } from 'react';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider } from 'react-router/dom';
import { listenForAskAgain, listenToOtherTabs } from './features/accounts/other-tabs.ts';
import { CURRENT_USER_KEY, leaveSession } from './features/accounts/session.ts';

// Takes its parts as props, so tests can pass a fresh set and a router with no real address bar.
export function App(props: {
  i18n: i18n;
  queryClient: QueryClient;
  router: ComponentProps<typeof RouterProvider>['router'];
}) {
  const { queryClient } = props;
  // Here and not in a page: it has to work on every page.
  useEffect(
    () => listenToOtherTabs((userId) => void leaveSession(queryClient, userId)),
    [queryClient],
  );
  useEffect(
    () => listenForAskAgain(() => void queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY })),
    [queryClient],
  );

  return (
    <I18nextProvider i18n={props.i18n}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={props.router} />
      </QueryClientProvider>
    </I18nextProvider>
  );
}
