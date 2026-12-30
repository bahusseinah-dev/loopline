import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { CodePage } from './code-page.tsx';

/** For a device that we do not know: the password was correct, and the emailed code is missing. */
export function SignInCodePage() {
  const { t } = useTranslation('accounts');

  return (
    <CodePage
      flow="sign-in"
      title={t('newDevice.title')}
      introKeys={{ sent: 'newDevice.intro', failed: 'newDevice.introFailed' }}
      footer={(back) => (
        <Link
          to="/sign-in"
          replace
          state={back}
          className="text-link font-medium underline underline-offset-4"
        >
          {t('newDevice.goBack')}
        </Link>
      )}
    />
  );
}
