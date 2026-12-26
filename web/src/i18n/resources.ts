import type { Locale } from '@loopline/shared';
import arCommon from '@/locales/ar/common.json';
import arHome from '@/locales/ar/home.json';
import enCommon from '@/locales/en/common.json';
import enHome from '@/locales/en/home.json';

// One file per area and language. i18next calls each area a "namespace".
export const resources = {
  ar: { common: arCommon, home: arHome },
  en: { common: enCommon, home: enHome },
} satisfies Record<Locale, Record<string, unknown>>;

export const DEFAULT_NAMESPACE = 'common';
