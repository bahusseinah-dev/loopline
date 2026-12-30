import { Outlet } from 'react-router';
import { TopBar } from './top-bar.tsx';

export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b">
        <TopBar className="mx-auto max-w-5xl px-4" />
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        {/* React Router puts the current page here. */}
        <Outlet />
      </main>
    </div>
  );
}
