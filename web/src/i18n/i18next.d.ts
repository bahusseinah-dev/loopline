import type { DEFAULT_NAMESPACE, resources } from './resources.ts';

// Tells TypeScript which keys exist, so t('no.such.key') is a type error.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: typeof DEFAULT_NAMESPACE;
    resources: (typeof resources)['en'];
  }
}
