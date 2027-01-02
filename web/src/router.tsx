import type { RouteObject } from 'react-router';
import { AppLayout } from '@/components/app-frame.tsx';
import { AuthLayout } from '@/components/auth-layout.tsx';
import { FirstPageRedirect } from '@/features/accounts/first-page-redirect.tsx';
import { PasswordResetCodePage } from '@/features/accounts/password-reset-code-page.tsx';
import { PasswordResetPage } from '@/features/accounts/password-reset-page.tsx';
import { FirstProfilePage } from '@/features/accounts/profile-page.tsx';
import { RequireUser } from '@/features/accounts/require-user.tsx';
import { SignInCodePage } from '@/features/accounts/sign-in-code-page.tsx';
import { SignInPage } from '@/features/accounts/sign-in-page.tsx';
import { SignUpCodePage } from '@/features/accounts/sign-up-code-page.tsx';
import { SignUpPage } from '@/features/accounts/sign-up-page.tsx';
import { CompanyLayout } from '@/features/companies/company-layout.tsx';
import { CompanyProfilePage } from '@/features/companies/company-profile-page.tsx';
import { CreateCompanyPage } from '@/features/companies/create-company-page.tsx';
import { InvitationLinkPage } from '@/features/companies/invitation-link-page.tsx';
import { InvitationPage } from '@/features/companies/invitation-page.tsx';
import { InvitationsPage } from '@/features/companies/invitations-page.tsx';
import { InvitePage } from '@/features/companies/invite-page.tsx';
import { MembersPage } from '@/features/companies/members-page.tsx';
import { RequireCompany } from '@/features/companies/require-company.tsx';
import { RequireInviter } from '@/features/companies/require-inviter.tsx';
import { StartPage } from '@/features/companies/start-page.tsx';
import { WelcomePage } from '@/features/companies/welcome-page.tsx';
import { NotFoundPage } from '@/features/not-found/not-found-page.tsx';

/**
 * Pages inside a company, under /companies/<id>. Each one works only for an active member, and
 * reads the company with `useCompanyId()`.
 */
export function companyRoutes(pages: RouteObject[]): RouteObject {
  return {
    path: '/companies/:companyId',
    Component: CompanyLayout,
    children: [
      { Component: RequireUser, children: [{ Component: RequireCompany, children: pages }] },
    ],
  };
}

// Never add a page under /api: that prefix belongs to the server (decision 130).
export const routes: RouteObject[] = [
  {
    Component: AuthLayout,
    children: [
      { path: '/sign-up', Component: SignUpPage },
      { path: '/sign-up/code', Component: SignUpCodePage },
      { path: '/sign-in', Component: SignInPage },
      { path: '/sign-in/code', Component: SignInCodePage },
      { path: '/password-reset', Component: PasswordResetPage },
      { path: '/password-reset/code', Component: PasswordResetCodePage },
    ],
  },
  companyRoutes([
    { index: true, Component: WelcomePage },
    { path: 'profile', Component: CompanyProfilePage },
    { path: 'members', Component: MembersPage },
    {
      // No path: only for those who may invite.
      Component: RequireInviter,
      children: [
        { path: 'members/invitations', Component: InvitationsPage },
        { path: 'members/invite', Component: InvitePage },
      ],
    },
  ]),
  {
    // No path: this only wraps every page below in the layout.
    Component: AppLayout,
    children: [
      {
        // No path either: every page in it needs a signed-in user.
        Component: RequireUser,
        children: [
          { path: '/', Component: FirstPageRedirect },
          { path: '/start', Component: StartPage },
          // Not a company with the id "new": React Router prefers the address without a parameter.
          { path: '/companies/new', Component: CreateCompanyPage },
          { path: '/profile', Component: FirstProfilePage },
          { path: '/invitations/:invitationId', Component: InvitationPage },
        ],
      },
      // For the person who was invited, also before they sign in. The company's own list of
      // invitations is a page of the company, under /companies/<id>.
      { path: '/invitations', Component: InvitationLinkPage },
      // Matches any address that no other route matched.
      { path: '*', Component: NotFoundPage },
    ],
  },
];
