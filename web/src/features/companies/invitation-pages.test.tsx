import type { ReceivedInvitation } from '@loopline/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { companyPath } from '@/features/accounts/first-page.ts';
import { readInvitation } from '@/features/accounts/kept-invitation.ts';
import { createTestServer, failure, held, offline, openTab } from './company-test-app.tsx';
import { daysLeft } from './days-left.ts';

const OPEN = 'POST /api/received-invitations/open';
const LIST = 'GET /api/received-invitations';
const GENERIC = 'Something went wrong. Try again.';
const PASSWORD = 'camel under the moon';
const NEW = 'lina@example.com';

let server: ReturnType<typeof createTestServer>;
let nasaq: string;

beforeEach(() => {
  server = createTestServer();
  nasaq = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
  server.signedIn = undefined;
});

type Tab = ReturnType<typeof openTab>;
type Options = Parameters<typeof openTab>[1];

const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.findByLabelText<HTMLInputElement>(name);
const openLink = (token: string, options?: Options) => openTab(`/invitations#${token}`, options);

/** As F5: only the storage of the tab, and the state of this page in the history, are still there. */
function reload(tab: Tab, options?: Options): Tab {
  const { location } = tab.router.state;
  const { pathname, search, hash } = location;
  tab.view.unmount();
  return openTab({ pathname, search, hash, state: location.state as unknown }, options);
}

/** Every address and state that this tab goes through. */
function follow({ router }: Tab): string[] {
  const visited = [JSON.stringify(router.state.location)];
  router.subscribe(({ location }) => visited.push(JSON.stringify(location)));
  return visited;
}

/** The token may be in the body of one request only. */
function expectTokenOnlyInOpen(token: string) {
  const others = server.sent.filter(({ request }) => request !== OPEN);
  expect(JSON.stringify(others)).not.toContain(token);
  expect(server.requests(OPEN).every(({ request }) => !request.includes(token))).toBe(true);
}

async function writeCode(tab: Tab) {
  await tab.user.type(await screen.findByLabelText('Code'), '123456');
  await tab.user.click(button('Confirm'));
}

describe('the link, for a visitor', () => {
  it.each([
    [
      'en',
      NEW,
      '/sign-up',
      'Create your account',
      'Email',
      'You are invited to join Nasaq. Create your account to see it and answer.',
    ],
    [
      'ar',
      NEW,
      '/sign-up',
      'إنشاء حساب',
      'الإيميل',
      'وصلتك دعوة للانضمام إلى Nasaq. أنشئ حسابك لتراها وترد عليها.',
    ],
    [
      'en',
      'omar@example.com',
      '/sign-in',
      'Sign in',
      'Email',
      'You are invited to join Nasaq. Sign in to see it and answer.',
    ],
    [
      'ar',
      'omar@example.com',
      '/sign-in',
      'تسجيل الدخول',
      'الإيميل',
      'وصلتك دعوة للانضمام إلى Nasaq. سجّل الدخول لتراها وترد عليها.',
    ],
  ])('%s, %s: opens %s with the company and the email', async (browser, email, path, ...texts) => {
    const [heading, label, box] = texts;
    const { token } = server.invite(email, nasaq);
    const tab = openLink(token, { browser });
    const visited = follow(tab);
    await tab.pathIs(path);
    await title(heading);
    const boxIsThere = async () => {
      expect(document.querySelector('form')?.textContent).toContain(box);
      expect((await field(label)).value).toBe(email);
    };
    await boxIsThere();
    // Only the address of the email had the token, and no state has it.
    expect(visited.join().replaceAll(`"hash":"#${token}"`, '')).not.toContain(token);
    expect(tab.router.state.historyAction).toBe('REPLACE');
    expectTokenOnlyInOpen(token);

    reload(tab, { browser });
    await title(heading);
    await boxIsThere();
  });

  it('takes the token out of the address before it asks anything about it', async () => {
    const { token } = server.invite(NEW, nasaq);
    const opening = held(failure(500, 'INTERNAL'));
    server.next.set(OPEN, opening.answer);
    const tab = openLink(token);
    await waitFor(() => {
      expect(server.requests(OPEN)).toHaveLength(1);
    });
    expect(tab.router.state.location).toMatchObject({ pathname: '/invitations', hash: '' });
    expect(JSON.stringify(tab.router.state.location)).not.toContain(token);
  });

  it('the address with the token has no place in the history', async () => {
    server.signedIn = server.omar;
    const { token } = server.invite(server.omar.email, nasaq);
    const { router, pathIs } = openTab('/companies/new');
    await title('Create a company');
    await act(() => router.navigate(`/invitations#${token}`));
    await title('Join Nasaq');
    await act(() => router.navigate(-1));
    await pathIs('/companies/new');
  });

  it('also when React runs every effect twice', async () => {
    const { token } = server.invite(NEW, nasaq);
    const { pathIs } = openLink(token, { strict: true });
    await pathIs('/sign-up');
    expect((await field('Email')).value).toBe(NEW);
  });

  it('a second link in the same tab takes the place of the first', async () => {
    const other = server.addCompany('Madar', [[server.sara, 'ceo']]);
    const first = server.invite(NEW, nasaq);
    const second = server.invite(NEW, other);
    const { router, pathIs } = openLink(first.token);
    await pathIs('/sign-up');
    await act(() => router.navigate(`/invitations#${second.token}`));
    await waitFor(() => {
      expect(document.body.textContent).toContain('You are invited to join Madar.');
    });
    expect(document.body.textContent).not.toContain('Nasaq');
  });
});

