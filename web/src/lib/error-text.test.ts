import { ERROR_CODES } from '@loopline/shared';
import { describe, expect, it } from 'vitest';
import { createI18n } from '@/i18n/index.ts';
import { ApiError } from './api.ts';
import { errorText } from './error-text.ts';

const i18n = createI18n();
const en = i18n.getFixedT('en');
const ar = i18n.getFixedT('ar');

describe('errorText', () => {
  it.each([
    [1, 'a minute', 'دقيقة'],
    [60, 'a minute', 'دقيقة'],
    [61, '2 minutes', 'دقيقتين'],
    [180, '3 minutes', '3 دقائق'],
    [12 * 60, '12 minutes', '12 دقيقة'],
    [59 * 60, '59 minutes', '59 دقيقة'],
    [59 * 60 + 1, 'an hour', 'ساعة'],
    [3_600, 'an hour', 'ساعة'],
    [3_601, '2 hours', 'ساعتين'],
    [5 * 3_600, '5 hours', '5 ساعات'],
    [23 * 3_600, '23 hours', '23 ساعة'],
  ])('a wait of %i seconds', (retryAfterSeconds, english, arabic) => {
    const error = new ApiError('TOO_MANY_ATTEMPTS', { retryAfterSeconds });
    expect(errorText(en, error)).toBe(`Too many attempts. Try again in ${english}.`);
    expect(errorText(ar, error)).toBe(`محاولات كثيرة. حاول مرة أخرى بعد ${arabic}.`);
  });

  it('has a text for every code, and for an error that is not from the API', () => {
    for (const error of [new Error('bug'), ...ERROR_CODES.map((code) => new ApiError(code))]) {
      for (const t of [en, ar]) expect(errorText(t, error)).toMatch(/^[^{}]+\.$/);
    }
    expect(errorText(ar, new ApiError('INTERNAL'))).toBe('حدث خطأ. حاول مرة أخرى.');
  });
});
