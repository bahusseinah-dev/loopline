import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

export function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <>
      <title>{`${t('notFound.title')} · ${t('appName')}`}</title>
      <h1 className="text-2xl font-semibold">{t('notFound.title')}</h1>
      <p className="text-muted-foreground mt-2">{t('notFound.description')}</p>
      <Link to="/" className="mt-6 inline-block rounded-md underline underline-offset-4">
        {t('notFound.backHome')}
      </Link>
    </>
  );
}
