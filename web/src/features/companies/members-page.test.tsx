import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { companyPath } from '@/features/accounts/first-page.ts';
import {
  createTestServer,
  failure,
  held,
  membershipId,
  offline,
  openTab,
  type Answer,
} from './company-test-app.tsx';

const LIST = 'GET /api/members';
const GENERIC = 'Something went wrong. Try again.';

let server: ReturnType<typeof createTestServer>;
let nasaq: string;

beforeEach(() => {
  server = createTestServer();
  nasaq = server.addCompany('Nasaq', [
    [server.sara, 'ceo'],
    [server.omar, 'employee'],
  ]);
});

const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const main = () => within(screen.getByRole('main'));
const members = () => companyPath(nasaq, '/members');

/** jsdom shows the table and the cards together. The table is what a wide screen shows. */
const table = async (name = 'Members') => within(await screen.findByRole('table', { name }));
const rowsOf = async (name?: string) =>
  (await table(name))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
const cardsOf = (name = 'Members') =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((card) => card.textContent);

/** Everything that the drawings show, and a profile that nobody saved. */
function addPeople() {
  server.specialties.set(server.sara.id, ['backend', 'database']);
  server.specialties.set(server.omar.id, ['frontend', 'backend', 'mobile']);
  const yousef = server.addMember(nasaq, 'Yousef', 'employee');
  server.specialties.set(yousef.id, ['backend']);
  server.allowInviting(yousef, nasaq);
  server.addMember(nasaq, 'Reem', 'ceo');
  server.addMember(nasaq, 'Lina', 'employee').profileCompleted = false;
  server.addFormer(nasaq, 'Samer', { role: 'ceo' });
}