describe('the invitation is still there', () => {
  it('after signing up, with a reload at every step', async () => {
    const { token } = server.invite(NEW, nasaq);
    let tab = openLink(token);
    await tab.pathIs('/sign-up');
    tab = reload(tab);
    await tab.user.type(await screen.findByLabelText('Name'), 'Lina');
    await tab.user.type(await field('Password'), PASSWORD);
    await tab.user.click(button('Create account'));
    await tab.pathIs('/sign-up/code');
    expect(JSON.stringify(tab.router.state.location.state)).not.toContain(token);
    tab = reload(tab);
    await writeCode(tab);
    await tab.pathIs('/invitations');
    await title('Join Nasaq');
    tab = reload(tab);
    await title('Join Nasaq');
    expectTokenOnlyInOpen(token);

    await tab.user.click(button('Accept'));
    await tab.pathIs('/profile');
    await tab.user.click(await screen.findByRole('checkbox', { name: 'Backend' }));
    await tab.user.click(button('Continue'));
    await title('Welcome to Nasaq');
    expect(screen.getByText('You are a member of this company.')).toBeTruthy();
    expect(tab.router.state.location.pathname).toBe(companyPath(nasaq));
  });

  it('after signing in on a new device, with a reload at every step', async () => {
    server.knownDevice = false;
    const { token } = server.invite(server.omar.email, nasaq, { role: 'ceo' });
    let tab = openLink(token);
    await tab.pathIs('/sign-in');
    tab = reload(tab);
    await tab.user.type(await screen.findByLabelText('Password'), `${PASSWORD}{Enter}`);
    await tab.pathIs('/sign-in/code');
    tab = reload(tab);
    await writeCode(tab);
    await title('Join Nasaq');
    expect(screen.getByText('CEO')).toBeTruthy();
  });

  it('after signing in on a known device, with a company and a saved profile', async () => {
    server.addCompany('Madar', [[server.omar, 'ceo']]);
    const { token } = server.invite(server.omar.email, nasaq);
    const tab = openLink(token);
    await tab.pathIs('/sign-in');
    await tab.user.type(await field('Password'), `${PASSWORD}{Enter}`);
    await title('Join Nasaq');
    await tab.user.click(button('Accept'));
    await title('Welcome to Nasaq');
  });

  it('after a password reset, with a reload at every step', async () => {
    const { token } = server.invite(server.omar.email, nasaq);
    let tab = openLink(token);
    await tab.pathIs('/sign-in');
    await tab.user.click(await screen.findByRole('link', { name: 'Forgot your password?' }));
    await tab.pathIs('/password-reset');
    tab = reload(tab);
    expect((await field('Email')).value).toBe(server.omar.email);
    await tab.user.click(await screen.findByRole('button', { name: 'Send the code' }));
    await tab.pathIs('/password-reset/code');
    tab = reload(tab);
    await tab.user.type(await screen.findByLabelText('New password'), PASSWORD);
    await tab.user.type(await field('Code'), '123456');
    await tab.user.click(
      within(screen.getByRole('main')).getByRole('button', { name: 'Save and sign in' }),
    );
    await title('Join Nasaq');
  });

  it('through every link between the forms, and back from the code page', async () => {
    const { token } = server.invite(NEW, nasaq);
    const { user, pathIs } = openLink(token);
    const press = async (link: string, path: string) => {
      await user.click(await screen.findByRole('link', { name: link }));
      await pathIs(path);
    };
    const boxSays = (text: string) =>
      waitFor(() => {
        expect(document.querySelector('form')?.textContent).toContain(`join Nasaq. ${text}`);
      });
    await pathIs('/sign-up');
    await press('Sign in', '/sign-in');
    await boxSays('Sign in');
    await press('Forgot your password?', '/password-reset');
    await press('Back to sign in', '/sign-in');
    await boxSays('Sign in');
    await press('Create an account', '/sign-up');
    await boxSays('Create');
    await user.type(await field('Name'), 'Lina');
    await user.type(await field('Password'), PASSWORD);
    await user.click(button('Create account'));
    await pathIs('/sign-up/code');
    await screen.findByLabelText('Code');
    await press('Go back and change it', '/sign-up');
    await boxSays('Create');
  });
});

