import type { Locale } from '@loopline/shared';
import arAccounts from '@/locales/ar/accounts.json';
import arCommon from '@/locales/ar/common.json';
import arCompanies from '@/locales/ar/companies.json';
import enAccounts from '@/locales/en/accounts.json';
import enCommon from '@/locales/en/common.json';
import enCompanies from '@/locales/en/companies.json';

// One file per area and language. i18next calls each area a "namespace".
export const resources = {
  ar: { accounts: arAccounts, common: arCommon, companies: arCompanies },
  en: { accounts: enAccounts, common: enCommon, companies: enCompanies },
} satisfies Record<Locale, Record<string, unknown>>;

export const DEFAULT_NAMESPACE = 'common';
