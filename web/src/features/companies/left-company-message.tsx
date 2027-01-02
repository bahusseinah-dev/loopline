import { useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { SuccessBox } from '@/components/success-box.tsx';
import { useLeftCompany } from './use-leave-company.ts';

/** "You left ...", once, on the page that opens after it (D196). */
export function LeftCompanyMessage() {
  const { t } = useTranslation('companies');
  const left = useLeftCompany();
  const box = useRef<HTMLDivElement>(null);
  // The button that had the focus is gone. A screen reader reads the message because of this.
  useEffect(() => {
    box.current?.focus();
  }, []);
  if (!left) return null;
  return (
    <div ref={box} tabIndex={-1} className="mb-5.5 rounded-md outline-none">
      <SuccessBox>
        <Trans t={t} i18nKey="leave.done" components={{ company: <bdi>{left.name}</bdi> }} />
      </SuccessBox>
    </div>
  );
}
