import type { CompanyResponse } from '@loopline/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button.tsx';
import { companyPath } from '@/features/accounts/first-page.ts';

/**
 * The top of the members and of the invitations. The two tabs are links to two addresses, and only
 * for people who may invite. They stay in place while a list is loading.
 */
export function MembersFrame(props: {
  company: CompanyResponse;
  /** Above the title. */
  notice?: ReactNode;
  children: ReactNode;
}) {
  const { company, notice, children } = props;
  const { t } = useTranslation('companies');
  const { pathname } = useLocation();
  const tabs = [
    { to: companyPath(company.id, '/members'), text: t('members.title') },
    { to: companyPath(company.id, '/members/invitations'), text: t('invitations.title') },
  ];

  return (
    <div className="mx-auto max-w-218 pt-4">
      {notice}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-semibold">{t('members.title')}</h1>
        {company.canInvite && (
          <Button size="lg" asChild>
            <Link to={companyPath(company.id, '/members/invite')}>{t('invite.title')}</Link>
          </Button>
        )}
      </div>
      {company.canInvite && (
        <div className="mt-6 flex gap-6 border-b">
          {tabs.map(({ to, text }) => (
            <Link
              key={to}
              to={to}
              aria-current={to === pathname ? 'page' : undefined}
              className="text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground -mb-px border-b-3 border-transparent pt-1.5 pb-2 leading-6 aria-[current=page]:font-semibold"
            >
              {text}
            </Link>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
