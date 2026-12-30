import { Outlet } from 'react-router';
import { SkipLink } from './skip-link.tsx';
import { TopBar } from './top-bar.tsx';

/** The frame of the pages before sign-in: a card over the loop. */
export function AuthLayout() {
  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <SkipLink />
      {/* Decoration. `slice` fills the whole page and cuts off what does not fit. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1280 800"
        preserveAspectRatio="xMidYMid slice"
        className="text-accent absolute inset-0 -z-10 size-full"
        fill="none"
        stroke="currentColor"
        strokeWidth="40"
      >
        <path d="M-40 770 C260 770 700 760 900 560 C1080 380 960 70 640 70 C320 70 200 380 380 560 C580 760 1020 770 1320 770" />
      </svg>

      <header>
        <TopBar className="px-4 sm:px-8" />
      </header>

      {/* More space below than above: the card is then in the middle of the whole page. */}
      <main
        id="main"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 pt-6 pb-20"
      >
        <div className="bg-background w-full max-w-108 rounded-lg border p-6 sm:p-8">
          {/* React Router puts the current page here. */}
          <Outlet />
        </div>
      </main>
    </div>
  );
}
