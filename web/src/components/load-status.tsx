import { useTranslation } from 'react-i18next';
import { errorText } from '@/lib/error-text.ts';
import { ErrorBox } from './error-box.tsx';
import { Button } from './ui/button.tsx';

/** In the place of a page that cannot be shown yet: "Loading…", or the error and "Try again". */
export function LoadStatus({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  const { t } = useTranslation('accounts');
  const { t: tCommon } = useTranslation();

  return (
    <>
      <title>{tCommon('appName')}</title>
      {error ? (
        <div className="flex max-w-108 flex-col items-start gap-4">
          <ErrorBox>{errorText(tCommon, error)}</ErrorBox>
          <Button variant="outline" onClick={onRetry}>
            {t('code.tryAgain')}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground">
          {t('code.loading')}
        </p>
      )}
    </>
  );
}