describe('the invitation', () => {
  it.each([
    {
      browser: 'en',
      heading: 'Join نسق',
      sentBy: 'Sent the invitation',
      rows: ['Role', 'Employee', 'Team', 'Platform team', 'Valid', '6 more days'],
      buttons: ['Accept', 'Decline'],
    },
    {
      browser: 'ar',
      heading: 'دعوة للانضمام إلى نسق',
      sentBy: 'من أرسل الدعوة',
      rows: ['الدور', 'موظف', 'الفريق', 'Platform team', 'صالحة', '6 أيام أخرى'],
      buttons: ['قبول الدعوة', 'رفض'],
    },
  ])('shows everything ($browser)', async ({ browser, heading, sentBy, rows, buttons }) => {
    const company = server.addCompany('نسق', [[server.sara, 'ceo']]);
    server.signedIn = server.omar;
    const { token } = server.invite(server.omar.email, company, {
      message: 'Hi Omar,\n<b>welcome</b>',
      teamName: 'Platform team',
    });
    openLink(token, { browser });
    await title(heading);
    const main = screen.getByRole('main');
    expect(main.textContent).toContain('Sara Alahmad');
    expect(main.textContent).toContain(sentBy);
    // As it was written, and never as HTML.
    expect(main.textContent).toContain('Hi Omar,\n<b>welcome</b>');
    expect([...main.querySelectorAll('dt, dd')].map((one) => one.textContent)).toEqual(rows);
    expect(
      within(main)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(buttons);
    await waitFor(() => {
      expect(document.title).toBe('نسق · Loopline');
    });
  });

  it('has no place for a team or a message that is not there', async () => {
    server.signedIn = server.omar;
    openLink(server.invite(server.omar.email, nasaq, { role: 'ceo' }).token);
    await title('Join Nasaq');
    const main = screen.getByRole('main');
    expect([...main.querySelectorAll('dt')].map((one) => one.textContent)).toEqual([
      'Role',
      'Valid',
    ]);
    expect(main.querySelector('[dir="auto"]')).toBeNull();
  });

  it('counts whole days, and never one too many', () => {
    const now = Date.parse('2027-01-01T12:00:00Z');
    expect(daysLeft('2027-01-08T11:59:59Z', now)).toBe(6);
    expect(daysLeft('2027-01-02T12:00:00Z', now)).toBe(1);
    expect(daysLeft('2027-01-02T11:59:59Z', now)).toBe(0);
    expect(daysLeft('2026-12-31T12:00:00Z', now)).toBe(0);
  });

  it('two clicks on Accept: one request, and "Accepting…" until the answer', async () => {
    server.signedIn = server.omar;
    const { id, token } = server.invite(server.omar.email, nasaq);
    const ACCEPT = `POST /api/received-invitations/${id}/accept`;
    const { pathIs } = openLink(token);
    await title('Join Nasaq');
    const answer = held(offline);
    server.next.set(ACCEPT, answer.answer);
    const accept = button('Accept');
    // Both before React draws the page again.
    act(() => {
      accept.click();
      accept.click();
    });
    await screen.findByRole('button', { name: 'Accepting…' });
    fireEvent.click(accept);
    // Nobody can decline meanwhile.
    fireEvent.click(button('Decline'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    answer.release();
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    expect(server.requests(ACCEPT)).toHaveLength(1);
    expect(server.requests(ACCEPT)[0]?.userId).toBe(server.omar.id);

    fireEvent.click(button('Accept'));
    await pathIs('/profile');
    expect(server.requests(ACCEPT)).toHaveLength(2);
  });

  it('the answer of Accept was lost: the next click says "already a member"', async () => {
    server.signedIn = server.omar;
    const { id, token } = server.invite(server.omar.email, nasaq);
    const { user, router } = openLink(token);
    await title('Join Nasaq');
    server.addCompany('Unused', []);
    // Saved on the server, and then the connection was lost.
    const { profileCompleted } = server.omar;
    server.next.set(`POST /api/received-invitations/${id}/accept`, () => {
      const one = server.invitations[0];
      if (one) one.status = 'accepted';
      server.joinCompany(server.omar, nasaq, 'employee');
      server.omar.profileCompleted = profileCompleted;
      return offline();
    });
    await user.click(button('Accept'));
    await screen.findByRole('alert');
    await user.click(button('Accept'));
    await title('You are already a member of Nasaq');
    await user.click(await screen.findByRole('link', { name: 'Open the company' }));
    // The step that is still missing comes first.
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/profile');
    });
  });
});

describe('declining', () => {
  it.each([
    {
      browser: 'en',
      open: 'Decline',
      question: 'Decline the invitation?',
      text: 'Nasaq will see that you declined. To join later, you will need a new invitation.',
      back: 'Go back',
      confirm: 'Decline',
      heading: 'Invitation declined',
      after: 'You will not join Nasaq.',
      home: 'Go to my home page',
    },
    {
      browser: 'ar',
      open: 'رفض',
      question: 'رفض الدعوة؟',
      text: 'سيظهر رفضك في قائمة دعوات Nasaq. وللانضمام لاحقًا ستحتاج إلى دعوة جديدة.',
      back: 'رجوع',
      confirm: 'رفض الدعوة',
      heading: 'تم رفض الدعوة',
      after: 'لن تنضم إلى Nasaq.',
      home: 'الانتقال إلى صفحتي الرئيسية',
    },
  ])('asks first, and then says it ($browser)', async (texts) => {
    server.signedIn = server.omar;
    const { id, token } = server.invite(server.omar.email, nasaq);
    const { user, pathIs } = openLink(token, { browser: texts.browser });
    const opener = await screen.findByRole('button', { name: texts.open });
    opener.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('alertdialog', { name: texts.question });
    expect(dialog.textContent).toContain(texts.text);
    expect(document.activeElement?.textContent).toBe(texts.back);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(opener);

    await user.click(opener);
    await user.click(await screen.findByRole('button', { name: texts.back }));
    expect(server.requests(`POST /api/received-invitations/${id}/decline`)).toHaveLength(0);

    await user.click(opener);
    const again = within(await screen.findByRole('alertdialog'));
    const confirm = again.getByRole('button', { name: texts.confirm });
    act(() => {
      confirm.click();
      confirm.click();
    });
    const heading = await title(texts.heading);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('main').textContent).toContain(texts.after);
    await waitFor(() => {
      expect(document.activeElement).toBe(heading);
    });
    expect(server.requests(`POST /api/received-invitations/${id}/decline`)).toHaveLength(1);
    await user.click(button(texts.home));
    await pathIs('/start');
  });

  it('no connection: the question stays open with an error, and trying again works', async () => {
    server.signedIn = server.omar;
    const { id, token } = server.invite(server.omar.email, nasaq);
    const { user } = openLink(token);
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    server.next.set(`POST /api/received-invitations/${id}/decline`, offline);
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.click(dialog.getByRole('button', { name: 'Decline' }));
    expect((await dialog.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(dialog.getByRole('button', { name: 'Decline' }));
    await title('Invitation declined');
  });

  async function declineAndGoHome() {
    server.signedIn = server.omar;
    const tab = openLink(server.invite(server.omar.email, nasaq).token);
    await tab.user.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await tab.user.click(dialog.getByRole('button', { name: 'Decline' }));
    await title('Invitation declined');
    await tab.user.click(button('Go to my home page'));
    return tab;
  }

  it('without a company, home is the choice page', async () => {
    const { pathIs } = await declineAndGoHome();
    await pathIs('/start');
    await title('How do you want to start?');
  });

  it('without a company, other invitations are shown there first', async () => {
    const madar = server.addCompany('Madar', [[server.sara, 'ceo']]);
    server.invite(server.omar.email, madar);
    const { pathIs } = await declineAndGoHome();
    await pathIs('/start');
    await title('You have an invitation');
    expect(screen.getByRole('main').textContent).toContain('Madar');
    expect(screen.getByRole('main').textContent).not.toContain('Nasaq');
  });

  it('with another company, home is that company', async () => {
    const madar = server.addCompany('Madar', [[server.omar, 'employee']]);
    const { pathIs } = await declineAndGoHome();
    await pathIs(companyPath(madar));
    await title('Welcome to Madar');
  });

  it('with another company and no saved profile, the profile comes first', async () => {
    const madar = server.addCompany('Madar', [[server.omar, 'employee']]);
    server.omar.profileCompleted = false;
    const { user, pathIs } = await declineAndGoHome();
    await pathIs('/profile');
    await user.click(await screen.findByRole('checkbox', { name: 'Backend' }));
    await user.click(button('Continue'));
    await pathIs(companyPath(madar));
  });
});

const PAST = new Date(Date.now() - 1_000).toISOString();

/** Each dead link, and what makes it so. */
const DEAD = [
  {
    code: 'NOT_FOUND',
    kill: (one: { token: string }) => {
      one.token = 'newer';
    },
    en: 'This invitation link does not work',
    enText:
      'The invitation may have been sent again. Open the link in the latest email you received.',
    ar: 'رابط الدعوة لا يعمل',
    arText: 'ربما أُعيد إرسال الدعوة. افتح الرابط من آخر إيميل وصلك.',
  },
  {
    code: 'INVITATION_EXPIRED',
    kill: (one: { expiresAt: string }) => {
      one.expiresAt = PAST;
    },
    en: 'This invitation has expired',
    enText:
      'An invitation works for 7 days only. If you still want to join, ask the company for a new invitation.',
    ar: 'انتهت صلاحية الدعوة',
    arText:
      'الدعوة صالحة لمدة 7 أيام فقط. إذا كنت ما زلت تريد الانضمام، فاطلب دعوة جديدة من الشركة.',
  },
  {
    code: 'INVITATION_CANCELLED',
    kill: (one: { status: string }) => {
      one.status = 'cancelled';
    },
    en: 'This invitation was cancelled',
    enText: 'If you still want to join, ask the company for a new invitation.',
    ar: 'أُلغيت هذه الدعوة',
    arText: 'إذا كنت ما زلت تريد الانضمام، فاطلب دعوة جديدة من الشركة.',
  },
  {
    code: 'INVITATION_ALREADY_ANSWERED',
    kill: (one: { status: string }) => {
      one.status = 'declined';
    },
    en: 'This invitation was already answered',
    enText:
      'The link cannot be used a second time. If you still want to join, ask the company for a new invitation.',
    ar: 'تم الرد على هذه الدعوة من قبل',
    arText:
      'لا يمكن استخدام الرابط مرة ثانية. إذا كنت ما زلت تريد الانضمام، فاطلب دعوة جديدة من الشركة.',
  },
];

describe('a dead link', () => {
  it.each(
    DEAD.flatMap((one) => [
      { ...one, browser: 'en' as const },
      { ...one, browser: 'ar' as const },
    ]),
  )('$code: says so, and is forgotten ($browser)', async (dead) => {
    const { browser } = dead;
    server.signedIn = server.omar;
    const invitation = server.invite(server.omar.email, nasaq);
    const { token } = invitation;
    dead.kill(invitation);
    let tab = openLink(token, { browser });
    const heading = await title(dead[browser]);
    expect(screen.getByRole('main').textContent).toContain(
      browser === 'en' ? dead.enText : dead.arText,
    );
    expect(document.activeElement).toBe(heading);
    expect(readInvitation()).toBeUndefined();
    expect(server.requests(OPEN)).toHaveLength(1);

    tab = reload(tab, { browser });
    await title(dead[browser]);
    expect(server.requests(OPEN)).toHaveLength(1);
    await tab.user.click(
      button(browser === 'en' ? 'Go to my home page' : 'الانتقال إلى صفحتي الرئيسية'),
    );
    await tab.pathIs('/start');
  });

  it.each([
    ['en', 'Sign in'],
    ['ar', 'تسجيل الدخول'],
  ])('a visitor sees the message too, with the way to sign in (%s)', async (browser, link) => {
    const dead = DEAD[1];
    const { user, pathIs } = openLink(server.invite(NEW, nasaq, { expiresAt: PAST }).token, {
      browser,
    });
    await title(dead?.[browser as 'en' | 'ar'] ?? '');
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: link }));
    await pathIs('/sign-in');
    // Nothing is waiting any more.
    expect(document.querySelector('form')?.textContent).not.toContain('Nasaq');
  });

  it('/invitations without a link: the same message, and nothing is asked', async () => {
    server.signedIn = server.omar;
    openTab('/invitations');
    await title('This invitation link does not work');
    expect(server.requests(OPEN)).toHaveLength(0);
  });

  it.each(DEAD)('$code, while the page was open: Accept and Decline say it', async (dead) => {
    server.signedIn = server.omar;
    for (const answer of ['Accept', 'Decline']) {
      const invitation = server.invite(server.omar.email, nasaq);
      const { user, view } = openLink(invitation.token);
      await title('Join Nasaq');
      if (dead.code === 'NOT_FOUND') invitation.email = 'somebody@example.com';
      else dead.kill(invitation);
      await user.click(button(answer));
      if (answer === 'Decline') {
        const dialog = within(await screen.findByRole('alertdialog'));
        await user.click(dialog.getByRole('button', { name: 'Decline' }));
      }
      await title(dead.en);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(readInvitation()).toBeUndefined();
      view.unmount();
    }
  });

  it.each([
    [
      'en',
      'You are already a member of Nasaq',
      'You do not need to accept this invitation.',
      'Open the company',
    ],
    ['ar', 'أنت عضو في Nasaq', 'لا تحتاج إلى قبول هذه الدعوة.', 'فتح الشركة'],
  ])('a member: one button opens the company (%s)', async (browser, heading, text, link) => {
    server.joinCompany(server.omar, nasaq, 'employee');
    const madar = server.addCompany('Madar', [[server.omar, 'ceo']]);
    expect(server.omar.companyId).toBe(madar);
    server.signedIn = server.omar;
    const { user, pathIs } = openLink(server.invite(server.omar.email, nasaq).token, { browser });
    await title(heading);
    expect(screen.getByRole('main').textContent).toContain(text);
    await user.click(await screen.findByRole('link', { name: link }));
    await pathIs(companyPath(nasaq));
  });

  it.each([
    ['no connection', offline, GENERIC],
    [
      'too many attempts',
      failure(429, 'TOO_MANY_ATTEMPTS', { retryAfterSeconds: 600 }),
      'Too many attempts. Try again in 10 minutes.',
    ],
  ])('%s: the link is not dead, and "Try again" opens it', async (_name, answer, text) => {
    server.signedIn = server.omar;
    server.next.set(OPEN, answer);
    const { user } = openLink(server.invite(server.omar.email, nasaq).token);
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    await user.click(button('Try again'));
    await title('Join Nasaq');
  });
});

