import { describe, expect, it } from 'vitest';
import { firstPageFor, type User } from './first-page.ts';

// Tested alone too: the pages of a company lead to a missing profile by themselves, so a page test
// would not notice that this function forgot it.
describe('firstPageFor', () => {
  const user = { id: 'u1', name: 'Sara', email: 'sara@example.com', locale: 'en' as const };

  it.each([
    { companyId: null, profileCompleted: false, page: '/start' },
    { companyId: null, profileCompleted: true, page: '/start' },
    { companyId: 'c1', profileCompleted: false, page: '/profile' },
    { companyId: 'c1', profileCompleted: true, page: '/companies/c1' },
  ])('$companyId, profile saved: $profileCompleted → $page', ({ page, ...rest }) => {
    const whole: User = { ...user, ...rest };
    expect(firstPageFor(whole)).toBe(page);
  });

  const sara: User = { ...user, companyId: 'c1', profileCompleted: true };

  it.each([
    '/companies/c2',
    '/companies/c1/profile',
    '/companies/c1/tasks?status=open&page=2#comments',
    '/companies/new',
    // Only looks like one of the pages for a visitor.
    '/sign-inside',
    '/password-resets',
  ])('returns to %s', (path) => {
    expect(firstPageFor(sara, { path })).toBe(path);
    expect(firstPageFor(sara, { path, userId: 'u1' })).toBe(path);
    expect(firstPageFor(sara, { path, userId: 'u2' })).toBe('/companies/c1');
    // The missing step still comes first.
    expect(firstPageFor({ ...sara, companyId: null }, { path })).toBe('/start');
    expect(firstPageFor({ ...sara, profileCompleted: false }, { path })).toBe('/profile');
  });

  it.each([
    '',
    'companies/c1',
    'https://example.com/companies/c1',
    'javascript:alert(1)',
    '//example.com',
    '///example.com',
    '/\\example.com',
    '\\\\example.com',
    // A browser leaves out the tab and the line break.
    '/\t/example.com',
    '/\n/example.com',
    ' //example.com',
    // The browser shortens these to //example.com.
    '/..//example.com',
    '/a/..//example.com',
    '//',
    '/',
    '/sign-in',
    '/sign-in/',
    '/Sign-In',
    '/sign-in/code',
    '/sign-in?x=1',
    '/a/../sign-in',
    '/sign-up',
    '/sign-up/code',
    '/password-reset',
    '/password-reset/code',
  ])('does not accept the address %j', (path) => {
    expect(firstPageFor(sara, { path })).toBe('/companies/c1');
  });
});
