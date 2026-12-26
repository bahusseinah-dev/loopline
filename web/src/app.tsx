import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { i18n } from 'i18next';
import type { ComponentProps } from 'react';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider } from 'react-router/dom';

// Takes its parts as props, so tests can pass a fresh set and a router with no real address bar.
export function App(props: {
  i18n: i18n;
  queryClient: QueryClient;
  router: ComponentProps<typeof RouterProvider>['router'];
}) {
  return (
    <I18nextProvider i18n={props.i18n}>
      <QueryClientProvider client={props.queryClient}>
        <RouterProvider router={props.router} />
      </QueryClientProvider>
    </I18nextProvider>
  );
}
