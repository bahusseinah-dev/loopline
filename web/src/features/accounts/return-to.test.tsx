import { act, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestServer, openTab as openAnyTab } from '@/features/companies/company-test-app.tsx';
import { companyPath } from './first-page.ts';
import { HAD_USER_KEY, CURRENT_USER_KEY } from './session.ts';

const ENDED = 'Your session has ended. Sign in again.';

let server: ReturnType<typeof createTestServer>;
let nasaq: string;
let other: string;
let profile: string;
let closeTab: () => void;

beforeEach(() => {
  server = createTestServer();
  nasaq = server.addCompany('Nasaq', [[server.sara, 'ceo']]);
  other = server.addCompany('Other', [[server.omar, 'ceo']]);
  profile = companyPath(nasaq, '/profile');
});

function openTab(...options: Parameters<typeof openAnyTab>) {
  const tab = openAnyTab(...options);
  closeTab = tab.view.unmount;
  return tab;
}
type Tab = ReturnType<typeof openTab>;

/** A refresh keeps only the address and the router's state. */
function refresh({ router }: Tab): Tab {
  closeTab();
  return openTab(router.state.location);
}

async function signIn({ user }: Tab, name: 'sara' | 'omar') {
  const email = await screen.findByLabelText('Email');
  await user.clear(email);
  await user.type(email, `${name}@example.com`);
  await user.type(screen.getByLabelText('Password'), 'camel under the moon{Enter}');
}

async function openVisitorTab(path: string) {
  server.signedIn = undefined;
  const tab = openTab(path);
  await tab.pathIs('/sign-in');
  return tab;
}

/** Sara reads her profile, and her session ends there. */
async function endSessionOfSara() {
  const tab = openTab(profile);
  await screen.findByRole('button', { name: 'Save' });
  server.signedIn = undefined;
  await act(() => tab.queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY }));
  await screen.findByText(ENDED);
  return tab;
}

