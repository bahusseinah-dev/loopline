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
});
