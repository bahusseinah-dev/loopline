import { isLocale, type Locale } from '@loopline/shared';

const STORAGE_KEY = 'loopline.locale';

// The saved choice, then the first browser language we support, then English (decision 90).
export function chooseLocale(saved: string | null, browserLanguages: readonly string[]): Locale {
  if (saved !== null && isLocale(saved)) return saved;

  for (const tag of browserLanguages) {
    // 'ar-SY' and 'ar-EG' are both Arabic to us: only the part before the dash matters.
    const language = tag.toLowerCase().split('-')[0] ?? '';
    if (isLocale(language)) return language;
  }
  return 'en';
}

// A browser that blocks storage throws here. The app still works; it only forgets the choice.
export function readSavedLocale(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Nothing to do: see readSavedLocale.
  }
}