describe('Back and a reload do not use the link again', () => {
  /** Signs up from the link, so that the form and its code page are in the history. */
  async function signUpFromLink() {
    const invitation = server.invite(NEW, nasaq);
    const tab = openLink(invitation.token);
    await tab.pathIs('/sign-up');
    await tab.user.type(await field('Name'), 'Lina');
    await tab.user.type(await field('Password'), PASSWORD);
    await tab.user.click(button('Create account'));
    await tab.pathIs('/sign-up/code');
    await writeCode(tab);
    await title('Join Nasaq');
    return { ...tab, invitation };
  }

  it('before the answer, Back leads to the invitation again', async () => {
    const { router } = await signUpFromLink();
    await act(() => router.navigate(-1));
    await title('Join Nasaq');
  });

  it('after accepting', async () => {
    const { router, user, pathIs } = await signUpFromLink();
    await user.click(button('Accept'));
    await pathIs('/profile');
    expect(readInvitation()).toBeUndefined();
    const asked = server.requests(OPEN).length;
    await act(() => router.navigate(-1));
    // The form of a visitor: it sends a signed-in person to their first page.
    await pathIs('/profile');
    expect(server.requests(OPEN)).toHaveLength(asked);
  });

  it('after declining', async () => {
    const tab = await signUpFromLink();
    await tab.user.click(button('Decline'));
    const dialog = within(await screen.findByRole('alertdialog'));
    await tab.user.click(dialog.getByRole('button', { name: 'Decline' }));
    await title('Invitation declined');
    expect(readInvitation()).toBeUndefined();
    const asked = server.requests(OPEN).length;
    await act(() => tab.router.navigate(-1));
    await tab.pathIs('/start');
    await act(() => tab.router.navigate(1));
    reload(tab);
    await title('Invitation declined');
    expect(server.requests(OPEN)).toHaveLength(asked);
  });

  it('a reload of "Invitation declined" shows it again, but not to somebody else', async () => {
    server.signedIn = server.omar;
    let tab = openLink(server.invite(server.omar.email, nasaq).token);
    await tab.user.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await tab.user.click(dialog.getByRole('button', { name: 'Decline' }));
    await title('Invitation declined');
    tab = reload(tab);
    await title('Invitation declined');
    expect(server.requests(OPEN)).toHaveLength(1);

    const lina = { ...server.sara, id: server.invitations[0]?.id ?? '', companyId: null };
    server.signedIn = lina;
    tab = reload(tab);
    await tab.pathIs('/start');
    expect(document.body.textContent).not.toContain('Nasaq');
  });

  it('after signing out from the account menu: the next person does not get it', async () => {
    server.signedIn = server.omar;
    const { user, router, pathIs } = openLink(server.invite(server.omar.email, nasaq).token);
    await title('Join Nasaq');
    await user.click(button('Account menu'));
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    await pathIs('/sign-in');
    expect(readInvitation()).toBeUndefined();
    expect(document.body.textContent).not.toContain('Nasaq');
    expect((await field('Email')).value).toBe('');
    await act(() => router.navigate('/invitations'));
    await title('This invitation link does not work');
  });
});

