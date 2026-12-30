import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { CodePage } from './code-page.tsx';

export function SignUpCodePage() {
  const { t } = useTranslation('accounts');

  return (
    <CodePage
      flow="sign-up"
      title={t('code.title')}
      introKeys={{ sent: 'code.intro', failed: 'code.introFailed' }}
      footer={(back) => (
        <>
          {t('code.wrongEmail')}{' '}
          <Link
            to="/sign-up"
            replace
            state={back}
            className="text-link font-medium underline underline-offset-4"
          >
            {t('code.goBack')}
          </Link>
        </>
      )}
    />
  );
}
