import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';
import { useServerHealth } from './use-server-health.ts';

const DOT_COLORS = {
  checking: 'bg-neutral-400',
  ok: 'bg-green-600',
  databaseDown: 'bg-amber-500',
  unreachable: 'bg-destructive',
};

function useStatus() {
  const { data, isPending, isError, isFetching, refetch } = useServerHealth();

  let status: keyof typeof DOT_COLORS;
  if (isPending || (isError && isFetching)) status = 'checking';
  else if (isError) status = 'unreachable';
  else status = data.database === 'ok' ? 'ok' : 'databaseDown';

  return { status, refetch };
}

export function ServerStatus() {
  const { t } = useTranslation('home');
  const { status, refetch } = useStatus();

  return (
    <section aria-labelledby="server-status-title" className="mt-8 rounded-md border p-4">
      <h2 id="server-status-title" className="font-semibold">
        {t('serverStatus.title')}
      </h2>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          {/* Decoration only: the text says the same, for anyone who cannot see the colour. */}
          <span aria-hidden="true" className={cn('size-2.5 rounded-full', DOT_COLORS[status])} />
          {/* role="status": a screen reader announces the text when it changes. */}
          <p role="status">{t(`serverStatus.${status}`)}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          {t('serverStatus.checkAgain')}
        </Button>
      </div>
    </section>
  );
}
