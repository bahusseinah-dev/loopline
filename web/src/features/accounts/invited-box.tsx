import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { InfoIcon } from '@/components/info-icon.tsx';
import type { FormState } from './form-state.ts';
import { readInvitation } from './kept-invitation.ts';

/** Above the fields, for somebody who came from an invitation (D164). */
export function InvitedBox({ entered, form }: { entered: FormState; form: 'signIn' | 'signUp' }) {
  const { t } = useTranslation('accounts');
  const [invitation] = useState(() => (entered.invited === true ? readInvitation() : undefined));
  if (invitation?.companyName === undefined) return null;

  return (
    <div className="border-accent-strong/25 bg-accent text-accent-strong flex gap-2 rounded-md border px-3.75 py-3 text-[15px]/6">
      <InfoIcon className="mt-1" />
      <p className="min-w-0 wrap-anywhere">
        <Trans
          t={t}
          i18nKey={`${form}.invited`}
          components={{ company: <bdi className="font-semibold">{invitation.companyName}</bdi> }}
        />
      </p>
    </div>
  );
}
