import { useTranslation } from 'react-i18next';

/** The first thing on a page. The page needs an element with id="main". */
export function SkipLink() {
  const { t } = useTranslation();

  // Hidden until it gets keyboard focus: lets keyboard users jump over the bars.
  return (
    <a
      href="#main"
      className="bg-background sr-only rounded-md focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-10 focus:px-4 focus:py-2"
    >
      {t('skipToContent')}
    </a>
  );
}