async function signOut({ user }: Tab) {
  await user.click(await screen.findByRole('button', { name: 'Account menu' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
  await screen.findByLabelText('Email');
}

describe('a visitor who opened a link', () => {
  it('returns to the whole address, which is never in the address of the sign-in page', async () => {
    const tab = await openVisitorTab(`${profile}?from=email#main`);
    const { search, hash } = tab.router.state.location;
    expect([search, hash]).toEqual(['', '']);
    await signIn(tab, 'sara');
    await tab.pathIs(profile);
    expect(tab.router.state.location).toMatchObject({ search: '?from=email', hash: '#main' });
    // So Back does not lead to the sign-in page.
    expect(tab.router.state.historyAction).toBe('REPLACE');
  });

  it('also through the code page, and after a refresh of both pages', async () => {
    server.knownDevice = false;
    let tab = refresh(await openVisitorTab(profile));
    await signIn(tab, 'sara');
    await tab.pathIs('/sign-in/code');
    tab = refresh(tab);
    await tab.user.type(await screen.findByLabelText('Code'), '123456{Enter}');
    await tab.pathIs(profile);
  });

  it('also after going back from the code page, and after looking at sign-up', async () => {
    server.knownDevice = false;
    const tab = await openVisitorTab(profile);
    await signIn(tab, 'sara');
    await tab.pathIs('/sign-in/code');
    await tab.user.click(await screen.findByRole('link', { name: 'Back to sign in' }));
    await tab.user.click(await screen.findByRole('link', { name: 'Create an account' }));
    await tab.pathIs('/sign-up');
    await tab.user.click(await screen.findByRole('link', { name: 'Sign in' }));
    await tab.pathIs('/sign-in');
    server.knownDevice = true;
    await signIn(tab, 'sara');
    await tab.pathIs(profile);
  });

  it('a link to a company of somebody else: the message, and nothing of the company', async () => {
    const tab = await openVisitorTab(profile);
    await signIn(tab, 'omar');
    await screen.findByRole('heading', { name: 'You are not a member of this company' });
    expect(document.body.textContent).not.toContain('Nasaq');
  });

  it('an address of another site in the state is not used', async () => {
    server.signedIn = undefined;
    const tab = openTab({
      pathname: '/sign-in',
      state: { returnTo: { path: '//example.com/companies' } },
    });
    await signIn(tab, 'sara');
    await tab.pathIs(companyPath(nasaq));
  });

  it('a broken page to return to does not take the email with it', async () => {
    server.signedIn = undefined;
    const tab = openTab({ pathname: '/sign-in', state: { email: 'a@example.com', returnTo: 5 } });
    expect((await screen.findByLabelText<HTMLInputElement>('Email')).value).toBe('a@example.com');
    await signIn(tab, 'sara');
    await tab.pathIs(companyPath(nasaq));
  });
});

describe('the missing steps come first', () => {
  it('no company: the choice page', async () => {
    const tab = await openVisitorTab(profile);
    server.endMembership(server.sara, nasaq);
    await signIn(tab, 'sara');
    await tab.pathIs('/start');
  });

  it('no saved profile: the profile, and then the company and not the old address', async () => {
    const tab = await openVisitorTab('/companies/new');
    server.sara.profileCompleted = false;
    await signIn(tab, 'sara');
    await tab.pathIs('/profile');
    await tab.user.click(await screen.findByRole('checkbox', { name: 'Backend' }));
    await tab.user.click(screen.getByRole('button', { name: 'Continue' }));
    await tab.pathIs(companyPath(nasaq));
  });
});

describe('after the session ended', () => {
  it('the same person returns to the page', async () => {
    const tab = await endSessionOfSara();
    await signIn(tab, 'sara');
    await tab.pathIs(profile);
  });

  it.each(['at once', 'after a refresh'])('another person opens their own: %s', async (when) => {
    let tab = await endSessionOfSara();
    if (when === 'after a refresh') tab = refresh(tab);
    await signIn(tab, 'omar');
    await tab.pathIs(companyPath(other));
    await screen.findByRole('heading', { name: 'Welcome to Other' });
  });

  it('another person who needs the code opens their own', async () => {
    server.knownDevice = false;
    const tab = await endSessionOfSara();
    await signIn(tab, 'omar');
    await tab.user.type(await screen.findByLabelText('Code'), '123456{Enter}');
    await tab.pathIs(companyPath(other));
  });

  it('another person who signs in from another tab opens their own here too', async () => {
    const tab = await endSessionOfSara();
    server.signedIn = server.omar;
    await act(() => tab.queryClient.refetchQueries({ queryKey: CURRENT_USER_KEY }));
    await tab.pathIs(companyPath(other));
  });
});

describe('after signing out', () => {
  it('nothing is remembered, also not for the same person', async () => {
    const tab = openTab(profile);
    await signOut(tab);
    expect(tab.router.state.location.state).toBeNull();
    await signIn(tab, 'sara');
    await tab.pathIs(companyPath(nasaq));
  });

  it('in another tab: this tab remembers nothing either', async () => {
    const tab = openTab(profile);
    await screen.findByRole('button', { name: 'Save' });
    server.signedIn = undefined;
    const channel = new BroadcastChannel('loopline-sign-out');
    channel.postMessage(server.sara.id);
    channel.close();
    await tab.pathIs('/sign-in');
    await signIn(tab, 'omar');
    await tab.pathIs(companyPath(other));
  });

  it('Back opens a page of the first person, and the next one still opens their own', async () => {
    const tab = openTab(companyPath(nasaq));
    await tab.user.click(await screen.findByRole('link', { name: 'your profile' }));
    await signOut(tab);
    await act(() => tab.router.navigate(-1));
    await waitFor(() => {
      expect(tab.router.state.historyAction).toBe('REPLACE');
    });
    await signIn(tab, 'omar');
    await tab.pathIs(companyPath(other));
  });

  it('this does not end after five minutes, as other things that no page reads', async () => {
    const tab = openTab(profile);
    await signOut(tab);
    const [flag] = tab.queryClient.getQueryCache().findAll({ queryKey: HAD_USER_KEY });
    expect(flag?.gcTime).toBe(Infinity);
  });
});
