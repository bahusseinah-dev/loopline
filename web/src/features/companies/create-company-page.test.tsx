import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestServer, failure, held, offline, openTab } from './company-test-app.tsx';

const CREATE = 'POST /api/companies';
const GENERIC = 'Something went wrong. Try again.';
const CHANGED =
  'Another person signed in on this browser, so the company was not created. You are now signed in as Omar.';

let server: ReturnType<typeof createTestServer>;

beforeEach(() => {
  server = createTestServer();
});

const nameField = () => screen.findByLabelText<HTMLInputElement>('Company name');
const submit = (name = 'Create company') => screen.getByRole('button', { name });

describe('the choice page', () => {
  it.each([
    {
      browser: 'en',
      title: 'How do you want to start?',
      create: /^Create a company/,
      invitation: /^I have an invitation/,
      how: 'Someone in the company sends you the invitation by email. Open the link in it to join.',
      email: 'It must be sent to sara@example.com, the email of this account.',
    },
    {
      browser: 'ar',
      title: 'كيف تريد أن تبدأ؟',
      create: /^أنشئ شركة/,
      invitation: /^لديّ دعوة/,
      how: 'تصلك الدعوة على إيميلك من شخص في الشركة. افتح الرابط الموجود فيها لتنضم.',
      email: 'يجب أن تكون الدعوة مرسلة إلى sara@example.com، وهو إيميل حسابك.',
    },
  ])('explains the invitation in place, and sends nothing ($browser)', async (text) => {
    const { user, router } = openTab('/start', { browser: text.browser });
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(text.title);
    const sentBefore = server.sent.length;
    const button = screen.getByRole('button', { name: text.invitation });
    const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');
    expect([button.getAttribute('aria-expanded'), panel?.hidden]).toEqual(['false', true]);

    button.focus();
    await user.keyboard('{Enter}');
    expect([button.getAttribute('aria-expanded'), panel?.hidden]).toEqual(['true', false]);
    expect(screen.getByText(text.how)).toBeTruthy();
    expect(panel?.textContent).toContain(text.email);
    await user.keyboard('{Enter}');
    expect(panel?.hidden).toBe(true);
    expect(router.state.location.pathname).toBe('/start');
    expect(server.sent).toHaveLength(sentBefore);

    await user.click(screen.getByRole('link', { name: text.create }));
    expect(router.state.location.pathname).toBe('/companies/new');
  });

  it('is not for somebody who has a company', async () => {
    server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    const { router } = openTab('/start');
    await waitFor(() => {
      expect(router.state.location.pathname).not.toBe('/start');
    });
  });

  it.each(['/start', '/companies/new'])('%s sends a visitor to the sign-in page', async (path) => {
    server.signedIn = undefined;
    const { pathIs } = openTab(path);
    await pathIs('/sign-in');
  });
});

describe('creating a company', () => {
  it.each([
    ['en', 'Create a company', 'Company name', 'Create company', 'Enter the company name.', 'Back'],
    ['ar', 'إنشاء شركة', 'اسم الشركة', 'إنشاء الشركة', 'اكتب اسم الشركة.', 'رجوع'],
  ])('has its texts, and needs a name (%s)', async (browser, title, label, button, error, back) => {
    const { user, pathIs } = openTab('/companies/new', { browser });
    const field = await screen.findByLabelText(label);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
    await user.type(field, '   ');
    await user.click(submit(button));
    await screen.findByText(error);
    expect(document.activeElement).toBe(field);
    expect(server.requests(CREATE)).toEqual([]);
    await user.click(screen.getByRole('link', { name: back }));
    await pathIs('/start');
  });

  it('says when the name is too long', async () => {
    const { user } = openTab('/companies/new');
    fireEvent.change(await nameField(), { target: { value: 'x'.repeat(101) } });
    await user.click(submit());
    await screen.findByText('Use 100 characters or fewer.');
    expect(server.requests(CREATE)).toEqual([]);
  });

  it('sends the name and whom the page was opened for, and Back does not return', async () => {
    const { user, router } = openTab('/start');
    await user.click(await screen.findByRole('link', { name: /^Create a company/ }));
    await user.type(await nameField(), ' Nasaq Software {Enter}');
    await waitFor(() => {
      expect(router.state.location.pathname).not.toBe('/companies/new');
    });
    expect(server.requests(CREATE)).toEqual([
      {
        request: CREATE,
        userId: server.sara.id,
        companyId: null,
        body: { name: 'Nasaq Software' },
      },
    ]);
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).not.toMatch(/^\/(companies\/new|start)$/);
  });

  it('a double click sends once', async () => {
    openTab('/companies/new');
    fireEvent.change(await nameField(), { target: { value: 'Nasaq' } });
    const { answer, release } = held(offline);
    server.next.set(CREATE, answer);
    // Both before React draws the page again.
    act(() => {
      fireEvent.click(submit());
      fireEvent.click(submit());
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Creating company…' }));
    release();
    await screen.findByRole('alert');
    expect(server.requests(CREATE)).toHaveLength(1);
  });

  it.each([
    ['no connection', offline, GENERIC],
    ['INTERNAL', failure(500, 'INTERNAL'), GENERIC],
    [
      'the limit',
      failure(429, 'TOO_MANY_ATTEMPTS', { retryAfterSeconds: 7_200 }),
      'Too many attempts. Try again in 2 hours.',
    ],
  ])('%s: keeps the name, and trying again works', async (_name, answer, text) => {
    const { user, router } = openTab('/companies/new');
    await user.type(await nameField(), 'Nasaq');
    server.next.set(CREATE, answer);
    await user.click(submit());
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect((await nameField()).value).toBe('Nasaq');
    expect(router.state.location.pathname).toBe('/companies/new');
    await user.click(submit());
    await waitFor(() => {
      expect(server.companyNames()).toEqual(['Nasaq']);
    });
  });

  it("puts the server's error about the name under the name", async () => {
    const { user } = openTab('/companies/new');
    await user.type(await nameField(), 'Nasaq');
    const fields = [{ path: 'name', rule: 'too_big' }];
    server.next.set(CREATE, failure(400, 'VALIDATION', { fields }));
    await user.click(submit());
    await screen.findByText('Use 100 characters or fewer.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('another person signed in from another tab: nothing is created for them', async () => {
    const { user } = openTab('/companies/new');
    await user.type(await nameField(), 'Typed by Sara');
    server.signedIn = server.omar;
    await user.click(submit());
    expect((await screen.findByRole('alert')).textContent).toBe(CHANGED);
    expect((await nameField()).value).toBe('');
    expect(server.companyNames()).toEqual([]);

    // Omar's own form works, and the message is gone.
    await user.type(await nameField(), 'Omar Soft');
    await user.click(submit());
    await waitFor(() => {
      expect(server.companyNames()).toEqual(['Omar Soft']);
    });
    expect(server.requests(CREATE).map(({ userId }) => userId)).toEqual([
      server.sara.id,
      server.omar.id,
    ]);
  });
});
