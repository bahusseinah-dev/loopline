import type { SentInvitation } from '@loopline/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { companyPath } from '@/features/accounts/first-page.ts';
import { companyInfoKey } from './company-data.ts';
import { createTestServer, failure, held, offline, openTab } from './company-test-app.tsx';

const SEND = 'POST /api/invitations';
const LIST = 'GET /api/invitations';
const GENERIC = 'Something went wrong. Try again.';
const CANNOT = 'You cannot invite people to this company';
const NEW = 'lina@example.com';

let server: ReturnType<typeof createTestServer>;
let nasaq: string;

beforeEach(() => {
  server = createTestServer();
  nasaq = server.addCompany('Nasaq', [
    [server.sara, 'ceo'],
    [server.omar, 'employee'],
  ]);
});

type Options = Parameters<typeof openTab>[1];

const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const main = () => within(screen.getByRole('main'));
const list = () => companyPath(nasaq, '/members/invitations');
const form = () => companyPath(nasaq, '/members/invite');

async function openForm(options?: Options) {
  const tab = openTab(form(), options);
  await title(options?.browser === 'ar' ? 'دعوة شخص' : 'Invite a person');
  return tab;
}

async function openList(options?: Options) {
  const tab = openTab(list(), options);
  await title(options?.browser === 'ar' ? 'الأعضاء' : 'Members');
  return tab;
}

/** jsdom shows the table and the cards together. The table is what a wide screen shows. */
const table = async (name = 'Waiting for an answer') =>
  within(await screen.findByRole('table', { name }));
const cards = (name = 'Waiting for an answer') =>
  within(screen.getByRole('list', { name })).getAllByRole('listitem');
const inTable = async (name: string) => (await table()).findByRole('button', { name });
const resend = (email = NEW) => inTable(`Resend the invitation to ${email}`);
const cancel = (email = NEW) => inTable(`Cancel the invitation to ${email}`);

/** Every row, cell by cell. */
const rowsOf = async (name?: string) =>
  (await table(name))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));

/** The message above the list. It has the focus, so a screen reader reads it. */
async function expectMessage(text: string) {
  await waitFor(() => {
    expect(document.activeElement?.textContent).toBe(text);
  });
  expect(main().getByText((_, one) => one === document.activeElement)).toBeTruthy();
}

function signInOmar({ mayInvite = true } = {}) {
  server.signedIn = server.omar;
  server.allowInviting(server.omar, nasaq, mayInvite);
}

/** At this hour of another day, as in the calendar. */
function inDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  // Otherwise "today" would be a moment that has not come, or is already over.
  if (days < 0) date.setHours(0, 0, 1);
  return date.toISOString();
}

describe('who may invite', () => {
  it.each([
    ['en', CANNOT, 'A CEO can give you the permission.', 'Go to my home page'],
    [
      'ar',
      'لا يمكنك دعوة أشخاص إلى هذه الشركة',
      'يستطيع المدير التنفيذي منحك الصلاحية.',
      'الانتقال إلى صفحتي الرئيسية',
    ],
  ])('an employee without the permission: no tabs, and a message (%s)', async (browser, ...all) => {
    const [heading, text, home] = all;
    signInOmar({ mayInvite: false });
    for (const path of [list(), form()]) {
      const { view, user, pathIs } = openTab(path, { browser });
      await title(heading);
      expect(main().getByText(text)).toBeTruthy();
      expect(within(screen.getByRole('navigation')).getAllByRole('link')).toHaveLength(3);
      await user.click(button(home));
      await pathIs(companyPath(nasaq));
      // The card is only for a CEO.
      expect(main().queryByRole('link', { name: /Invite a person|دعوة شخص/ })).toBeNull();
      view.unmount();
    }
    expect(server.requests(LIST)).toEqual([]);
  });

  it('the link in the menu stays blue on all three pages', async () => {
    signInOmar();
    const { user, pathIs } = openTab(companyPath(nasaq));
    await title('Welcome to Nasaq');
    const link = () =>
      within(screen.getByRole('navigation')).getByRole('link', { current: 'page' });
    expect(link().textContent).toBe('Home');
    await user.click(screen.getByRole('link', { name: 'Members' }));
    await pathIs(companyPath(nasaq, '/members'));
    expect(link().textContent).toBe('Members');
    await user.click(await main().findByRole('link', { name: 'Invitations' }));
    await pathIs(list());
    await title('Members');
    expect(link().textContent).toBe('Members');
    await user.click(main().getByRole('link', { name: 'Invite a person' }));
    await pathIs(form());
    expect(link().textContent).toBe('Members');
  });

  it.each([
    ['en', 'Invite a personAdd your colleagues to the company by email.', 'Invite a person'],
    ['ar', 'دعوة شخصأضف زملاءك إلى الشركة بالإيميل.', 'دعوة شخص'],
  ])('a CEO has a card on the welcome page (%s)', async (browser, text, heading) => {
    const { user, pathIs } = openTab(companyPath(nasaq), { browser });
    const card = await screen.findByRole('link', { name: new RegExp(`^${heading}`) });
    expect(card.textContent).toBe(text);
    await user.click(card);
    await pathIs(form());
    await title(heading);
  });
});

