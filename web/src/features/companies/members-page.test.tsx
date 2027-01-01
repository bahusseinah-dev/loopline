import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { companyPath } from '@/features/accounts/first-page.ts';
import { createTestServer, failure, held, offline, openTab } from './company-test-app.tsx';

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
      ['Name', 'Role', 'Specialties'],
      ['SSara (you)sara@example.com', 'CEO', 'BackendDatabase'],
      ['OOmaromar@example.com', 'Employee', 'Full-stackMobile'],
      ['YYousefyousef@example.com', 'EmployeeCan invite people', 'Backend'],
      ['RReemreem@example.com', 'CEO', 'Does not code'],
      ['LLinalina@example.com', 'Employee', 'Profile not completed'],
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
      ['الاسم', 'الدور', 'التخصصات'],
      ['SSara (أنت)sara@example.com', 'مدير تنفيذي', 'BackendDatabase'],
      ['OOmaromar@example.com', 'موظف', 'Full-stackMobile'],
      ['YYousefyousef@example.com', 'موظفيدعو أشخاصًا', 'Backend'],
      ['RReemreem@example.com', 'مدير تنفيذي', 'لا يبرمج'],
      ['LLinalina@example.com', 'موظف', 'لم يكمل الملف الشخصي'],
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
