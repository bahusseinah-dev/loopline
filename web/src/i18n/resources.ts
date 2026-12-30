import type { Locale } from '@loopline/shared';
import arAccounts from '@/locales/ar/accounts.json';
import arCommon from '@/locales/ar/common.json';
import arCompanies from '@/locales/ar/companies.json';
import arHome from '@/locales/ar/home.json';
import enAccounts from '@/locales/en/accounts.json';
import enCommon from '@/locales/en/common.json';
import enCompanies from '@/locales/en/companies.json';
import enHome from '@/locales/en/home.json';

// One file per area and language. i18next calls each area a "namespace".
export const resources = {
  ar: { accounts: arAccounts, common: arCommon, companies: arCompanies, home: arHome },
  en: { accounts: enAccounts, common: enCommon, companies: enCompanies, home: enHome },
} satisfies Record<Locale, Record<string, unknown>>;

export const DEFAULT_NAMESPACE = 'common';