describe('the list', () => {
  it('shows everybody, and the former members in a part of their own (en)', async () => {
    addPeople();
    openTab(members());
    await title('Members');
    expect(await rowsOf()).toEqual([
      ['Name', 'Role', 'Specialties', 'Actions'],
      ['SSara (you)sara@example.com', 'CEO', 'BackendDatabase', ''],
      ['OOmaromar@example.com', 'Employee', 'Full-stackMobile', ''],
      ['YYousefyousef@example.com', 'EmployeeCan invite people', 'Backend', ''],
      ['RReemreem@example.com', 'CEO', 'Does not code', ''],
      ['LLinalina@example.com', 'Employee', 'Profile not completed', ''],
    ]);
    expect(await rowsOf('Former members')).toEqual([
      ['Name', 'Last role', 'Membership ended on'],
      ['SSamersamer@example.com', 'CEO', '12 Nov 2026'],
    ]);
    expect(cardsOf()).toEqual([
      'SSara (you)sara@example.comCEOBackendDatabase',
      'OOmaromar@example.comEmployeeFull-stackMobile',
      'YYousefyousef@example.comEmployeeBackendCan invite people',
      'RReemreem@example.comCEODoes not code',
      'LLinalina@example.comEmployeeProfile not completed',
    ]);
    expect(cardsOf('Former members')).toEqual([
      'SSamersamer@example.comLast role: CEOMembership ended on 12 Nov 2026',
    ]);
    expect(document.title).toBe('Members · Loopline');
  });

  it('the same in Arabic', async () => {
    addPeople();
    openTab(members(), { browser: 'ar' });
    await title('الأعضاء');
    expect(await rowsOf('الأعضاء')).toEqual([
      ['الاسم', 'الدور', 'التخصصات', 'الإجراءات'],
      ['SSara (أنت)sara@example.com', 'مدير تنفيذي', 'BackendDatabase', ''],
      ['OOmaromar@example.com', 'موظف', 'Full-stackMobile', ''],
      ['YYousefyousef@example.com', 'موظفيدعو أشخاصًا', 'Backend', ''],
      ['RReemreem@example.com', 'مدير تنفيذي', 'لا يبرمج', ''],
      ['LLinalina@example.com', 'موظف', 'لم يكمل الملف الشخصي', ''],
    ]);
    expect(await rowsOf('أعضاء سابقون')).toEqual([
      ['الاسم', 'آخر دور', 'انتهت العضوية في'],
      ['SSamersamer@example.com', 'مدير تنفيذي', '12 تشرين الثاني 2026'],
    ]);
    expect(cardsOf('أعضاء سابقون')).toEqual([
      'SSamersamer@example.comآخر دور: مدير تنفيذيتاريخ انتهاء العضوية: 12 تشرين الثاني 2026',
    ]);
  });

  it('nobody left: there is no second part', async () => {
    openTab(members());
    await table();
    expect(screen.queryByText('Former members')).toBeNull();
  });

  it('no connection: the title and the tabs stay, and "Try again" loads it', async () => {
    server.next.set(LIST, offline);
    const { user } = openTab(members());
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    await title('Members');
    expect(main().getByRole('link', { name: 'Invitations' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await table();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('the membership ends while it loads: says so, and shows nobody', async () => {
    const answer = held(failure(403, 'NOT_A_MEMBER'));
    server.next.set(LIST, answer.answer);
    openTab(members());
    await title('Members');
    await waitFor(() => {
      expect(server.requests(LIST)).toHaveLength(1);
    });
    server.endMembership(server.sara, nasaq);
    answer.release();
    await title('You are not a member of this company');
    expect(screen.queryByText('omar@example.com')).toBeNull();
  });
});

describe('the tabs and "Invite a person"', () => {
  it.each([
    ['en', 'Everyone who works at Nasaq.', /Invit/],
    ['ar', 'كل من يعمل في Nasaq.', /دعو/],
  ])('an employee without the permission has only the list (%s)', async (browser, text, invite) => {
    server.signedIn = server.omar;
    openTab(members(), { browser });
    await table(browser === 'ar' ? 'الأعضاء' : 'Members');
    expect(
      main().getByText((_, one) => one?.tagName === 'P' && one.textContent === text),
    ).toBeTruthy();
    expect(main().queryByRole('link', { name: invite })).toBeNull();
    expect(main().queryAllByRole('link')).toEqual([]);
  });

  it.each(['a CEO', 'an employee with the permission'])('%s goes to and fro', async (who) => {
    if (who !== 'a CEO') {
      server.signedIn = server.omar;
      server.allowInviting(server.omar, nasaq);
    }
    const { user, pathIs } = openTab(members());
    await table();
    const open = () => main().getByRole('link', { current: 'page' }).textContent;
    expect(open()).toBe('Members');
    expect(main().queryByText(/^Everyone/)).toBeNull();
    await user.click(main().getByRole('link', { name: 'Invitations' }));
    await pathIs(companyPath(nasaq, '/members/invitations'));
    await main().findByText('No invitations yet');
    expect(open()).toBe('Invitations');
    expect(document.title).toBe('Invitations · Loopline');
    await user.click(main().getByRole('link', { name: 'Members' }));
    await pathIs(members());
    await table();
    await user.click(main().getByRole('link', { name: 'Invite a person' }));
    await pathIs(companyPath(nasaq, '/members/invite'));
  });
});

describe('the permission to invite', () => {
  const ALLOW = () => `POST /api/members/${membershipId(server.omar.id)}/allow-inviting`;
  const STOP = () => `POST /api/members/${membershipId(server.omar.id)}/stop-inviting`;
  const dots = async (name = 'Actions for Omar') => (await table()).findByRole('button', { name });
  const choose = async (user: ReturnType<typeof openTab>['user'], text: string) => {
    await user.click(await dots());
    await user.click(await screen.findByRole('menuitem', { name: text }));
  };
  const badges = async () => (await table()).queryAllByText('Can invite people').length;

  it('a CEO gives it and takes it away, and the focus stays on the button', async () => {
    const { user } = openTab(members());
    await choose(user, 'Allow inviting people');
    const given = 'Omar can now invite people to the company as employees.';
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(given);
    });
    expect(server.requests(ALLOW())).toEqual([
      { request: ALLOW(), userId: server.sara.id, companyId: nasaq, body: undefined },
    ]);
    expect(await badges()).toBe(1);
    expect(document.activeElement).toBe(await dots());
    // The button can be far below the message.
    expect(server.scrolled).toHaveBeenCalledTimes(1);

    await choose(user, 'Stop allowing invitations');
    const taken = 'Omar can no longer invite people. Invitations already sent stay valid.';
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(taken);
    });
    expect(server.requests(STOP())).toHaveLength(1);
    expect(await badges()).toBe(0);
    expect(document.activeElement).toBe(await dots());
  });

  it('in Arabic', async () => {
    const { user } = openTab(members(), { browser: 'ar' });
    const press = async (text: string) => {
      await user.click((await table('الأعضاء')).getByRole('button', { name: 'إجراءات Omar' }));
      await user.click(await screen.findByRole('menuitem', { name: text }));
    };
    await press('السماح بدعوة أشخاص');
    await screen.findByText(
      (_, one) =>
        one?.tagName === 'P' &&
        one.textContent === 'أصبح بإمكان Omar دعوة أشخاص إلى الشركة بدور موظف.',
    );
    await press('إيقاف السماح بالدعوة');
    await screen.findByText(
      (_, one) =>
        one?.tagName === 'P' &&
        one.textContent === 'لم يعد بإمكان Omar دعوة أشخاص. الدعوات المرسلة تبقى صالحة.',
    );
  });

  it('with the keyboard only, and Escape changes nothing', async () => {
    const { user } = openTab(members());
    const button = await dots();
    button.focus();
    await user.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'Allow inviting people' });
    await waitFor(() => {
      expect(document.activeElement).toBe(item);
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(document.activeElement).toBe(button);
    });
    expect(server.requests(ALLOW())).toEqual([]);
    await user.keyboard('{Enter}');
    await screen.findByRole('menuitem', { name: 'Allow inviting people' });
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/^Omar can now/);
    });
  });

  it('a CEO has the button beside everybody, also beside themselves', async () => {
    addPeople();
    openTab(members());
    const names = (await table())
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(
      ['Sara', 'Omar', 'Yousef', 'Reem', 'Lina'].map((name) => `Actions for ${name}`),
    );
  });

  it.each([false, true])('an employee has no button (may invite: %s)', async (allowed) => {
    server.signedIn = server.omar;
    server.allowInviting(server.omar, nasaq, allowed);
    openTab(members());
    expect((await rowsOf())[0]).toEqual(['Name', 'Role', 'Specialties']);
    expect(main().queryByRole('button')).toBeNull();
  });

  it('while it is saved: says so, and nobody can send it twice', async () => {
    const answer = held(failure(500, 'INTERNAL'));
    server.next.set(ALLOW(), answer.answer);
    const { user } = openTab(members());
    await choose(user, 'Allow inviting people');
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe('Saving…');
    });
    await user.click(await dots());
    const item = await screen.findByRole('menuitem', { name: 'Allow inviting people' });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    await user.click(item);
    expect(server.requests(ALLOW())).toHaveLength(1);
    answer.release();
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    expect(screen.getByRole('status').textContent).toBe('');
    expect(await badges()).toBe(0);
  });

  it.each<[string, () => void, string, number]>([
    [
      'another CEO was faster',
      () => {
        server.allowInviting(server.omar, nasaq);
      },
      'Omar can already invite people.',
      1,
    ],
    [
      'the employee is a CEO now',
      () => {
        server.joinCompany(server.omar, nasaq, 'ceo');
      },
      'This member has changed. The list is now up to date.',
      0,
    ],
    [
      'the employee left',
      () => {
        server.endMembership(server.omar, nasaq);
      },
      'This member has changed. The list is now up to date.',
      0,
    ],
  ])('%s: loads the list again and says so', async (_name, change, text, shown) => {
    const { user } = openTab(members());
    await dots();
    change();
    await choose(user, 'Allow inviting people');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(text);
    expect(await badges()).toBe(shown);
    const button = (await table()).queryByRole('button', { name: 'Actions for Omar' });
    // Without the button the focus would be nowhere, so it is on the message.
    if (button) expect(document.activeElement).toBe(button);
    else expect(document.activeElement).toBe(alert.parentElement);
  });

  it('the CEO is an employee now: says so, and the buttons are gone', async () => {
    const { user } = openTab(members());
    await dots();
    server.joinCompany(server.sara, nasaq, 'employee');
    await choose(user, 'Allow inviting people');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Only a CEO can do this. The list is now up to date.',
    );
    expect(main().queryByRole('button')).toBeNull();
    expect(main().queryByRole('link', { name: 'Invitations' })).toBeNull();
  });

  it.each<[string, Answer]>([
    ['no connection', offline],
    ['an error of the server', failure(500, 'INTERNAL')],
  ])('%s: the message, and trying again works', async (_name, answer) => {
    server.next.set(ALLOW(), answer);
    const { user } = openTab(members());
    await choose(user, 'Allow inviting people');
    expect((await screen.findByRole('alert')).textContent).toBe(GENERIC);
    await choose(user, 'Allow inviting people');
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toMatch(/^Omar can now/);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('somebody else signed in in another tab: nothing is changed in their name', async () => {
    const reem = server.addMember(nasaq, 'Reem', 'ceo');
    const { user } = openTab(members());
    await dots();
    server.signedIn = reem;
    await choose(user, 'Allow inviting people');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'You are now signed in as Reem.',
    );
    expect(server.requests(ALLOW())[0]?.userId).toBe(server.sara.id);
    expect(await badges()).toBe(0);
  });
});

