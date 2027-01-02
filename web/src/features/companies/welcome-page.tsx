import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { companyPath } from '@/features/accounts/first-page.ts';
import { cn } from '@/lib/utils.ts';
import { CHOICE_CLASSES, ChoiceText } from './choice-text.tsx';
import { LeftCompanyMessage } from './left-company-message.tsx';
import { useCompany, useCompanyId } from './use-company.ts';

/** The first page of a company, until teams and projects exist (D135). */
export function WelcomePage() {
  const { t } = useTranslation(['companies', 'common']);
  const companyId = useCompanyId();
  const { data: company } = useCompany(companyId, { enabled: true });
  // RequireCompany is around this page, so there always is one.
  if (!company) return null;

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${company.name} · ${t('appName', { ns: 'common' })}`}</title>
      <LeftCompanyMessage />
      <h1 className="text-[28px] leading-9 font-semibold wrap-anywhere">
        <Trans
          t={t}
          i18nKey="welcome.title"
          // Its own direction: an Arabic name in an English sentence, or the other way round.
          components={{ company: <bdi>{company.name}</bdi> }}
        />
      </h1>
      <p className="text-muted-foreground mt-1.5 leading-6.5">{t(`welcome.${company.role}`)}</p>
      {company.role === 'ceo' && (
        <Link
          to={companyPath(companyId, '/members/invite')}
          className={cn(CHOICE_CLASSES, 'border-input/70 mt-5.5 border')}
        >
          <ChoiceText title={t('invite.title')} hint={t('welcome.inviteHint')} />
        </Link>
      )}
      <p className="mt-5.5 leading-7">
        <Trans
          t={t}
          i18nKey="welcome.next"
          components={{
            profile: (
              <Link
                to={companyPath(companyId, '/profile')}
                className="text-link rounded-md font-medium underline underline-offset-4"
              />
            ),
          }}
        />
      </p>
    </div>
  );
}
