import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { companyPath } from '@/features/accounts/first-page.ts';
import { createTestServer, failure, held, offline, openTab } from './company-test-app.tsx';

const LEAVE = 'POST /api/company/leave';
const ME = 'GET /api/auth/me';
const NOT_A_MEMBER = 'You are not a member of this company';

let server: ReturnType<typeof createTestServer>;
let nasaq: string;

beforeEach(() => {
  server = createTestServer();
  nasaq = server.addCompany('Nasaq', [
    [server.sara, 'ceo'],
    [server.omar, 'employee'],
  ]);
  server.signedIn = server.omar;
});

type User = ReturnType<typeof openTab>['user'];
const profile = () => companyPath(nasaq, '/profile');
// The first page of the file takes longer.
const leaveButton = () =>
  screen.findByRole('button', { name: 'Leave the company' }, { timeout: 5_000 });
const openQuestion = async (user: User) => {
  await user.click(await leaveButton());
  return within(await screen.findByRole('alertdialog'));
};
const confirm = async (user: User) => {
  const question = await openQuestion(user);
  await user.click(question.getByRole('button', { name: 'Leave the company' }));
};

/** Everything that was on the page at any moment until `stop`. */
function watchPage() {
  const seen: string[] = [];
  const observer = new MutationObserver(() => seen.push(document.body.textContent));
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    return seen.join('\n');
  };
}

