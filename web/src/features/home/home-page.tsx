import { useTranslation } from 'react-i18next';
import { ServerStatus } from './server-status.tsx';

export function HomePage() {
  const { t } = useTranslation(['home', 'common']);

  return (
    <>
      <title>{t('appName', { ns: 'common' })}</title>
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="text-muted-foreground mt-2">{t('description')}</p>
      <ServerStatus />
    </>
  );
}
