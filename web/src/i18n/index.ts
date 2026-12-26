import { SUPPORTED_LOCALES } from '@loopline/shared';
import { createInstance, type i18n } from 'i18next';
import { chooseLocale, readSavedLocale } from './locale.ts';
import { DEFAULT_NAMESPACE, resources } from './resources.ts';

// Builds a new instance instead of using the global one, so each test starts clean.
export function createI18n(): i18n {
  const instance = createInstance();

  // Fires for the first language and for every switch. Setting dir on <html> flips the page:
  // the browser and Tailwind's logical classes (ms-, text-start) do the rest.
  instance.on('languageChanged', (language) => {
    document.documentElement.lang = language;
    document.documentElement.dir = instance.dir(language);
  });

  // The texts are part of the app, so this finishes before the next line runs.
  void instance.init({
    lng: chooseLocale(readSavedLocale(), navigator.languages),
    fallbackLng: 'en',
    supportedLngs: SUPPORTED_LOCALES,
    resources,
    defaultNS: DEFAULT_NAMESPACE,
    // React already escapes text; escaping twice would show &amp; to the user.
    interpolation: { escapeValue: false },
  });

  return instance;
}
