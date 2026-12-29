// `as const` keeps the exact values, so the Locale type below is 'ar' | 'en', not string.
export const SUPPORTED_LOCALES = ['ar', 'en'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export function isLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export * from './errors.ts';
export * from './health.ts';
export * from './passwords.ts';
