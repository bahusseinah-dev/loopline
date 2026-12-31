import { randomUUID } from 'node:crypto';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { z } from 'zod';
import { renderCodeEmail } from './code-email.ts';
import { renderInvitationEmail } from './invitation-email.ts';
import { EmailSendError } from './email-sender.ts';
import { createSmtpSender } from './smtp-sender.ts';

const FROM = 'Loopline <no-reply@loopline.test>';
const mailpit = inject('mailpit');
const mailpitUrl = `http://${mailpit.host}:${String(mailpit.uiPort)}`;

const searchSchema = z.object({ messages: z.array(z.object({ ID: z.string() })) });
const messageSchema = z.object({
  From: z.object({ Name: z.string(), Address: z.string() }),
  To: z.array(z.object({ Address: z.string() })),
  ReplyTo: z.array(z.object({ Address: z.string() })),
  Bcc: z.array(z.unknown()),
  Subject: z.string(),
  HTML: z.string(),
  Text: z.string(),
});

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(`${mailpitUrl}${path}`);
  if (!response.ok) throw new Error(`Mailpit answered ${String(response.status)}`);
  return response.json();
}

async function readFromMailpit(to: string): Promise<z.infer<typeof messageSchema>> {
  const query = encodeURIComponent(`to:"${to}"`);
  const id = await vi.waitFor(async () => {
    const { messages } = searchSchema.parse(await getJson(`/api/v1/search?query=${query}`));
    expect(messages).toHaveLength(1);
    return messages[0]?.ID ?? '';
  });
  return messageSchema.parse(await getJson(`/api/v1/message/${id}`));
}

const lines = (text: string) => text.replaceAll('\r\n', '\n').trim();

describe('SMTP sender with the real Mailpit', () => {
  beforeAll(async () => {
    const ready = await fetch(`${mailpitUrl}/readyz`).then(
      (response) => response.ok,
      () => false,
    );
    if (!ready) {
      throw new Error(
        'Cannot reach Mailpit. Is Docker running? Start it with: docker compose up -d',
      );
    }
  });

  // A new address each time, so the test finds its own email and never has to empty the inbox.
  it.each(['ar', 'en'] as const)('delivers the code email (%s)', async (locale) => {
    const to = `test-${randomUUID()}@example.com`;
    const content = renderCodeEmail({ purpose: 'sign_up', locale, code: '048213' });
    const sender = createSmtpSender({ host: mailpit.host, port: mailpit.smtpPort, from: FROM });

    await sender.send({ ...content, to }, AbortSignal.timeout(2_500));

    const received = await readFromMailpit(to);
    expect(received.From).toEqual({ Name: 'Loopline', Address: 'no-reply@loopline.test' });
    expect(received.To.map((person) => person.Address)).toEqual([to]);
    expect(received.Subject).toBe(content.subject);
    expect(lines(received.HTML)).toBe(lines(content.html));
    expect(lines(received.Text)).toBe(lines(content.text));
  });

  it.each(['ar', 'en'] as const)(
    'delivers the invitation, from the inviter (%s)',
    async (locale) => {
      const to = `test-${randomUUID()}@example.com`;
      const content = renderInvitationEmail({
        kind: 'new',
        locale,
        // What the rules for names refuse, in case it ever gets here.
        inviter: {
          name: 'سارة "S" <x@evil.example>\r\nBcc: y@evil.example',
          email: 'sara@example.com',
        },
        companyName: 'Nasaq\r\nBcc: z@evil.example',
        message: 'Hello\nOmar',
        link: 'https://app.loopline.test/invitations#token',
      });
      const sender = createSmtpSender({ host: mailpit.host, port: mailpit.smtpPort, from: FROM });

      await sender.send({ ...content, to }, AbortSignal.timeout(2_500));

      const received = await readFromMailpit(to);
      expect(received.From).toEqual({ Name: content.fromName, Address: 'no-reply@loopline.test' });
      expect(received.ReplyTo.map((person) => person.Address)).toEqual(['sara@example.com']);
      expect(received.To.map((person) => person.Address)).toEqual([to]);
      expect(received.Bcc).toEqual([]);
      expect(received.Subject).toBe(content.subject);
      expect(lines(received.HTML)).toBe(lines(content.html));
      expect(lines(received.Text)).toBe(lines(content.text));
    },
  );

  it('takes the address out of a sender without a name too', async () => {
    const to = `test-${randomUUID()}@example.com`;
    const content = { subject: 'Hello', html: '<p>Hello</p>', text: 'Hello', fromName: 'Sara' };
    const from = 'no-reply@loopline.test';
    const sender = createSmtpSender({ host: mailpit.host, port: mailpit.smtpPort, from });

    await sender.send({ ...content, to }, AbortSignal.timeout(2_500));

    expect((await readFromMailpit(to)).From).toEqual({ Name: 'Sara', Address: from });
  });
});

describe('SMTP sender failures', () => {
  const message = {
    ...renderCodeEmail({ purpose: 'sign_up', locale: 'en', code: '048213' }),
    to: 'someone@example.com',
  };

  /** Starts a small server, runs the test with its port, and always closes it. */
  async function withServer(
    onConnection: (socket: Socket) => void,
    run: (port: number, server: Server) => Promise<void>,
  ): Promise<void> {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => undefined);
      onConnection(socket);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await run((server.address() as AddressInfo).port, server);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  }

  async function failure(port: number, signal: AbortSignal): Promise<unknown> {
    const sender = createSmtpSender({ host: '127.0.0.1', port, from: FROM });
    return sender.send(message, signal).then(
      () => undefined,
      (error: unknown) => error,
    );
  }

  it('gives up when the signal aborts, on a server that never answers', async () => {
    await withServer(
      () => undefined,
      async (port) => {
        const started = Date.now();
        const error = await failure(port, AbortSignal.timeout(100));

        expect(error).toBeInstanceOf(EmailSendError);
        // Far below Nodemailer's own limit of 30 seconds for the greeting.
        expect(Date.now() - started).toBeLessThan(2_000);
      },
    );
  });

  it('reports a refused connection', async () => {
    let freePort = 0;
    await withServer(
      () => undefined,
      (port) => {
        freePort = port;
        return Promise.resolve();
      },
    );
    expect(await failure(freePort, AbortSignal.timeout(2_000))).toMatchObject({
      reason: 'ECONNREFUSED',
    });
  });

  it('keeps the reply number but not the words of the mail server', async () => {
    await withServer(
      (socket) => {
        socket.write('220 test ready\r\n');
        socket.on('data', (data) => {
          const refused = data.toString().startsWith('RCPT');
          socket.write(refused ? '550 no 048213 for someone@example.com\r\n' : '250 ok\r\n');
        });
      },
      async (port) => {
        const error = await failure(port, AbortSignal.timeout(2_000));

        expect(error).toMatchObject({ reason: 'EENVELOPE 550', message: 'EENVELOPE 550' });
        expect((error as Error).cause).toBeUndefined();
        expect(JSON.stringify(error)).not.toContain('048213');
      },
    );
  });
});
