import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import { Chevron } from '@/components/chevron.tsx';
import { firstPageFor } from '@/features/accounts/first-page.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';

const CHOICE_CLASSES =
  'flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg p-5 text-start';

function ChoiceText({ title, hint }: { title: string; hint: string }) {
  return (
    <span>
      <span className="block text-lg/7 font-semibold">{title}</span>
      <span className="text-muted-foreground mt-0.5 block text-[15px]/6">{hint}</span>
    </span>
  );
}

/** The choice of somebody without a company (UC08). */
export function StartPage() {
  const { t } = useTranslation(['companies', 'common']);
  const { data: user } = useCurrentUser();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  // RequireUser is around this page, so there always is one.
  if (!user) return null;
  if (user.companyId !== null) return <Navigate to={firstPageFor(user)} replace />;

  return (
    <div className="mx-auto max-w-128 pt-4">
      <title>{`${t('start.title')} · ${t('appName', { ns: 'common' })}`}</title>
      <h1 className="text-[28px] leading-9 font-semibold">{t('start.title')}</h1>

      <div className="mt-6 flex flex-col gap-3.5">
        <Link to="/companies/new" className={`${CHOICE_CLASSES} border-primary border`}>
          <ChoiceText title={t('start.create.title')} hint={t('start.create.hint')} />
          <Chevron to="forward" />
        </Link>

        <div className="border-input/70 rounded-lg border">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => {
              setOpen(!open);
            }}
            className={CHOICE_CLASSES}
          >
            <ChoiceText title={t('start.invitation.title')} hint={t('start.invitation.hint')} />
            <Chevron to={open ? 'up' : 'down'} />
          </button>
          {/* Only an explanation: invitations themselves come with S2.2 and S2.3. */}
          <div id={panelId} hidden={!open} className="px-5 pb-5 text-[15px]/6.5">
            <div className="flex flex-col gap-2 border-t pt-4">
              <p>{t('start.invitation.how')}</p>
              <p className="wrap-anywhere">
                <Trans
                  t={t}
                  i18nKey="start.invitation.email"
                  components={{
                    email: (
                      <bdi dir="ltr" className="font-semibold">
                        {user.email}
                      </bdi>
                    ),
                  }}
                />
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
