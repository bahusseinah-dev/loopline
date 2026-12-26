import type { RouteObject } from 'react-router';
import { AppLayout } from '@/components/app-layout.tsx';
import { HomePage } from '@/features/home/home-page.tsx';
import { NotFoundPage } from '@/features/not-found/not-found-page.tsx';

// Never add a page under /api: that prefix belongs to the server (decision 130).
export const routes: RouteObject[] = [
  {
    // No path: this only wraps every page below in the layout.
    Component: AppLayout,
    children: [
      { path: '/', Component: HomePage },
      // Matches any address that no other route matched.
      { path: '*', Component: NotFoundPage },
    ],
  },
];
