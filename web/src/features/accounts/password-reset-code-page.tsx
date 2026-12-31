import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { CodePage } from './code-page.tsx';

/** The emailed code and the new password, sent together (D153). */
export function PasswordResetCodePage() {
  const { t } = useTranslation('accounts');

  return (
    <CodePage
      flow="password-reset"
      title={t('passwordReset.codeTitle')}
      introKeys={{ sent: 'passwordReset.codeIntro', failed: 'code.introFailed' }}
      footer={(back) => (
        <>
          {t('code.wrongEmail')}{' '}
          <Link
            to="/password-reset"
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
