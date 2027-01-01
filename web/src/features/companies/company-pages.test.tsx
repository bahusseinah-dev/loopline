import { useMutation, useQuery } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { companyPath } from '@/features/accounts/first-page.ts';
import { CURRENT_USER_KEY } from '@/features/accounts/session.ts';
import { apiRequest } from '@/lib/api.ts';
import { companyRoutes, routes } from '@/router.tsx';
import { companyInfoKey, companyKey } from './company-data.ts';
import { createTestServer, failure, held, offline, openTab } from './company-test-app.tsx';
import { useCompany, useCompanyId } from './use-company.ts';

const NOT_A_MEMBER = 'You are not a member of this company';
const GENERIC = 'Something went wrong. Try again.';
const COMPANY = 'GET /api/company';

let server: ReturnType<typeof createTestServer>;

beforeEach(() => {
  server = createTestServer();
});

const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const menuButton = () => screen.findByRole('button', { name: 'Open menu' });

describe('the first page', () => {
  it('without a company: the choice page', async () => {
    const { pathIs } = openTab('/');
    await pathIs('/start');
  });

  it('without a saved profile: the profile, for / and for a company page', async () => {
    const nasaq = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    server.sara.profileCompleted = false;
    for (const path of ['/', companyPath(nasaq), companyPath(nasaq, '/profile')]) {
      const { pathIs, view } = openTab(path);
      await pathIs('/profile');
      // Only the top bar around this step.
      await screen.findByRole('button', { name: 'Continue' });
      expect(screen.queryByRole('navigation')).toBeNull();
      view.unmount();
    }
    expect(server.requests(COMPANY)).toEqual([]);
  });

  it('otherwise: the company that the server names', async () => {
    server.addCompany('Old', [[server.sara, 'ceo']]);
    const nasaq = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    const { pathIs, router } = openTab('/');
    await pathIs(companyPath(nasaq));
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('a new user: company, then profile, then welcome', async () => {
    const { user, router, pathIs } = openTab('/');
    await user.click(await screen.findByRole('link', { name: /^Create a company/ }));
    await user.type(await screen.findByLabelText('Company name'), 'Nasaq{Enter}');
    await pathIs('/profile');
    await user.click(await screen.findByRole('checkbox', { name: 'Backend' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await title('Welcome to Nasaq');
    await pathIs(companyPath(server.sara.companyId ?? ''));

    // Steps that are done open the company instead.
    await act(() => router.navigate('/start'));
    await pathIs(companyPath(server.sara.companyId ?? ''));
    await act(() => router.navigate('/profile'));
    await pathIs(companyPath(server.sara.companyId ?? '', '/profile'));
    await screen.findByRole('button', { name: 'Save' });
  });

  it('the profile stays open for somebody who has saved it and has no company', async () => {
    server.sara.profileCompleted = true;
    const { router } = openTab('/profile');
    await screen.findByRole('button', { name: 'Save' });
    expect(router.state.location.pathname).toBe('/profile');
  });
});

describe('the welcome page', () => {
  it.each([
    {
      browser: 'en',
      role: 'ceo' as const,
      heading: 'Welcome to نسق',
      text: 'You are a CEO of this company.',
      profile: 'your profile',
      links: ['Home', 'Members', 'Profile'],
    },
    {
      browser: 'ar',
      role: 'ceo' as const,
      heading: 'أهلًا بك في نسق',
      text: 'أنت مدير تنفيذي في هذه الشركة.',
      profile: 'ملفك الشخصي',
      links: ['الرئيسية', 'الأعضاء', 'الملف الشخصي'],
    },
    {
      browser: 'en',
      role: 'employee' as const,
      heading: 'Welcome to نسق',
      text: 'You are a member of this company.',
      profile: 'your profile',
      links: ['Home', 'Members', 'Profile'],
    },
    {
      browser: 'ar',
      role: 'employee' as const,
      heading: 'أهلًا بك في نسق',
      text: 'أنت عضو في هذه الشركة.',
      profile: 'ملفك الشخصي',
      links: ['الرئيسية', 'الأعضاء', 'الملف الشخصي'],
    },
  ])('for a $role ($browser)', async ({ browser, role, heading, text, profile, links }) => {
    const id = server.addCompany('نسق', [[server.sara, role]]);
    const { user, pathIs } = openTab(companyPath(id), { browser });
    await title(heading);
    expect(screen.getByText(text)).toBeTruthy();
    // "CEO" is only for a CEO.
    expect(/CEO|تنفيذي/.test(document.body.textContent)).toBe(role === 'ceo');

    const nav = within(screen.getByRole('navigation'));
    const all = nav.getAllByRole('link');
    expect(all.map((link) => link.textContent)).toEqual(links);
    const [home, ofProfile] = [all[0], all.at(-1)];
    expect(home?.getAttribute('aria-current')).toBe('page');
    expect(ofProfile?.getAttribute('aria-current')).toBeNull();

    await user.click(screen.getByRole('link', { name: profile }));
    await pathIs(companyPath(id, '/profile'));
    expect(home?.getAttribute('aria-current')).toBeNull();
    expect(ofProfile?.getAttribute('aria-current')).toBe('page');
  });

  it('no connection: an error and "Try again", and nobody is removed', async () => {
    const id = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    server.next.set(COMPANY, offline);
    const { user, router, queryClient } = openTab(companyPath(id));
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await title('Welcome to Nasaq');

    // Later the page stays as it is.
    server.next.set(COMPANY, offline);
    await act(() => queryClient.refetchQueries({ queryKey: companyInfoKey(id) }));
    await title('Welcome to Nasaq');
    expect(router.state.location.pathname).toBe(companyPath(id));
  });
});

describe('somebody who is not a member', () => {
  it.each([
    ['en', NOT_A_MEMBER, 'Go to my home page', 'Welcome to Nasaq'],
    ['ar', 'لست عضوًا في هذه الشركة', 'الانتقال إلى صفحتي الرئيسية', 'أهلًا بك في Nasaq'],
  ])('sees no name and no sidebar, and one button leads home (%s)', async (browser, ...texts) => {
    const [heading, button, welcome] = texts;
    server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    const other = server.addCompany('Secret name', [[server.omar, 'ceo']]);
    const { user, router } = openTab(companyPath(other), { browser });
    await title(heading);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.body.textContent).not.toContain('Secret name');
    // No jump: the address is still the one of the link.
    expect(router.state.location.pathname).toBe(companyPath(other));
    await user.click(screen.getByRole('button', { name: button }));
    await title(welcome);
  });

  it.each(['abc', 'شركة', 'a%20b'])('also for the address /companies/%s', async (id) => {
    server.sara.profileCompleted = true;
    openTab(`/companies/${id}`);
    await title(NOT_A_MEMBER);
    expect(server.requests(COMPANY)).toEqual([]);
  });

  it('an ended membership: the button asks the server first, and there is no loop', async () => {
    const id = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    const { user, queryClient, pathIs } = openTab(companyPath(id));
    await title('Welcome to Nasaq');
    server.endMembership(server.sara, id);
    await act(() => queryClient.refetchQueries({ queryKey: companyInfoKey(id) }));
    await title(NOT_A_MEMBER);

    // The app still remembers Nasaq as the company to open.
    server.next.set('GET /api/auth/me', offline);
    await user.click(screen.getByRole('button', { name: 'Go to my home page' }));
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(screen.getByRole('button', { name: 'Go to my home page' }));
    await pathIs('/start');
  });

  it('another person signs in while a form of the company is open: nothing is saved', async () => {
    const id = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    const { user } = openTab(companyPath(id, '/profile'));
    await user.click(await screen.findByRole('checkbox', { name: 'Mobile' }));
    server.omar.profileCompleted = true;
    server.signedIn = server.omar;
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await title(NOT_A_MEMBER);
    expect(screen.getByRole('alert').textContent).toBe(
      'Another person signed in on this browser, so the last changes were not saved. You are now signed in as Omar.',
    );
    // Also the name in the sidebar is gone.
    expect(document.body.textContent).not.toContain('Nasaq');
  });
});

describe('the menu of a phone', () => {
  it('opens and closes with the keyboard only, and keeps the focus inside', async () => {
    const id = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    const { user, pathIs } = openTab(companyPath(id));
    await title('Welcome to Nasaq');
    const button = await menuButton();
    button.focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('dialog', { name: 'Nasaq' });
    const inside = [
      within(menu).getByRole('button', { name: 'Close menu' }),
      within(menu).getByRole('link', { name: 'Loopline' }),
      within(menu).getByRole('link', { name: 'Home' }),
      within(menu).getByRole('link', { name: 'Members' }),
      within(menu).getByRole('link', { name: 'Profile' }),
    ];
    for (const one of [...inside, inside[0]]) {
      expect(document.activeElement).toBe(one);
      await user.tab();
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);

    await user.keyboard(' ');
    const again = await screen.findByRole('dialog');
    within(again).getByRole('link', { name: 'Profile' }).focus();
    await user.keyboard('{Enter}');
    await pathIs(companyPath(id, '/profile'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes when the screen becomes wide', async () => {
    const id = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    const { user } = openTab(companyPath(id));
    await user.click(await menuButton());
    await screen.findByRole('dialog');
    act(() => {
      window.innerWidth = 600;
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.queryByRole('dialog')).not.toBeNull();
    act(() => {
      window.innerWidth = 1024;
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// No real page inside a company loads or saves its data yet. This one does, as they will.
describe('two companies', () => {
  function NotesPage() {
    const companyId = useCompanyId();
    const { data: company } = useCompany(companyId, { enabled: true });
    const [typed, setTyped] = useState('');
    const notes = useQuery({
      queryKey: companyKey(companyId, 'notes'),
      queryFn: () => apiRequest(z.string(), '/api/notes', { companyId }),
    });
    const save = useMutation({
      mutationFn: () =>
        apiRequest(z.string(), '/api/notes', {
          method: 'POST',
          body: typed,
          userId: server.sara.id,
          companyId,
        }),
    });
    const text = `${company?.name ?? '-'}: ${notes.data ?? '-'}`;
    shown.push(text);
    return (
      <>
        <h1>{text}</h1>
        <input
          aria-label="Note"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
        <button
          type="button"
          onClick={() => {
            save.mutate();
          }}
        >
          Save note
        </button>
      </>
    );
  }

  let shown: string[];
  let savedNotes: { companyId: string | null; body: unknown }[];
  let nasaq: string;
  let other: string;
  const use = [companyRoutes([{ path: 'notes', Component: NotesPage }]), ...routes];
  const openNotes = (id: string) => openTab(`/companies/${id}/notes`, { use });

  beforeEach(() => {
    shown = [];
    savedNotes = [];
    nasaq = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
    other = server.addCompany('Other', [[server.sara, 'employee']]);
    const names = new Map([
      [nasaq, 'Nasaq'],
      [other, 'Other'],
    ]);
    server.extra.set(
      'GET /api/notes',
      ({ companyId }) => `notes of ${names.get(companyId ?? '') ?? '?'}`,
    );
    server.extra.set('POST /api/notes', ({ companyId, body }) => {
      savedNotes.push({ companyId, body });
      return 'saved';
    });
  });

  const mixed = () => shown.filter((text) => text.includes('Nasaq') && text.includes('Other'));

  it('two tabs: each one shows and saves its own, also after changes in the other', async () => {
    const first = openNotes(nasaq);
    const second = openNotes(other);
    const [inFirst, inSecond] = [within(first.view.container), within(second.view.container)];
    await inFirst.findByText('Nasaq: notes of Nasaq');
    await inSecond.findByText('Other: notes of Other');

    await first.user.type(inFirst.getByLabelText('Note'), 'for Nasaq');
    await second.user.type(inSecond.getByLabelText('Note'), 'for Other');
    // The server's company to open is the other one, and coming back to the tab asks again.
    await act(() => first.queryClient.refetchQueries());
    await first.user.click(inFirst.getByRole('button', { name: 'Save note' }));
    await second.user.click(inSecond.getByRole('button', { name: 'Save note' }));
    await waitFor(() => {
      expect(savedNotes).toEqual([
        { companyId: nasaq, body: 'for Nasaq' },
        { companyId: other, body: 'for Other' },
      ]);
    });
    inFirst.getByText('Nasaq: notes of Nasaq');
    expect(first.view.container.textContent).not.toContain('Other');
    expect(second.view.container.textContent).not.toContain('Nasaq');
    expect(mixed()).toEqual([]);

    // Every link of the first tab stays in its company.
    const links = inFirst.getAllByRole('link').map((link) => link.getAttribute('href') ?? '');
    const inside = links.filter((href) => href !== '#main');
    expect(inside.length).toBeGreaterThan(2);
    for (const href of inside) expect(href).toContain(nasaq);
  });

  it('one tab goes from one company to the other: the form and the answers do not move', async () => {
    const { user, router, queryClient } = openNotes(other);
    // Loaded before: only then is there no "Loading…" between the two pages.
    await screen.findByText('Other: notes of Other');
    await act(() => router.navigate(`/companies/${nasaq}/notes`));
    await screen.findByText('Nasaq: notes of Nasaq');
    await user.type(screen.getByLabelText('Note'), 'for Nasaq');
    const late = held(() => Promise.resolve(Response.json('notes of Nasaq, late')));
    server.next.set('GET /api/notes', late.answer);
    act(() => void queryClient.refetchQueries({ queryKey: companyKey(nasaq, 'notes') }));

    await act(() => router.navigate(`/companies/${other}/notes`));
    screen.getByText('Other: notes of Other');
    expect(document.body.textContent).not.toContain('Nasaq');
    expect(screen.getByLabelText<HTMLInputElement>('Note').value).toBe('');
    late.release();
    await waitFor(() => {
      expect(queryClient.getQueryData(companyKey(nasaq, 'notes'))).toBe('notes of Nasaq, late');
    });
    screen.getByText('Other: notes of Other');
    expect(mixed()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => {
      expect(savedNotes).toEqual([{ companyId: other, body: '' }]);
    });
  });

  it.each(['reading', 'writing'])(
    'NOT_A_MEMBER from any request ends one company only: %s',
    async (kind) => {
      const { user, router, queryClient } = openNotes(other);
      await screen.findByText('Other: notes of Other');
      await act(() => router.navigate(`/companies/${nasaq}/notes`));
      await screen.findByText('Nasaq: notes of Nasaq');

      server.endMembership(server.sara, nasaq);
      const before = server.requests('GET /api/notes').length;
      if (kind === 'reading') {
        await act(() => queryClient.refetchQueries({ queryKey: companyKey(nasaq, 'notes') }));
        // At once, and not after three more tries.
        expect(server.requests('GET /api/notes')).toHaveLength(before + 1);
      } else await user.click(screen.getByRole('button', { name: 'Save note' }));

      await title(NOT_A_MEMBER);
      expect(savedNotes).toEqual([]);
      expect(queryClient.getQueryData(companyKey(nasaq, 'notes'))).toBeUndefined();
      expect(queryClient.getQueryData(companyKey(other, 'notes'))).toBe('notes of Other');
      expect(document.body.textContent).not.toContain('Nasaq');
    },
  );

  it('an answer that was on its way does not bring the company back', async () => {
    const { user, queryClient } = openNotes(nasaq);
    await screen.findByText('Nasaq: notes of Nasaq');
    const old = { id: nasaq, name: 'Nasaq', role: 'ceo', canInvite: true };
    const late = held(() => Promise.resolve(Response.json(old)));
    server.next.set(COMPANY, late.answer);
    act(() => void queryClient.refetchQueries({ queryKey: companyInfoKey(nasaq) }));
    server.next.set('POST /api/notes', failure(403, 'NOT_A_MEMBER'));
    await user.click(screen.getByRole('button', { name: 'Save note' }));
    await title(NOT_A_MEMBER);
    await act(async () => {
      late.release();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await title(NOT_A_MEMBER);
  });

  it('another person signs in: nothing of the first one stays, also in the same company', async () => {
    const { queryClient } = openTab(companyPath(nasaq));
    await title('Welcome to Nasaq');
    server.omar.profileCompleted = true;
    server.signedIn = server.omar;
    await act(() => queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY }));
    await title(NOT_A_MEMBER);
    expect(document.body.textContent).not.toContain('Nasaq');
  });
});
