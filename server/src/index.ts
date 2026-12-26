// Placeholder until task 3 adds Express. It proves the server can import from shared,
// both in the type check and when Node runs this file.
import { isLocale, SUPPORTED_LOCALES, type Locale } from '@loopline/shared';

const locales: readonly Locale[] = SUPPORTED_LOCALES;

console.log(`Supported locales: ${locales.join(', ')}`);
console.log(`isLocale('ar'): ${String(isLocale('ar'))}`);
console.log(`isLocale('fr'): ${String(isLocale('fr'))}`);
