import type { CompanyResponse } from '@loopline/shared';
import { useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button.tsx';
import { ProfilePage } from '@/features/accounts/profile-page.tsx';
import { LeaveCompany } from './leave-company.tsx';
import { useCompany, useCompanyId } from './use-company.ts';

/** The profile inside a company. Only here somebody can leave it. */
export function CompanyProfilePage() {
  const { data: company } = useCompany(useCompanyId(), { enabled: true });
  // RequireCompany is around this page, so there always is one.
  return company ? (
    <ProfilePage>
      <LeaveSection company={company} />
    </ProfilePage>
  ) : null;
}

function LeaveSection({ company }: { company: CompanyResponse }) {
  const { t } = useTranslation('companies');
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <section aria-labelledby={headingId} className="mt-9 border-t pt-7">
      <h2 id={headingId} className="text-xl leading-7 font-semibold">
        {t('leave.title')}
      </h2>
      <p className="text-muted-foreground mt-1.5 leading-6.5 wrap-anywhere">
        <Trans t={t} i18nKey="leave.text" components={{ company: <bdi>{company.name}</bdi> }} />
      </p>
      <Button
        ref={opener}
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
        className="border-destructive text-destructive hover:text-destructive mt-4 h-11.5 px-5 text-[15px]"
      >
        {t('leave.title')}
      </Button>
      <LeaveCompany
        company={company}
        open={open}
        onOpenChange={setOpen}
        onClosed={() => opener.current?.focus({ preventScroll: true })}
        linkToMembers
      />
    </section>
  );
}
