import { useTranslation } from 'react-i18next';
import { Link, Outlet } from 'react-router';
import { LanguageSwitch } from './language-switch.tsx';

export function AppLayout() {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Hidden until it gets keyboard focus: lets keyboard users jump over the top bar. */}
      <a
        href="#main"
        className="bg-background sr-only rounded-md focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:px-4 focus:py-2"
      >
        {t('skipToContent')}
      </a>

      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
          <Link to="/" className="rounded-md text-lg font-semibold">
            {t('appName')}
          </Link>
          <LanguageSwitch />
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        {/* React Router puts the current page here. */}
        <Outlet />
      </main>
    </div>
  );
}