// For every action that has a question first.
type Tab = ReturnType<typeof openTab>['user'];
const dots = async (name: string) =>
  (await table()).findByRole('button', { name: `Actions for ${name}` });
const choose = async (user: Tab, name: string, text: string) => {
  await user.click(await dots(name));
  await user.click(await screen.findByRole('menuitem', { name: text }));
  return within(await screen.findByRole('alertdialog'));
};
const status = (text: string) =>
  waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe(text);
  });
const roles = async () => (await rowsOf()).slice(1).map((cells) => cells[1]);
const noWindow = () => {
  expect(screen.queryByRole('alertdialog')).toBeNull();
};

describe('promoting and demoting', () => {
  const requestOf = (change: string, user = server.omar) =>
    `POST /api/members/${membershipId(user.id)}/${change}`;
  it('the menu of each person', async () => {
    addPeople();
    const { user } = openTab(members());
    for (const [name, items] of [
      ['Sara', ['Change to employee', 'Leave the company']],
      ['Omar', ['Allow inviting people', 'Make CEO', 'End membership']],
      ['Yousef', ['Stop allowing invitations', 'Make CEO', 'End membership']],
      ['Reem', ['Change to employee', 'End membership']],
    ] as const) {
      await user.click(await dots(name));
      await screen.findByRole('menu');
      expect(screen.getAllByRole('menuitem').map((one) => one.textContent)).toEqual(items);
      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('menu')).toBeNull();
      });
    }
  });

  it('promotes after a question, and the focus goes back to the button', async () => {
    server.allowInviting(server.omar, nasaq);
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'Make CEO');
    expect(question.getByRole('heading').textContent).toBe('Make Omar a CEO?');
    expect(question.getByText(/^They will be able to do everything you can/)).toBeTruthy();
    expect(question.queryByText(/Pending invitations/)).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(question.getByRole('button', { name: 'Cancel' }));
    });
    expect(server.requests(requestOf('promote'))).toEqual([]);
    await user.click(question.getByRole('button', { name: 'Make CEO' }));
    await status('Omar is now a CEO.');
    noWindow();
    expect(server.requests(requestOf('promote'))).toEqual([
      {
        request: requestOf('promote'),
        userId: server.sara.id,
        companyId: nasaq,
        body: undefined,
      },
    ]);
    expect(await roles()).toEqual(['CEO', 'CEO']);
    const button = await dots('Omar');
    await waitFor(() => {
      expect(document.activeElement).toBe(button);
    });
  });

  it('demotes another CEO', async () => {
    server.addMember(nasaq, 'Reem', 'ceo');
    const { user } = openTab(members());
    const question = await choose(user, 'Reem', 'Change to employee');
    expect(question.getByRole('heading').textContent).toBe('Change Reem to employee?');
    expect(
      question.getByText('Pending invitations they sent for the CEO role are cancelled.'),
    ).toBeTruthy();
    await user.click(question.getByRole('button', { name: 'Change to employee' }));
    await status('Reem is now an employee.');
    expect(await roles()).toEqual(['CEO', 'Employee', 'Employee']);
  });

  it('demotes yourself: the buttons and the tabs are gone, and the focus is on the message', async () => {
    server.addMember(nasaq, 'Reem', 'ceo');
    const { user } = openTab(members());
    const question = await choose(user, 'Sara', 'Change to employee');
    expect(question.getByRole('heading').textContent).toBe('Change yourself to employee?');
    expect(
      question.getByText('Pending invitations you sent for the CEO role are cancelled.'),
    ).toBeTruthy();
    await user.click(question.getByRole('button', { name: 'Change myself' }));
    await status('You are now an employee.');
    await waitFor(() => {
      expect(main().queryByRole('button')).toBeNull();
      expect(document.activeElement?.textContent).toBe('You are now an employee.');
    });
    expect(main().queryByRole('link', { name: 'Invitations' })).toBeNull();
    noWindow();
  });

  it('the only CEO: says so, and there is nothing to send again', async () => {
    const { user } = openTab(members());
    const question = await choose(user, 'Sara', 'Change to employee');
    await user.click(question.getByRole('button', { name: 'Change myself' }));
    await screen.findByRole('heading', { name: 'You are the only CEO' });
    const only = within(screen.getByRole('alertdialog'));
    expect(only.getByText(/^A company needs at least one CEO/)).toBeTruthy();
    expect(only.getAllByRole('button').map((one) => one.textContent)).toEqual(['Close']);
    // Not on this page: it is open already.
    expect(only.queryByRole('link')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(only.getByRole('button', { name: 'Close' }));
    });
    await user.click(only.getByRole('button', { name: 'Close' }));
    noWindow();
    const button = await dots('Sara');
    await waitFor(() => {
      expect(document.activeElement).toBe(button);
    });
    expect(await roles()).toEqual(['CEO', 'Employee']);
  });

  it.each([
    [
      'Omar',
      'ترقية إلى مدير تنفيذي',
      'ترقية Omar إلى مدير تنفيذي؟',
      'ترقية',
      'أصبح دور Omar الآن: مدير تنفيذي.',
    ],
    [
      'Reem',
      'تنزيل إلى موظف',
      'تنزيل Reem إلى موظف؟',
      'تنزيل إلى موظف',
      'أصبح دور Reem الآن: موظف.',
    ],
    ['Sara', 'تنزيل إلى موظف', 'تنزيل نفسك إلى موظف؟', 'تنزيل نفسي', 'دورك الآن: موظف.'],
  ])('in Arabic: %s', async (name, item, heading, confirm, done) => {
    server.addMember(nasaq, 'Reem', 'ceo');
    const { user } = openTab(members(), { browser: 'ar' });
    const button = (await table('الأعضاء')).getByRole('button', { name: `إجراءات ${name}` });
    await user.click(button);
    await user.click(await screen.findByRole('menuitem', { name: item }));
    const question = within(await screen.findByRole('alertdialog'));
    expect(question.getByRole('heading').textContent).toBe(heading);
    await user.click(question.getByRole('button', { name: confirm }));
    await status(done);
  });

  it('with the keyboard only, and Escape or Cancel changes nothing', async () => {
    const { user } = openTab(members());
    const button = await dots('Omar');
    const ask = async () => {
      button.focus();
      await user.keyboard('{Enter}');
      await screen.findByRole('menuitem', { name: 'Make CEO' });
      await user.keyboard('{ArrowDown}{Enter}');
      const cancel = await screen.findByRole('button', { name: 'Cancel' });
      await waitFor(() => {
        expect(document.activeElement).toBe(cancel);
      });
    };
    for (const key of ['{Escape}', '{Enter}']) {
      await ask();
      await user.keyboard(key);
      await waitFor(() => {
        noWindow();
        expect(document.activeElement).toBe(button);
      });
    }
    expect(server.requests(requestOf('promote'))).toEqual([]);
    await ask();
    await user.keyboard('{Tab}{Enter}');
    await status('Omar is now a CEO.');
  });

  it('while it is saved: the window stays, and nobody can send it twice', async () => {
    const answer = held(failure(500, 'INTERNAL'));
    server.next.set(requestOf('promote'), answer.answer);
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'Make CEO');
    await user.click(question.getByRole('button', { name: 'Make CEO' }));
    const saving = await question.findByRole('button', { name: 'Saving…' });
    await user.click(saving);
    await user.keyboard('{Escape}');
    expect(server.requests(requestOf('promote'))).toHaveLength(1);
    answer.release();
    // The error is in the window, where sending again is one click.
    expect((await question.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(question.getByRole('button', { name: 'Make CEO' }));
    await status('Omar is now a CEO.');
  });

  it.each<[string, () => void, string]>([
    [
      'another CEO was faster',
      () => {
        server.joinCompany(server.omar, nasaq, 'ceo');
      },
      'This member has changed. The list is now up to date.',
    ],
    [
      'the person left',
      () => {
        server.endMembership(server.omar, nasaq);
      },
      'This member has changed. The list is now up to date.',
    ],
    [
      'you are an employee now',
      () => {
        server.joinCompany(server.sara, nasaq, 'employee');
      },
      'Only a CEO can do this. The list is now up to date.',
    ],
  ])('%s: the window closes, and the page says so', async (_name, change, text) => {
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'Make CEO');
    change();
    await user.click(question.getByRole('button', { name: 'Make CEO' }));
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    noWindow();
    // Never nowhere.
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
    });
  });

  it('you are not a member any more: the page says that', async () => {
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'Make CEO');
    server.endMembership(server.sara, nasaq);
    await user.click(question.getByRole('button', { name: 'Make CEO' }));
    await title('You are not a member of this company');
    noWindow();
  });

  it('somebody else signed in in another tab: nothing is changed in their name', async () => {
    const reem = server.addMember(nasaq, 'Reem', 'ceo');
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'Make CEO');
    server.signedIn = reem;
    await user.click(question.getByRole('button', { name: 'Make CEO' }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('You are now signed in as Reem.');
    });
    noWindow();
    expect(await roles()).toEqual(['CEO', 'Employee', 'CEO']);
  });
});

