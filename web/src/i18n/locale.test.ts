import { describe, expect, it } from 'vitest';
import { chooseLocale } from './locale.ts';

describe('chooseLocale', () => {
  it.each([
    { saved: null, browser: ['ar-SY', 'en-US'], expected: 'ar' },
    { saved: null, browser: ['en-GB', 'ar'], expected: 'en' },
    { saved: null, browser: ['fr-FR', 'AR'], expected: 'ar' },
    { saved: null, browser: ['fr-FR', 'de'], expected: 'en' },
    { saved: null, browser: [], expected: 'en' },
    { saved: 'en', browser: ['ar'], expected: 'en' },
    { saved: 'ar', browser: ['en'], expected: 'ar' },
    { saved: 'broken', browser: ['ar'], expected: 'ar' },
  ])('saved $saved, browser $browser: $expected', ({ saved, browser, expected }) => {
    expect(chooseLocale(saved, browser)).toBe(expected);
  });
});
