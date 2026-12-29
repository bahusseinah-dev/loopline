import { createTransport } from 'nodemailer';
import { EmailSendError, type EmailSender } from './email-sender.ts';

// Nodemailer replaces a system error's code with its own and keeps the first one in
// `originalCode`. That one says more: ECONNREFUSED instead of ESOCKET.
function reasonOf(error: unknown): string {
  const { code, originalCode, responseCode } = (error ?? {}) as Record<string, unknown>;
  const name = typeof originalCode === 'string' ? originalCode : code;
  if (typeof name !== 'string') return 'UNKNOWN';
  return typeof responseCode === 'number' ? `${name} ${String(responseCode)}` : name;
}

export function createSmtpSender(options: {
  host: string;
  port: number;
  from: string;
}): EmailSender {
  // Nodemailer's `logger` and `debug` stay off: debug prints the whole message.
  const transport = createTransport({
    host: options.host,
    port: options.port,
    // We only send text we wrote. Nothing may make Nodemailer read a file or fetch a URL.
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  return {
    send: async (message, signal) => {
      try {
        await transport.sendMail({
          from: options.from,
          // An object, not a string: a string is parsed as a list and could name two people.
          to: { name: '', address: message.to },
          subject: message.subject,
          html: message.html,
          text: message.text,
          signal,
        });
      } catch (error) {
        throw new EmailSendError(reasonOf(error));
      }
    },
  };
}