describe('ending a membership', () => {
  const END = () => `POST /api/members/${membershipId(server.omar.id)}/end`;
  const ALWAYS = [
    'They lose access to the company right away.',
    'Their Loopline account stays theirs, and their name stays in the list of former members.',
  ];
  const CANCELLED = 'Pending invitations they sent for the CEO role are cancelled.';
  const STAY = 'Employee invitations they sent stay valid. You can cancel them from Invitations.';

  it.each<[string, string, string[]]>([
    ['an employee', 'Omar', ALWAYS],
    ['an employee who can invite', 'Yousef', [...ALWAYS, STAY]],
    ['a CEO', 'Reem', [...ALWAYS, CANCELLED, STAY]],
  ])('says what happens: %s', async (_name, name, items) => {
    addPeople();
    const { user } = openTab(members());
    const question = await choose(user, name, 'End membership');
    expect(question.getByRole('heading').textContent).toBe(`End the membership of ${name}?`);
    expect(question.getAllByRole('listitem').map((one) => one.textContent)).toEqual(items);
    expect(question.getByText('To come back, they will need a new invitation.')).toBeTruthy();
  });

  it('ends it: the person is a former member, and the focus is on the message', async () => {
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'End membership');
    await user.click(question.getByRole('button', { name: 'End membership' }));
    await status("Omar's membership has ended.");
    noWindow();
    expect(server.requests(END())).toEqual([
      { request: END(), userId: server.sara.id, companyId: nasaq, body: undefined },
    ]);
    expect((await rowsOf()).slice(1).map((cells) => cells[0])).toEqual([
      'SSara (you)sara@example.com',
    ]);
    expect((await rowsOf('Former members')).slice(1)).toEqual([
      ['OOmaromar@example.com', 'Employee', '2 Jan 2027'],
    ]);
    await waitFor(() => {
      expect(document.activeElement?.textContent).toBe("Omar's membership has ended.");
    });
  });

  it('in Arabic, and nobody is assumed to be a man or a woman', async () => {
    server.addMember(nasaq, 'Reem', 'ceo');
    const { user } = openTab(members(), { browser: 'ar' });
    await user.click((await table('الأعضاء')).getByRole('button', { name: 'إجراءات Reem' }));
    await user.click(await screen.findByRole('menuitem', { name: 'إنهاء العضوية' }));
    const question = within(await screen.findByRole('alertdialog'));
    expect(question.getByRole('heading').textContent).toBe('إنهاء عضوية Reem؟');
    expect(question.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      'يفقد هذا الشخص الوصول إلى الشركة فورًا.',
      'يبقى حساب هذا الشخص في Loopline له، ويبقى اسمه في قائمة الأعضاء السابقين.',
      'تُلغى الدعوات المعلّقة التي أرسلها هذا الشخص بدور مدير تنفيذي.',
      'تبقى الدعوات التي أرسلها هذا الشخص بدور موظف صالحة، ويمكنك إلغاؤها من صفحة الدعوات.',
    ]);
    await user.click(question.getByRole('button', { name: 'إنهاء العضوية' }));
    await status('انتهت عضوية Reem.');
  });

  it('another CEO was faster: the list is loaded again', async () => {
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'End membership');
    server.endMembership(server.omar, nasaq);
    await user.click(question.getByRole('button', { name: 'End membership' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This member has changed. The list is now up to date.',
    );
    expect(await rowsOf('Former members')).toHaveLength(2);
  });

  it('no connection: the window stays, and trying again works', async () => {
    server.next.set(END(), offline);
    const { user } = openTab(members());
    const question = await choose(user, 'Omar', 'End membership');
    await user.click(question.getByRole('button', { name: 'End membership' }));
    expect((await question.findByRole('alert')).textContent).toBe(GENERIC);
    await user.click(question.getByRole('button', { name: 'End membership' }));
    await status("Omar's membership has ended.");
  });
});
