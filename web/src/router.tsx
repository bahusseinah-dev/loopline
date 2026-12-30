import type { RouteObject } from 'react-router';
import { AppLayout } from '@/components/app-layout.tsx';
import { AuthLayout } from '@/components/auth-layout.tsx';
import { ProfilePage } from '@/features/accounts/profile-page.tsx';
import { RequireUser } from '@/features/accounts/require-user.tsx';
import { SignInCodePage } from '@/features/accounts/sign-in-code-page.tsx';
import { SignInPage } from '@/features/accounts/sign-in-page.tsx';
import { SignUpCodePage } from '@/features/accounts/sign-up-code-page.tsx';
import { SignUpPage } from '@/features/accounts/sign-up-page.tsx';
import { CreateCompanyPage } from '@/features/companies/create-company-page.tsx';
import { StartPage } from '@/features/companies/start-page.tsx';
import { HomePage } from '@/features/home/home-page.tsx';
import { NotFoundPage } from '@/features/not-found/not-found-page.tsx';

// Never add a page under /api: that prefix belongs to the server (decision 130).
export const routes: RouteObject[] = [
  {
    Component: AuthLayout,
    children: [
      { path: '/sign-up', Component: SignUpPage },
      { path: '/sign-up/code', Component: SignUpCodePage },
      { path: '/sign-in', Component: SignInPage },
      { path: '/sign-in/code', Component: SignInCodePage },
    ],
  },
  {
    // No path: this only wraps every page below in the layout.
    Component: AppLayout,
    children: [
      {
        // No path either: every page in it needs a signed-in user.
        Component: RequireUser,
        children: [
          { path: '/', Component: HomePage },
          { path: '/start', Component: StartPage },
          { path: '/companies/new', Component: CreateCompanyPage },
          { path: '/profile', Component: ProfilePage },
        ],
      },
      // Matches any address that no other route matched.
      { path: '*', Component: NotFoundPage },
    ],
  },
];