describe('the form', () => {
  it.each([
    {
      browser: 'en',
      intro: 'We email them a link that works for 7 days.',
      labels: ['Email', 'Message (optional)'],
      roles: ['Employee', 'CEO'],
      hints: [
        'Works in teams and projects.',
        'Manages members, teams and projects, the same as you.',
      ],
      buttons: ['Send invitation', 'Cancel'],
      employee: 'They will join as an employee.',
    },
    {
      browser: 'ar',
      intro: 'نرسل إليه إيميلًا فيه رابط صالح لمدة 7 أيام.',
      labels: ['الإيميل', 'رسالة (اختياري)'],
      roles: ['موظف', 'مدير تنفيذي'],
      hints: ['يعمل داخل الفرق والمشاريع.', 'يدير الأعضاء والفرق والمشاريع، مثلك تمامًا.'],
      buttons: ['إرسال الدعوة', 'إلغاء'],
      employee: 'سينضم إلى الشركة كموظف.',
    },
  ])('a CEO chooses the role, an employee does not ($browser)', async (texts) => {
    const { browser, intro, labels, roles, hints, buttons, employee } = texts;
    const { view } = await openForm({ browser });
    expect(main().getByText(intro)).toBeTruthy();
    for (const label of labels) expect(field(label)).toBeTruthy();
    const radios = main().getAllByRole<HTMLInputElement>('radio');
    expect(radios.map(({ checked }) => checked)).toEqual([true, false]);
    roles.forEach((name, n) => {
      expect(main().getByRole('radio', { name, description: hints[n] ?? '' })).toBe(radios[n]);
    });
    expect(button(buttons[0] ?? '')).toBeTruthy();
    expect(
      main()
        .getByRole('link', { name: buttons[1] ?? '' })
        .getAttribute('href'),
    ).toBe(list());
    view.unmount();

    signInOmar();
    await openForm({ browser });
    expect(main().getByText(`${intro} ${employee}`)).toBeTruthy();
    expect(main().queryByRole('radio')).toBeNull();
    for (const label of labels) expect(field(label)).toBeTruthy();
  });

  it('sends what was written, and the list says so until a reload', async () => {
    const { user, router, view, pathIs } = await openForm();
    await user.type(field('Email'), ` ${NEW} `);
    await user.click(screen.getByRole('radio', { name: 'CEO' }));
    await user.type(field('Message (optional)'), 'Hi Lina,{Enter}welcome');
    await user.click(button('Send invitation'));
    await pathIs(list());
    await expectMessage(`Invitation sent to ${NEW}.`);
    expect(await rowsOf()).toEqual([
      ['Email', 'Role and team', 'Invited by', 'Status', 'Actions'],
      [NEW, 'CEO', 'Sara', 'PendingExpires in 7 days', 'ResendCancel'],
    ]);
    expect(server.requests(SEND)).toEqual([
      {
        request: SEND,
        userId: server.sara.id,
        companyId: nasaq,
        body: { email: NEW, role: 'ceo', message: 'Hi Lina,\nwelcome' },
      },
    ]);
    // Back would not open the form again.
    expect(router.state.historyAction).toBe('REPLACE');

    // As F5: the state in the history is still there.
    const { pathname } = router.state.location;
    const state: unknown = router.state.location.state;
    view.unmount();
    openTab({ pathname, state });
    await table();
    expect(screen.queryByText(/^Invitation sent/)).toBeNull();
  });

  it('the message does not come back when the list is opened again', async () => {
    const { user, pathIs } = await openForm();
    await user.type(field('Email'), `${NEW}{Enter}`);
    await expectMessage(`Invitation sent to ${NEW}.`);
    await user.click(screen.getByRole('link', { name: 'Home' }));
    await pathIs(companyPath(nasaq));
    await user.click(screen.getByRole('link', { name: 'Members' }));
    await user.click(await main().findByRole('link', { name: 'Invitations' }));
    await table();
    expect(screen.queryByText(/^Invitation sent/)).toBeNull();
  });

  it('an employee always invites an employee', async () => {
    signInOmar();
    const { user, pathIs } = await openForm();
    await user.type(field('Email'), `${NEW}{Enter}`);
    await pathIs(list());
    await expectMessage(`Invitation sent to ${NEW}.`);
    expect(server.requests(SEND)[0]?.body).toEqual({ email: NEW, role: 'employee', message: '' });
  });

  it('two clicks: one invitation, and "Sending…" until the answer', async () => {
    const { user, pathIs } = await openForm();
    const answer = held(offline);
    server.next.set(SEND, answer.answer);
    await user.type(field('Email'), NEW);
    const submit = button('Send invitation');
    // Both before React draws the page again.
    fireEvent.click(submit);
    fireEvent.click(submit);
    await screen.findByRole('button', { name: 'Sending…' });
    await user.click(button('Sending…'));
    fireEvent.submit(submit);
    await act(async () => {
      answer.release();
      await Promise.resolve();
    });
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    expect(server.requests(SEND)).toHaveLength(1);

    // What was typed is still there, and works now.
    expect(field('Email').value).toBe(NEW);
    await user.click(button('Send invitation'));
    await pathIs(list());
    expect(server.invitations).toHaveLength(1);
  });

  it.each([
    ['en', 'Email', 'Message (optional)', 'Send invitation'],
    ['ar', 'الإيميل', 'رسالة (اختياري)', 'إرسال الدعوة'],
  ])('a wrong field is refused before anything is sent (%s)', async (browser, ...labels) => {
    const [email, message, submit] = labels;
    const texts =
      browser === 'en'
        ? [
            'Enter a valid email, like name@example.com',
            'Use 1,000 characters or fewer.',
            /^The message has a hidden character/,
          ]
        : [/^اكتب إيميل/, 'استخدم 1000 محرف أو أقل.', /^في الرسالة رمز مخفي/];
    const { user } = await openForm({ browser });
    await user.type(field(email), 'lina@');
    // All of it stays: nothing is cut off silently.
    fireEvent.change(field(message), { target: { value: 'a'.repeat(1_001) } });
    await user.click(button(submit));
    expect(await screen.findByText(texts[0] ?? '')).toBeTruthy();
    expect(screen.getByText(texts[1] ?? '')).toBeTruthy();
    expect(field(message).value).toHaveLength(1_001);
    expect(field(message).getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(field(message), { target: { value: 'a\u0001b' } });
    expect(await screen.findByText(texts[2] ?? '')).toBeTruthy();
    fireEvent.change(field(message), { target: { value: 'a'.repeat(1_000) } });
    await waitFor(() => {
      expect(field(message).getAttribute('aria-invalid')).toBe('false');
    });
    expect(server.requests(SEND)).toEqual([]);
  });

  const PENDING_CEO =
    'An invitation to this email is already waiting for an answer. You can resend it from the list of invitations.';
  const PENDING_EMPLOYEE =
    'An invitation to this email is already waiting for an answer. If you did not send it, ask a CEO.';
  it.each([
    ['en', 'ceo', 'ALREADY_MEMBER', 'This person is already a member of the company.'],
    ['ar', 'ceo', 'ALREADY_MEMBER', 'هذا الشخص عضو في الشركة.'],
    ['en', 'ceo', 'INVITATION_PENDING', PENDING_CEO],
    [
      'ar',
      'ceo',
      'INVITATION_PENDING',
      'توجد دعوة بانتظار الرد لهذا الإيميل. يمكنك إعادة إرسالها من قائمة الدعوات.',
    ],
    ['en', 'employee', 'INVITATION_PENDING', PENDING_EMPLOYEE],
    [
      'ar',
      'employee',
      'INVITATION_PENDING',
      'توجد دعوة بانتظار الرد لهذا الإيميل. إذا لم ترسلها أنت، فاسأل المدير التنفيذي.',
    ],
  ] as const)('%s, %s, %s: under the email', async (browser, role, code, text) => {
    if (role === 'employee') signInOmar();
    server.next.set(SEND, failure(409, code));
    const { user, router } = await openForm({ browser });
    const [email, message, submit] =
      browser === 'en'
        ? ['Email', 'Message (optional)', 'Send invitation']
        : ['الإيميل', 'رسالة (اختياري)', 'إرسال الدعوة'];
    await user.type(field(message), 'Hi');
    await user.type(field(email), `${NEW}{Enter}`);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(field(email));
    expect(field(email).value).toBe(NEW);
    expect(field(message).value).toBe('Hi');
    expect(button(submit)).toBeTruthy();
    expect(router.state.location.pathname).toBe(form());
  });

  it('too many invitations: how long to wait', async () => {
    server.next.set(SEND, failure(429, 'TOO_MANY_ATTEMPTS', { retryAfterSeconds: 7_000 }));
    const { user } = await openForm();
    await user.type(field('Email'), `${NEW}{Enter}`);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many attempts. Try again in 2 hours.',
    );
    expect(field('Email').value).toBe(NEW);
  });

  it.each([
    [
      'en',
      `The invitation is saved, but we could not send the email to ${NEW}. Choose "Resend" in a moment.`,
    ],
    ['ar', `حُفظت الدعوة، لكن تعذّر إرسال الإيميل إلى ${NEW}. اضغط «إعادة الإرسال» بعد قليل.`],
  ])('the email failed: the list opens, with the saved invitation (%s)', async (browser, text) => {
    server.next.set(SEND, () => {
      server.invite(NEW, nasaq);
      return failure(502, 'EMAIL_FAILED')();
    });
    const { user, pathIs } = await openForm({ browser });
    await user.type(field(browser === 'en' ? 'Email' : 'الإيميل'), `${NEW}{Enter}`);
    await pathIs(list());
    await expectMessage(text);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(main().getAllByText(NEW).length).toBeGreaterThan(1);
  });

  it('the permission is taken away while the form is open', async () => {
    signInOmar();
    const { user } = await openForm();
    await user.type(field('Email'), NEW);
    server.allowInviting(server.omar, nasaq, false);
    await user.click(button('Send invitation'));
    await title(CANNOT);
    expect(screen.queryByRole('link', { name: 'Invitations' })).toBeNull();
    expect(server.invitations).toEqual([]);
  });

  it('a CEO who is an employee now, and may still invite: the role goes, the text stays', async () => {
    const { user, pathIs } = await openForm();
    await user.type(field('Email'), NEW);
    await user.type(field('Message (optional)'), 'Hi');
    await user.click(screen.getByRole('radio', { name: 'CEO' }));
    server.joinCompany(server.sara, nasaq, 'employee');
    server.allowInviting(server.sara, nasaq);
    await user.click(button('Send invitation'));
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(field('Email').value).toBe(NEW);
    expect(field('Message (optional)').value).toBe('Hi');
    await user.click(button('Send invitation'));
    await pathIs(list());
    expect(server.requests(SEND)[1]?.body).toMatchObject({ role: 'employee', message: 'Hi' });
  });

  it('another person signed in: nothing is sent, and the page says why', async () => {
    const { user } = await openForm();
    await user.type(field('Email'), NEW);
    server.allowInviting(server.omar, nasaq);
    server.signedIn = server.omar;
    await user.click(button('Send invitation'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Another person signed in on this browser, so the last changes were not saved. You are now signed in as Omar.',
    );
    expect(server.requests(SEND)[0]?.userId).toBe(server.sara.id);
    expect(server.invitations).toEqual([]);
    // It is the form of Omar now, and empty.
    expect(field('Email').value).toBe('');
    await user.type(field('Email'), `${NEW}{Enter}`);
    await expectMessage(`Invitation sent to ${NEW}.`);
    expect(server.invitations[0]?.inviterId).toBe(server.omar.id);
  });

  it('the other person may not invite: the message is there too', async () => {
    const { user } = await openForm();
    await user.type(field('Email'), NEW);
    server.signedIn = server.omar;
    await user.click(button('Send invitation'));
    await title(CANNOT);
    expect(screen.getByRole('alert').textContent).toContain('You are now signed in as Omar.');
  });

  it('"Cancel" goes back to the list and sends nothing', async () => {
    const { user, pathIs } = await openForm();
    await user.type(field('Email'), NEW);
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    await pathIs(list());
    expect(server.requests(SEND)).toEqual([]);
  });
});

describe('the list', () => {
  /** One of each, the newest first. The second is from somebody else. */
  function addOneOfEach() {
    const ended = (day: number) => `2026-12-${String(day)}T10:00:00.000Z`;
    const add = (name: string, details: Parameters<typeof server.invite>[2]) =>
      server.invite(`${name}@example.com`, nasaq, details);
    const byOmar = { inviterId: server.omar.id, inviterName: 'Omar' };
    add('majd', { status: 'cancelled', endedAt: ended(24), ...byOmar });
    add('lina', { status: 'accepted', endedAt: ended(27), teamName: 'Platform team' });
    add('nour', { status: 'declined', endedAt: ended(28) });
    add('hadi', { expiresAt: inDays(-2), ...byOmar });
    add('rana', { expiresAt: inDays(1), role: 'ceo' });
    add('zain', { expiresAt: inDays(7), teamName: 'Platform team' });
  }

  it('a CEO sees every invitation of the company, with every status (en)', async () => {
    addOneOfEach();
    await openList();
    expect(await rowsOf()).toEqual([
      ['Email', 'Role and team', 'Invited by', 'Status', 'Actions'],
      [
        'zain@example.com',
        'Employee · Platform team',
        'Sara Alahmad',
        'PendingExpires in 7 days',
        'ResendCancel',
      ],
      ['rana@example.com', 'CEO', 'Sara Alahmad', 'PendingExpires tomorrow', 'ResendCancel'],
      ['hadi@example.com', 'Employee', 'Omar', 'ExpiredExpired 2 days ago', 'ResendCancel'],
    ]);
    expect(await rowsOf('Past invitations')).toEqual([
      ['Email', 'Role and team', 'Invited by', 'Status'],
      ['nour@example.com', 'Employee', 'Sara Alahmad', 'Declined28 Dec 2026'],
      ['lina@example.com', 'Employee · Platform team', 'Sara Alahmad', 'Accepted27 Dec 2026'],
      ['majd@example.com', 'Employee', 'Omar', 'Cancelled24 Dec 2026'],
    ]);
    // The cards of a phone say the same.
    expect(cards().map((card) => card.textContent)).toEqual([
      'zain@example.comPendingEmployee · Platform teamFrom Sara Alahmad · Expires in 7 daysResendCancel',
      'rana@example.comPendingCEOFrom Sara Alahmad · Expires tomorrowResendCancel',
      'hadi@example.comExpiredEmployeeFrom Omar · Expired 2 days agoResendCancel',
    ]);
    expect(cards('Past invitations').map((card) => card.textContent)[0]).toBe(
      'nour@example.comDeclinedEmployeeFrom Sara Alahmad · 28 Dec 2026',
    );
    expect(main().queryByText('You see the invitations that you sent.')).toBeNull();
  });

  it('the same in Arabic', async () => {
    addOneOfEach();
    await openList({ browser: 'ar' });
    expect(await rowsOf('بانتظار الرد')).toEqual([
      ['الإيميل', 'الدور والفريق', 'الداعي', 'الحالة', 'الإجراءات'],
      [
        'zain@example.com',
        'موظف · Platform team',
        'Sara Alahmad',
        'قيد الانتظارتنتهي بعد 7 أيام',
        'إعادة الإرسالإلغاء الدعوة',
      ],
      [
        'rana@example.com',
        'مدير تنفيذي',
        'Sara Alahmad',
        'قيد الانتظارتنتهي غدًا',
        'إعادة الإرسالإلغاء الدعوة',
      ],
      ['hadi@example.com', 'موظف', 'Omar', 'منتهيةانتهت قبل يومين', 'إعادة الإرسالإلغاء الدعوة'],
    ]);
    expect((await rowsOf('دعوات سابقة')).slice(1).map((row) => row[3])).toEqual([
      'مرفوضة28 كانون الأول 2026',
      'مقبولة27 كانون الأول 2026',
      'ملغاة24 كانون الأول 2026',
    ]);
  });

  it.each([
    ['en', 'Expires today', 'Expired today', 'Expired yesterday'],
    ['ar', 'تنتهي اليوم', 'انتهت اليوم', 'انتهت أمس'],
  ])('the last day, and the day after (%s)', async (browser, today, expired, yesterday) => {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    server.invite('a@example.com', nasaq, { expiresAt: endOfToday.toISOString() });
    server.invite('b@example.com', nasaq, { expiresAt: new Date().toISOString() });
    server.invite('c@example.com', nasaq, { expiresAt: inDays(-1) });
    await openList({ browser });
    for (const text of [today, expired, yesterday]) {
      expect((await main().findAllByText((_, one) => one?.textContent === text)).length).toBe(1);
    }
  });

  it('the inviter and the invited person read the same number of days', async () => {
    const { user, view } = await openForm();
    await user.type(field('Email'), `${NEW}{Enter}`);
    await expectMessage(`Invitation sent to ${NEW}.`);
    expect((await rowsOf())[1]?.[3]).toBe('PendingExpires in 7 days');
    view.unmount();

    const lina = {
      ...server.omar,
      id: server.omar.id.replace(/2$/, '9'),
      email: NEW,
      name: 'Lina',
    };
    server.people.push(Object.assign(lina, { companyId: null, profileCompleted: false }));
    server.signedIn = lina;
    const invited = openTab('/start');
    const card = await screen.findByRole('link', { name: /^Nasaq/ });
    expect(card.textContent).toContain('Expires in 7 days');
    await invited.user.click(card);
    await title('Join Nasaq');
    expect(main().getByText('7 more days')).toBeTruthy();
  });

  it.each([
    ['en', 'You see the invitations that you sent.', 'Waiting for an answer', 'Invited by'],
    ['ar', 'ترى هنا الدعوات التي أرسلتها أنت.', 'بانتظار الرد', 'الداعي'],
  ])('an employee sees only their own (%s)', async (browser, note, waiting, column) => {
    addOneOfEach();
    signInOmar();
    await openList({ browser });
    expect((await rowsOf(waiting)).slice(1).map((row) => row[0])).toEqual(['hadi@example.com']);
    expect(main().getByText(note)).toBeTruthy();
    expect(main().queryByText(column)).toBeNull();
    for (const name of ['zain', 'rana', 'nour', 'lina']) {
      expect(document.body.textContent).not.toContain(`${name}@example.com`);
    }
    expect(document.body.textContent).toContain('majd@example.com');
  });

  it.each([
    ['en', 'No invitations yet', 'The status of each invitation appears here.', 'Invite a person'],
    ['ar', 'لا توجد دعوات بعد', 'وستظهر حالة كل دعوة هنا.', 'دعوة شخص'],
  ])('no invitations (%s)', async (browser, heading, text, invite) => {
    await openList({ browser });
    expect(await main().findByText(heading)).toBeTruthy();
    expect(main().getByText((all) => all.includes(text))).toBeTruthy();
    expect(main().queryByRole('heading', { level: 2 })).toBeNull();
    expect(main().getByRole('link', { name: invite }).getAttribute('href')).toBe(form());
  });

  it('an empty part is not there', async () => {
    server.invite(NEW, nasaq, { status: 'declined', endedAt: '2026-12-28T10:00:00.000Z' });
    await openList();
    await table('Past invitations');
    expect(main().getAllByRole('heading', { level: 2 })).toHaveLength(1);
  });

  it('no connection: an error and "Try again"', async () => {
    server.next.set(LIST, offline);
    const { user } = openTab(list());
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(button('Try again'));
    expect(await main().findByText('No invitations yet')).toBeTruthy();
    await title('Members');
  });

  it('the permission is taken away before the list is loaded', async () => {
    signInOmar();
    const answer = held(failure(403, 'FORBIDDEN'));
    server.next.set(LIST, answer.answer);
    openTab(list());
    await waitFor(() => {
      expect(server.requests(LIST)).toHaveLength(1);
    });
    server.allowInviting(server.omar, nasaq, false);
    answer.release();
    await title(CANNOT);
  });

  it('a CEO who becomes an employee does not go on seeing the others', async () => {
    addOneOfEach();
    const { queryClient } = await openList();
    await table();
    server.joinCompany(server.sara, nasaq, 'employee');
    server.allowInviting(server.sara, nasaq);
    const slow = held(offline);
    server.next.set(LIST, slow.answer);
    await act(() => queryClient.refetchQueries({ queryKey: companyInfoKey(nasaq) }));
    // Not even while the new list is on its way.
    await waitFor(() => {
      expect(document.body.textContent).not.toContain('hadi@example.com');
    });
    expect(server.requests(LIST)).toHaveLength(2);
    slow.release();
  });
});

describe('sending again', () => {
  const RESEND = (id: string) => `POST /api/invitations/${id}/resend`;

  it.each([
    [
      'en',
      `Resend the invitation to ${NEW}`,
      'Sending…',
      `A new link was sent to ${NEW}. It works for 7 days, and the old link no longer works.`,
      'PendingExpires in 7 days',
    ],
    [
      'ar',
      `إعادة الإرسال إلى ${NEW}`,
      'جارٍ الإرسال…',
      `أُرسل رابط جديد إلى ${NEW}، صالح لمدة 7 أيام. الرابط القديم لم يعد يعمل.`,
      'قيد الانتظارتنتهي بعد 7 أيام',
    ],
  ])('at once, one request for two clicks (%s)', async (browser, name, sending, text, status) => {
    const waiting = browser === 'en' ? 'Waiting for an answer' : 'بانتظار الرد';
    const { id } = server.invite(NEW, nasaq, { expiresAt: inDays(-2) });
    server.invite('rana@example.com', nasaq);
    const { user } = await openList({ browser });
    const press = async () => (await table(waiting)).getByRole('button', { name });
    const again = await press();
    const answer = held(offline);
    server.next.set(RESEND(id), answer.answer);
    fireEvent.click(again);
    fireEvent.click(again);
    expect(await (await table(waiting)).findByRole('button', { name: sending })).toBeTruthy();
    // Nothing else starts meanwhile.
    for (const one of (await table(waiting)).getAllByRole('button')) {
      expect(one.getAttribute('aria-disabled')).toBe('true');
      await user.click(one);
    }
    expect(screen.queryByRole('alertdialog')).toBeNull();
    answer.release();
    await screen.findByRole('alert');
    expect(server.sent.filter(({ request }) => request.endsWith('/resend'))).toHaveLength(1);

    await user.click(await press());
    await expectMessage(text);
    expect((await rowsOf(waiting)).slice(1).map((row) => row[3])).toContain(status);
    expect(server.requests(RESEND(id))[1]).toMatchObject({
      userId: server.sara.id,
      companyId: nasaq,
    });
  });

  it.each([
    [
      502,
      'EMAIL_FAILED',
      `We could not send the email to ${NEW}, and the old link no longer works. Choose "Resend" in a moment.`,
    ],
    [409, 'STALE_STATE', 'This invitation has changed. The list is up to date now.'],
    [404, 'NOT_FOUND', 'This invitation has changed. The list is up to date now.'],
    [500, 'INTERNAL', GENERIC],
  ] as const)('%i %s', async (status, code, text) => {
    const { id } = server.invite(NEW, nasaq);
    const { user } = await openList();
    server.next.set(RESEND(id), failure(status, code));
    const before = server.requests(LIST).length;
    await user.click(await resend());
    await expectMessage(text);
    expect(screen.getByRole('alert')).toBeTruthy();
    // Only a connection that failed changed nothing.
    expect(server.requests(LIST).length > before).toBe(code !== 'INTERNAL');
  });

  it('too many: how long to wait', async () => {
    const { id } = server.invite(NEW, nasaq);
    const { user } = await openList();
    server.next.set(RESEND(id), failure(429, 'TOO_MANY_ATTEMPTS', { retryAfterSeconds: 90 }));
    await user.click(await resend());
    await expectMessage('Too many attempts. Try again in 2 minutes.');
  });

  it('it was accepted meanwhile: the list shows it', async () => {
    const invitation = server.invite(NEW, nasaq);
    const { user } = await openList();
    const press = await resend();
    Object.assign(invitation, { status: 'accepted', endedAt: '2026-12-31T10:00:00.000Z' });
    await user.click(press);
    await expectMessage('This invitation has changed. The list is up to date now.');
    expect((await rowsOf('Past invitations'))[1]?.[3]).toBe('Accepted31 Dec 2026');
  });

  it('one that this person could not send any more', async () => {
    signInOmar();
    server.invite(NEW, nasaq, { inviterId: server.omar.id, role: 'ceo' });
    const { user } = await openList();
    await user.click(await resend());
    await expectMessage('You can no longer send this invitation. A CEO can.');
    // Still there: they can cancel it.
    expect(await cancel()).toBeTruthy();
  });

  it('the permission was taken away', async () => {
    signInOmar();
    server.invite(NEW, nasaq, { inviterId: server.omar.id });
    const { user } = await openList();
    const press = await resend();
    server.allowInviting(server.omar, nasaq, false);
    await user.click(press);
    await title(CANNOT);
    expect(document.body.textContent).not.toContain(NEW);
  });

  it('another person signed in: nothing is sent', async () => {
    const { expiresAt } = server.invite(NEW, nasaq);
    const { user } = await openList();
    const press = await resend();
    server.allowInviting(server.omar, nasaq);
    server.signedIn = server.omar;
    await user.click(press);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'You are now signed in as Omar.',
    );
    expect(server.invitations[0]?.expiresAt).toBe(expiresAt);
    expect(document.body.textContent).not.toContain(NEW);
  });
});