describe('the wrong person', () => {
  it.each([
    [
      'en',
      'This invitation is for another email',
      'The invitation was sent to lina@example.com, and you are signed in as omar@example.com. Sign out, then sign in with the email that was invited.',
      'Sign out',
      '/sign-up',
      'Email',
    ],
    [
      'ar',
      'هذه الدعوة لإيميل آخر',
      'الدعوة أُرسلت إلى lina@example.com، وأنت داخل الآن بحساب omar@example.com. سجّل الخروج، ثم ادخل بالإيميل الذي وصلت إليه الدعوة.',
      'تسجيل الخروج',
      '/sign-up',
      'الإيميل',
    ],
  ])('sees both emails, and "Sign out" keeps the invitation (%s)', async (browser, ...texts) => {
    const [heading, text, signOut, path, label] = texts;
    server.signedIn = server.omar;
    const { token } = server.invite(NEW, nasaq);
    const tab = openLink(token, { browser });
    await title(heading);
    expect(screen.getByRole('main').textContent).toContain(text);
    // Who invites is not for this person.
    expect(document.body.textContent).not.toContain('Nasaq');
    await tab.user.click(button(signOut));
    await tab.pathIs(path);
    expect((await field(label)).value).toBe(NEW);
    expect(document.querySelector('form')?.textContent).toContain('Nasaq');
    expect(readInvitation()?.token).toBe(token);
  });

  it('signs out, signs in with the invited email, and answers', async () => {
    server.signedIn = server.sara;
    const { user, pathIs } = openLink(server.invite(server.omar.email, nasaq).token);
    await title('This invitation is for another email');
    await user.click(button('Sign out'));
    await pathIs('/sign-in');
    await user.type(await field('Password'), `${PASSWORD}{Enter}`);
    await title('Join Nasaq');
  });

  it('signing out fails: a message, and the invitation stays', async () => {
    server.signedIn = server.omar;
    const { user } = openLink(server.invite(NEW, nasaq).token);
    await title('This invitation is for another email');
    server.next.set('POST /api/auth/sign-out', offline);
    await user.click(button('Sign out'));
    expect((await screen.findByRole('alert')).textContent).toContain('We could not sign you out.');
    expect(readInvitation()).toBeDefined();
  });

  it('"My home page" gives the invitation up', async () => {
    const madar = server.addCompany('Madar', [[server.omar, 'ceo']]);
    server.signedIn = server.omar;
    const { user, pathIs } = openLink(server.invite(NEW, nasaq).token);
    await title('This invitation is for another email');
    await user.click(button('My home page'));
    await pathIs(companyPath(madar));
    expect(readInvitation()).toBeUndefined();
  });

  it('signs in with another email than the invited one: sees the same page', async () => {
    const { user, pathIs } = openLink(server.invite(NEW, nasaq).token);
    await pathIs('/sign-up');
    await user.click(await screen.findByRole('link', { name: 'Sign in' }));
    await pathIs('/sign-in');
    await user.clear(await field('Email'));
    await user.type(await field('Email'), server.omar.email);
    await user.type(await field('Password'), `${PASSWORD}{Enter}`);
    await title('This invitation is for another email');
  });

  it.each(['Accept', 'Decline'])(
    'somebody signed in from another tab: %s saves nothing',
    async (answer) => {
      server.signedIn = server.omar;
      const invitation = server.invite(server.omar.email, nasaq);
      const { user } = openLink(invitation.token);
      await title('Join Nasaq');
      server.signedIn = server.sara;
      await user.click(button(answer));
      if (answer === 'Decline') {
        const dialog = within(await screen.findByRole('alertdialog'));
        await user.click(dialog.getByRole('button', { name: 'Decline' }));
      }
      await title('This invitation is for another email');
      expect(screen.getByRole('alert').textContent).toBe(
        'Another person signed in on this browser, so the invitation was not answered. You are now signed in as Sara.',
      );
      expect(screen.getByRole('main').textContent).toContain(
        'you are signed in as sara@example.com',
      );
      expect(invitation.status).toBe('pending');
    },
  );

  it('the same for an invitation from the choice page, without its email', async () => {
    server.signedIn = server.omar;
    const invitation = server.invite(server.omar.email, nasaq);
    const { user } = openTab(`/invitations/${invitation.id}`);
    await title('Join Nasaq');
    server.signedIn = server.sara;
    await user.click(button('Accept'));
    await title('This invitation is for another email');
    const text = screen.getByRole('main').textContent;
    expect(text).toContain('You are now signed in as Sara.');
    expect(text).not.toContain(server.omar.email);
    expect(invitation.status).toBe('pending');
  });

  it('this tab did not notice that somebody signed in: it asks who, and shows their page', async () => {
    const { token } = server.invite(server.omar.email, nasaq);
    const { router, pathIs } = openTab('/sign-in');
    await pathIs('/sign-in');
    await screen.findByLabelText('Password');
    server.signedIn = server.omar;
    await act(() => router.navigate(`/invitations#${token}`));
    await title('Join Nasaq');
  });

  it('somebody signed in just after this tab asked who it is: it asks again', async () => {
    const { token } = server.invite(server.omar.email, nasaq);
    server.next.set('GET /api/auth/me', failure(401, 'UNAUTHENTICATED'));
    server.signedIn = server.omar;
    openLink(token);
    await title('Join Nasaq');
  });

  it('the session ended just after this tab asked who it is: it asks again', async () => {
    const { token } = server.invite(server.omar.email, nasaq);
    const { omar } = server;
    server.next.set('GET /api/auth/me', () => Promise.resolve(Response.json({ user: omar })));
    const { pathIs } = openLink(token);
    await pathIs('/sign-in');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your session has ended. Sign in again.',
    );
    expect(server.requests(OPEN)).toHaveLength(2);
  });

  it('the session ended before the link was opened: signs in again, and answers', async () => {
    server.signedIn = server.omar;
    const { router, user, pathIs } = openTab('/start');
    await title('How do you want to start?');
    server.signedIn = undefined;
    const { token } = server.invite(server.omar.email, nasaq);
    await act(() => router.navigate(`/invitations#${token}`));
    await pathIs('/sign-in');
    await user.type(await field('Password'), `${PASSWORD}{Enter}`);
    await title('Join Nasaq');
  });

  it('the session ended while the invitation was open: it is kept', async () => {
    server.signedIn = server.omar;
    const { user, pathIs } = openLink(server.invite(server.omar.email, nasaq).token);
    await title('Join Nasaq');
    server.signedIn = undefined;
    await user.click(button('Accept'));
    await pathIs('/sign-in');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your session has ended. Sign in again.',
    );
    expect((await field('Email')).value).toBe(server.omar.email);
    await user.type(await field('Password'), `${PASSWORD}{Enter}`);
    await title('Join Nasaq');
  });
});

