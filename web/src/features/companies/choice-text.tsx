import type { ReactNode } from 'react';

/** A card that leads somewhere, or opens. */
export const CHOICE_CLASSES =
  'flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg p-5 text-start';

export function ChoiceText({ title, hint }: { title: ReactNode; hint: ReactNode }) {
  return (
    <span className="min-w-0 wrap-anywhere">
      <span className="block text-lg/7 font-semibold">{title}</span>
      <span className="text-muted-foreground mt-0.5 block text-[15px]/6">{hint}</span>
    </span>
  );
}
