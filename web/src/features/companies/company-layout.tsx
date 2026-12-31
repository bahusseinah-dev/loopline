import { AppFrame } from '@/components/app-frame.tsx';
import { companyPath } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';
import { CompanyMenu, Sidebar } from './sidebar.tsx';
import { useCompany, useCompanyId } from './use-company.ts';

/** The frame of the pages inside a company. RequireCompany decides what is in it. */
export function CompanyLayout() {
  const companyId = useCompanyId();
  const { data: user } = useCurrentUser();
  const { data: company, isLoading } = useCompany(companyId, {
    enabled: user?.profileCompleted === true,
  });

  // Not for somebody who is not a member. The profile is then the one outside a company.
  if (!company && !isLoading) return <AppFrame profilePath="/profile" />;
  return (
    <AppFrame
      profilePath={companyPath(companyId, '/profile')}
      // While loading it is there without a name, so the page does not jump afterwards.
      sidebar={<Sidebar companyId={companyId} company={company ?? undefined} />}
      topBarStart={<CompanyMenu companyId={companyId} company={company ?? undefined} />}
    />
  );
}
