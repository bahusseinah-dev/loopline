import { expect } from './fixtures.ts';

// Not a secret, and the same default as compose.yaml. Set it if yours is different in .env.
const MAILPIT_URL = `http://127.0.0.1:${process.env.MAILPIT_UI_PORT ?? '8025'}`;

type Email = { Subject: string; Text: string };

// fetch and not Playwright's `request`: that one would put the answers into the trace.
async function getJson(path: string): Promise<unknown> {
  const response = await fetch(`${MAILPIT_URL}${path}`);
  if (!response.ok) throw new Error(`Mailpit answered ${String(response.status)}`);
  return response.json();
}

/**
 * Waits until this address has `count` emails, and reads the newest. Never delete anything here: the inbox is also the
 * developer's, and Mailpit deletes every email when it gets an empty list.
 */
async function readEmail(to: string, count: number): Promise<Email> {
  const query = encodeURIComponent(`to:"${to}"`);
  let ids: string[] = [];
  await expect
    .poll(
      async () => {
        const found = (await getJson(`/api/v1/search?query=${query}`)) as {
          messages: { ID: string }[];
        };
        ids = found.messages.map((message) => message.ID);
        return ids.length;
      },
      { message: `email number ${String(count)} arrives in Mailpit` },
    )
    .toBe(count);
  // Mailpit lists the newest first.
  return (await getJson(`/api/v1/message/${ids[0] ?? ''}`)) as Email;
}

/** The subject shows what the email is for, and its language. */
export async function readCodeEmail(
  to: string,
  count = 1,
): Promise<{ subject: string; code: string }> {
  const email = await readEmail(to, count);
  const code = /^\d{6}(?=\r?$)/m.exec(email.Text)?.[0];
  if (code === undefined) throw new Error('the email has no line with a 6-digit code');
  return { subject: email.Subject, code };
}

/** The button of an invitation. Its secret part belongs to the database of the browser tests. */
export async function readInvitationLink(
  to: string,
  count = 1,
): Promise<{ subject: string; link: string }> {
  const email = await readEmail(to, count);
  const link = /^https?:\/\/\S+\/invitations#\S+(?=\r?$)/m.exec(email.Text)?.[0];
  if (link === undefined) throw new Error('the email has no invitation link');
  return { subject: email.Subject, link };
}

/** For an email without a code. */
export async function readSubject(to: string, count: number): Promise<string> {
  return (await readEmail(to, count)).Subject;
}