describe('leaving from the profile', () => {
  it('only inside a company, as the last part', async () => {
    const { view } = openTab(profile());
    await leaveButton();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((one) => one.textContent);
    expect(headings).toEqual(['Password', 'Leave the company']);
    expect(screen.getByText(/^You lose access to/).textContent).toBe(
      'You lose access to Nasaq right away. Your Loopline account stays yours.',
    );
    view.unmount();

    server.omar.profileCompleted = false;
    openTab('/profile');
    await screen.findByRole('button', { name: 'Continue' });
    expect(screen.queryByRole('button', { name: 'Leave the company' })).toBeNull();
  });

  it('says what happens, and Cancel changes nothing', async () => {
    const { user } = openTab(profile());
    const question = await openQuestion(user);
    expect(question.getByRole('heading').textContent).toBe('Leave Nasaq?');
    expect(question.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      'You lose access to the company and its teams right away.',
      'Your Loopline account stays yours, and your name stays in the list of former members.',
    ]);
    expect(question.getByText('To come back, you will need a new invitation.')).toBeTruthy();
    await user.click(question.getByRole('button', { name: 'Cancel' }));
    const button = await leaveButton();
    await waitFor(() => {
      expect(document.activeElement).toBe(button);
    });
    expect(server.requests(LEAVE)).toEqual([]);
  });

  it('without another company: the choice page, and the message once', async () => {
    const { user, router, queryClient, pathIs, view } = openTab(profile(), { strict: true });
    const stop = watchPage();
    await confirm(user);
    await pathIs('/start');
    const message = await screen.findByText(/^You left/);
    expect(message.textContent).toBe('You left Nasaq.');
    await waitFor(() => {
      expect(document.activeElement?.textContent).toBe('You left Nasaq.');
    });
    expect(stop()).not.toContain(NOT_A_MEMBER);
    expect(server.requests(LEAVE)).toEqual([
      { request: LEAVE, userId: server.omar.id, companyId: nasaq, body: undefined },
    ]);
    // Back does not return to the page of the company, and nothing of it is remembered.
    expect(router.state.historyAction).toBe('REPLACE');
    await waitFor(() => {
      expect(queryClient.getQueryCache().findAll({ queryKey: ['company', nasaq] })).toEqual([]);
    });

    await user.click(screen.getByRole('link', { name: /^Create a company/ }));
    await pathIs('/companies/new');
    await router.navigate('/start');
    await screen.findByRole('heading', { name: 'How do you want to start?' });
    expect(screen.queryByText(/^You left/)).toBeNull();
    view.unmount();
  });

  it('with another company: that one opens, with the message', async () => {
    const other = server.addCompany('Other', [[server.omar, 'employee']]);
    server.omar.companyId = nasaq;
    const { user, pathIs } = openTab(profile());
    const stop = watchPage();
    await confirm(user);
    await pathIs(companyPath(other));
    await screen.findByRole('heading', { level: 1, name: 'Welcome to Other' });
    expect(screen.getByText(/^You left/).textContent).toBe('You left Nasaq.');
    expect(stop()).not.toContain(NOT_A_MEMBER);
  });

  it('no answer about the next company: the start page asks again', async () => {
    const other = server.addCompany('Other', [[server.omar, 'employee']]);
    server.omar.companyId = nasaq;
    const { user, pathIs } = openTab(profile());
    const question = await openQuestion(user);
    server.next.set(ME, offline);
    await user.click(question.getByRole('button', { name: 'Leave the company' }));
    await pathIs(companyPath(other));
    expect(server.requests(LEAVE)).toHaveLength(1);
  });

  it('no connection: the window stays, and trying again works', async () => {
    server.next.set(LEAVE, offline);
    const { user, pathIs } = openTab(profile());
    await confirm(user);
    const question = within(await screen.findByRole('alertdialog'));
    expect((await question.findByRole('alert')).textContent).toBe(
      'Something went wrong. Try again.',
    );
    await user.click(question.getByRole('button', { name: 'Leave the company' }));
    await pathIs('/start');
  });

  it('two clicks send one request', async () => {
    const waiting = held(() => Promise.resolve(Response.json({})));
    server.next.set(LEAVE, waiting.answer);
    const { user, pathIs } = openTab(profile());
    await confirm(user);
    const question = within(await screen.findByRole('alertdialog'));
    await user.click(question.getByRole('button', { name: 'Saving…' }));
    expect(server.requests(LEAVE)).toHaveLength(1);
    server.endMembership(server.omar, nasaq);
    waiting.release();
    await pathIs('/start');
  });

  it('a CEO was faster: not a member', async () => {
    const { user } = openTab(profile());
    const question = await openQuestion(user);
    server.endMembership(server.omar, nasaq);
    await user.click(question.getByRole('button', { name: 'Leave the company' }));
    await screen.findByRole('heading', { level: 1, name: NOT_A_MEMBER });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('somebody else signed in from another tab: nobody leaves', async () => {
    const { user } = openTab(profile());
    const question = await openQuestion(user);
    server.signedIn = server.sara;
    await user.click(question.getByRole('button', { name: 'Leave the company' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(server.requests(LEAVE).map(({ userId }) => userId)).toEqual([server.omar.id]);
    expect(server.sara.companyId).toBe(nasaq);
  });
});

describe('a CEO', () => {
  const CANCELLED = 'Pending invitations you sent for the CEO role are cancelled.';
  const LAST = 'You are the only CEO';
  beforeEach(() => {
    server.signedIn = server.sara;
  });

  it('the only one cannot leave, and goes to the members from the profile', async () => {
    const { user, pathIs } = openTab(profile());
    const question = await openQuestion(user);
    expect(question.getByText(CANCELLED)).toBeTruthy();
    await user.click(question.getByRole('button', { name: 'Leave the company' }));
    await screen.findByRole('heading', { name: LAST });
    await user.click(screen.getByRole('button', { name: 'Go to members' }));
    await pathIs(companyPath(nasaq, '/members'));
    await screen.findByRole('table', { name: 'Members' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('from the list of members: the same, without the button to where they are', async () => {
    const { user } = openTab(companyPath(nasaq, '/members'));
    const list = within(await screen.findByRole('table', { name: 'Members' }));
    await user.click(list.getByRole('button', { name: 'Actions for Sara' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Leave the company' }));
    const question = within(await screen.findByRole('alertdialog'));
    await user.click(question.getByRole('button', { name: 'Leave the company' }));
    await screen.findByRole('heading', { name: LAST });
    expect(screen.queryByRole('button', { name: 'Go to members' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Actions for Sara');
    });
  });

  it('with another CEO they leave, in Arabic', async () => {
    server.addMember(nasaq, 'Reem', 'ceo');
    const { user, pathIs } = openTab(companyPath(nasaq, '/members'), { browser: 'ar' });
    const list = within(await screen.findByRole('table', { name: 'الأعضاء' }));
    await user.click(list.getByRole('button', { name: 'إجراءات Sara' }));
    await user.click(await screen.findByRole('menuitem', { name: 'مغادرة الشركة' }));
    const question = within(await screen.findByRole('alertdialog'));
    expect(question.getByRole('heading').textContent).toBe('مغادرة Nasaq؟');
    await user.click(question.getByRole('button', { name: 'مغادرة الشركة' }));
    await pathIs('/start');
    expect((await screen.findByText(/^غادرت/)).textContent).toBe('غادرت Nasaq.');
  });

  it('an error of the server stays in the window, and is gone when it opens again', async () => {
    server.next.set(LEAVE, failure(500, 'INTERNAL'));
    const { user } = openTab(profile());
    await confirm(user);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const question = await openQuestion(user);
    expect(question.queryByRole('alert')).toBeNull();
  });
});
