import { useTranslation } from 'react-i18next';

export function Logo() {
  const { t } = useTranslation();

  return (
    // A logo is a picture: the loop stays before the name on an Arabic page too.
    <span dir="ltr" className="flex items-center gap-2.5 text-xl font-semibold">
      <svg
        aria-hidden="true"
        viewBox="0 0 34 28"
        className="text-primary h-7.5 w-9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      >
        <path d="M2 25 C10 25 18 25 23 19.5 C28 14 25 4 17 4 C9 4 6 14 11 19.5 C16 25 24 25 32 25" />
      </svg>
      {t('appName')}
    </span>
  );
}