describe('the choice page with invitations', () => {
  const inDays = (days: number): Partial<ReceivedInvitation> => ({
    expiresAt: new Date(Date.now() + (days + 0.5) * 86_400_000).toISOString(),
  });

  it.each([
    {
      browser: 'en',
      heading: 'You have an invitation',
      hint: 'From Sara Alahmad · Expires in 6 days',
      view: 'View',
      orNew: 'Or start something new',
      create: /^Create a company/,
      join: 'Join Nasaq',
    },
    {
      browser: 'ar',
      heading: 'لديك دعوة',
      hint: 'من Sara Alahmad · تنتهي بعد 6 أيام',
      view: 'عرض الدعوة',
      orNew: 'أو ابدأ من جديد',
      create: /^أنشئ شركة/,
      join: 'دعوة للانضمام إلى Nasaq',
    },
  ])('shows it first, and opens it without the link ($browser)', async (texts) => {
    server.signedIn = server.omar;
    const { id } = server.invite(server.omar.email, nasaq);
    const { user, pathIs } = openTab('/', { browser: texts.browser });
    await title(texts.heading);
    const main = within(screen.getByRole('main'));
    const [first, second, ...rest] = main.getAllByRole('link');
    expect(first?.textContent).toBe(`Nasaq${texts.hint}${texts.view}`);
    expect(second?.textContent).toMatch(texts.create);
    expect(rest).toEqual([]);
    expect(main.getByText(texts.orNew)).toBeTruthy();
    // The explanation is only for somebody whose invitation is not here.
    expect(main.queryByRole('button')).toBeNull();
    if (first) await user.click(first);
    await pathIs(`/invitations/${id}`);
    await title(texts.join);
  });

  it.each([
    ['en', 'You have invitations', 'Expires in 1 day', 'Expires in less than a day'],
    ['ar', 'لديك دعوتان', 'تنتهي بعد يوم', 'تنتهي خلال أقل من يوم'],
  ])('two invitations: a card for each (%s)', async (browser, heading, one, none) => {
    const madar = server.addCompany('Madar', [[server.sara, 'ceo']]);
    server.signedIn = server.omar;
    server.invite(server.omar.email, nasaq, inDays(1));
    server.invite(server.omar.email, madar, inDays(0));
    openTab('/start', { browser });
    await title(heading);
    const cards = screen.getAllByRole('listitem').map(({ textContent }) => textContent);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain(one);
    expect(cards[1]).toContain(none);
  });

  it('accepting there leads into the company, and the list is empty afterwards', async () => {
    server.signedIn = server.omar;
    const { id } = server.invite(server.omar.email, nasaq);
    const { user, pathIs } = openTab(`/invitations/${id}`);
    await title('Join Nasaq');
    await user.click(button('Accept'));
    await pathIs('/profile');
    expect(server.requests(OPEN)).toHaveLength(0);
  });

  it('declining there says so', async () => {
    server.signedIn = server.omar;
    const { id } = server.invite(server.omar.email, nasaq);
    const { user, router } = openTab(`/invitations/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    await user.click(dialog.getByRole('button', { name: 'Decline' }));
    await title('Invitation declined');
    await user.click(button('Go to my home page'));
    await title('How do you want to start?');
    expect(router.state.location.pathname).toBe('/start');
  });

  it('an invitation that is not valid any more: back to the choice page', async () => {
    server.signedIn = server.omar;
    const { id } = server.invite(server.omar.email, nasaq, { status: 'cancelled' });
    const { pathIs } = openTab(`/invitations/${id}`);
    await pathIs('/start');
  });

  it('a visitor signs in first, and then sees it', async () => {
    const { id } = server.invite(server.omar.email, nasaq);
    const { user, pathIs } = openTab(`/invitations/${id}`);
    await pathIs('/sign-in');
    await user.type(await field('Email'), server.omar.email);
    await user.type(await field('Password'), `${PASSWORD}{Enter}`);
    await pathIs('/start');
    await title('You have an invitation');
  });

  it('the list cannot load: creating a company still works, and so does "Try again"', async () => {
    server.signedIn = server.omar;
    server.invite(server.omar.email, nasaq);
    server.next.set(LIST, offline);
    const { user } = openTab('/start');
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    expect(screen.getByRole('link', { name: /^Create a company/ })).toBeTruthy();
    await user.click(button('Try again'));
    await title('You have an invitation');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
