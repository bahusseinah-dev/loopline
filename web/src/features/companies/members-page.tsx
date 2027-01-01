import type { CompanyResponse } from '@loopline/shared';
import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { LoadStatus } from '@/components/load-status.tsx';
import { FormerMemberTable, MemberTable } from './member-table.tsx';
import { MembersFrame } from './members-frame.tsx';
import { useCompany, useCompanyId } from './use-company.ts';
import { useMembers } from './use-members.ts';

/** Everybody who is or was in the company, for every member (UC11). */
export function MembersPage() {
  const { data: company } = useCompany(useCompanyId(), { enabled: true });
  // RequireCompany is around this page, so there always is one.
  return company ? <Members company={company} /> : null;
}

function Members({ company }: { company: CompanyResponse }) {
  const { t } = useTranslation(['companies', 'common']);
  const { data, error, isFetching, refetch } = useMembers(company.id);
  const titleId = useId();
  const formerId = useId();

  return (
    <MembersFrame company={company}>
      {!company.canInvite && (
        <p className="text-muted-foreground mt-1.5 leading-6.5 wrap-anywhere">
          <Trans
            t={t}
            i18nKey="members.everyone"
            components={{ company: <bdi>{company.name}</bdi> }}
          />
        </p>
      )}
      {data ? (
        <div className="mt-5.5">
          <title>{`${t('members.title')} · ${t('appName', { ns: 'common' })}`}</title>
          {/* The title of the page is above. This one names the table for a screen reader. */}
          <h2 id={titleId} className="sr-only">
            {t('members.title')}
          </h2>
          <MemberTable members={data.active} titleId={titleId} />
          {data.former.length > 0 && (
            <section className="mt-6.5">
              <h2 id={formerId} className="mb-4.5 text-xl/7 font-semibold">
                {t('members.former')}
              </h2>
              <FormerMemberTable members={data.former} titleId={formerId} />
            </section>
          )}
        </div>
      ) : (
        <div className="mt-5.5">
          <LoadStatus error={isFetching ? null : error} onRetry={() => void refetch()} />
        </div>
      )}
    </MembersFrame>
  );
}
