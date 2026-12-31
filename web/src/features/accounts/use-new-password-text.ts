import { useTranslation } from 'react-i18next';

/**
 * The text under the field of a new password, for the rule that it broke. The rule comes from Zod
 * here, or from the server: only the server knows the common passwords.
 */
export function useNewPasswordText() {
  const { t } = useTranslation('accounts');
  return (rule: string): string => {
    if (rule === 'too_common') return t('errors.passwordCommon');
    return t(rule === 'too_big' ? 'errors.passwordTooLong' : 'errors.passwordTooShort');
  };
}