describe('cancelling', () => {
  const CANCEL = (id: string) => `POST /api/invitations/${id}/cancel`;
  const dialog = async () => within(await screen.findByRole('alertdialog'));

  it.each([
    {
      browser: 'en',
      waiting: 'Waiting for an answer',
      past: 'Past invitations',
      open: `Cancel the invitation to ${NEW}`,
      heading: 'Cancel the invitation?',
      text: `The link sent to ${NEW} will stop working. You can send a new invitation later.`,
      back: 'Go back',
      confirm: 'Cancel invitation',
      done: `Invitation to ${NEW} cancelled.`,
      status: /^Cancelled/,
    },
    {
      browser: 'ar',
      waiting: 'بانتظار الرد',
      past: 'دعوات سابقة',
      open: `إلغاء الدعوة المرسلة إلى ${NEW}`,
      heading: 'إلغاء الدعوة؟',
      text: `لن يعمل الرابط الذي وصل إلى ${NEW} بعد الآن. يمكنك إرسال دعوة جديدة لاحقًا.`,
      back: 'رجوع',
      confirm: 'إلغاء الدعوة',
      done: `أُلغيت الدعوة المرسلة إلى ${NEW}.`,
      status: /^ملغاة/,
    },
  ])('asks first, and going back changes nothing ($browser)', async (texts) => {
    const { id } = server.invite(NEW, nasaq);
    const { user } = await openList({ browser: texts.browser });
    const opener = (await table(texts.waiting)).getByRole('button', { name: texts.open });
    for (const leave of ['button', 'Escape']) {
      await user.click(opener);
      const question = await dialog();
      expect(question.getByRole('heading', { name: texts.heading })).toBeTruthy();
      expect(screen.getByRole('alertdialog', { description: texts.text })).toBeTruthy();
      const back = question.getByRole('button', { name: texts.back });
      expect(document.activeElement).toBe(back);
      await (leave === 'button' ? user.click(back) : user.keyboard('{Escape}'));
      await waitFor(() => {
        expect(document.activeElement).toBe(opener);
      });
      expect(screen.queryByRole('alertdialog')).toBeNull();
    }
    expect(server.requests(CANCEL(id))).toEqual([]);

    await user.click(opener);
    await user.click((await dialog()).getByRole('button', { name: texts.confirm }));
    await expectMessage(texts.done);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect((await rowsOf(texts.past))[1]?.[3]).toMatch(texts.status);
    expect(server.requests(CANCEL(id))).toMatchObject([
      { userId: server.sara.id, companyId: nasaq },
    ]);
  });

  it('an expired one: another text', async () => {
    server.invite(NEW, nasaq, { expiresAt: inDays(-2) });
    const { user } = await openList();
    await user.click(await cancel());
    await dialog();
    expect(
      screen.getByRole('alertdialog', {
        description: `The link sent to ${NEW} has already expired. The invitation moves to past invitations.`,
      }),
    ).toBeTruthy();
  });

  it('two clicks send once, and a failed connection stays in the question', async () => {
    const { id } = server.invite(NEW, nasaq);
    const { user } = await openList();
    await user.click(await cancel());
    const answer = held(offline);
    server.next.set(CANCEL(id), answer.answer);
    const confirm = (await dialog()).getByRole('button', { name: 'Cancel invitation' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await (await dialog()).findByRole('button', { name: 'Cancelling…' });
    // It stays while the answer is on its way.
    await user.keyboard('{Escape}');
    await user.click((await dialog()).getByRole('button', { name: 'Go back' }));
    answer.release();
    expect((await (await dialog()).findByRole('alert')).textContent).toBe(GENERIC);
    expect(server.requests(CANCEL(id))).toHaveLength(1);

    // The error is gone when the question is opened again.
    await user.click((await dialog()).getByRole('button', { name: 'Go back' }));
    await user.click(await cancel());
    expect((await dialog()).queryByRole('alert')).toBeNull();
    await user.click((await dialog()).getByRole('button', { name: 'Cancel invitation' }));
    await expectMessage(`Invitation to ${NEW} cancelled.`);
  });

  it.each([
    [409, 'STALE_STATE'],
    [404, 'NOT_FOUND'],
    [403, 'FORBIDDEN'],
  ] as const)('%i %s: the list is loaded again', async (status, code) => {
    const { id } = server.invite(NEW, nasaq);
    const { user } = await openList();
    await user.click(await cancel());
    server.next.set(CANCEL(id), failure(status, code));
    await user.click((await dialog()).getByRole('button', { name: 'Cancel invitation' }));
    await expectMessage('This invitation has changed. The list is up to date now.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(server.requests(LIST)).toHaveLength(2);
  });

  it('the permission was taken away while the question was open', async () => {
    signInOmar();
    const invitation = server.invite(NEW, nasaq, { inviterId: server.omar.id });
    const { user } = await openList();
    await user.click(await cancel());
    server.allowInviting(server.omar, nasaq, false);
    await user.click((await dialog()).getByRole('button', { name: 'Cancel invitation' }));
    await title(CANNOT);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(invitation.status).toBe('pending');
  });

  it('another person signed in: nothing is cancelled', async () => {
    const invitation = server.invite(NEW, nasaq);
    const { user } = await openList();
    await user.click(await cancel());
    server.signedIn = server.omar;
    await user.click((await dialog()).getByRole('button', { name: 'Cancel invitation' }));
    await title(CANNOT);
    expect(screen.getByRole('alert').textContent).toContain('You are now signed in as Omar.');
    expect(invitation.status satisfies SentInvitation['status']).toBe('pending');
  });
});
