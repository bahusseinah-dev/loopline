import type { TFunction } from 'i18next';
import { ApiError } from './api.ts';

// Always rounded up, so nobody is told to come back too early.
function waitText(t: TFunction, seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return t('errors.waitMinutes', { count: minutes });
  return t('errors.waitHours', { count: Math.ceil(seconds / 3_600) });
}

/** The text for an error that belongs to no field. Call it while rendering, so it follows a language switch. */
export function errorText(t: TFunction, error: Error): string {
  if (error instanceof ApiError && error.code === 'TOO_MANY_ATTEMPTS') {
    return waitText(t, error.retryAfterSeconds ?? 60);
  }
  return t('errors.generic');
}
