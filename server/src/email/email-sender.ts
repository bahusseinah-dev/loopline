export type EmailContent = {
  subject: string;
  html: string;
  text: string;
  /** The name that people see as the sender. The address stays ours (D39). */
  fromName?: string;
  /** Who gets the answer, when somebody replies. */
  replyTo?: string;
};

export type EmailMessage = EmailContent & { to: string };

/**
 * The one way out for email (decision 29). Mailpit is behind it now; an email service with an
 * API becomes a second implementation, and nothing that sends email has to change.
 */
export type EmailSender = {
  /**
   * Makes one attempt. Must stop when `signal` aborts, and must fail with an EmailSendError.
   * Retries and the `emails` table are the email service's job, not this one's.
   */
  send: (message: EmailMessage, signal: AbortSignal) => Promise<void>;
};

const SAFE_REASON = /^[A-Z][A-Z0-9_]*( \d{3})?$/;

/**
 * Carries a short machine reason such as 'ECONNREFUSED' or 'EENVELOPE 550', and nothing else.
 * The mail server's own words can quote the message, and the message holds the code, so the
 * original error is not kept, not even as `cause`.
 */
export class EmailSendError extends Error {
  override name = 'EmailSendError';
  readonly reason: string;

  constructor(reason: string) {
    const safe = SAFE_REASON.test(reason) ? reason : 'UNKNOWN';
    super(safe);
    this.reason = safe;
  }
}
