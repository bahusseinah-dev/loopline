import type { Locale } from '@loopline/shared';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button.tsx';
import { saveLocale } from '@/i18n/locale.ts';

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const other: Locale = i18n.language === 'ar' ? 'en' : 'ar';

  function switchLanguage() {
    // Saved only on a click: until then we keep following the browser's language.
    saveLocale(other);
    void i18n.changeLanguage(other);
  }

  // Shows the other language in its own script, so someone who cannot read this page still
  // finds it. `lang` makes a screen reader pronounce it correctly.
  return (
    <Button
      variant="outline"
      lang={other}
      onClick={switchLanguage}
      className="h-11 text-[15px] shadow-none"
    >
      {t(`language.${other}`)}
    </Button>
  );
}
