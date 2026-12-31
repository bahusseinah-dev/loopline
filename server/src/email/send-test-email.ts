import { ConfigError, loadDatabaseUrl, loadEmailConfig } from '../config.ts';
import { createDatabase } from '../db/client.ts';
import { AppError } from '../errors.ts';
import { createLogger } from '../logger.ts';
import { renderCodeEmail } from './code-email.ts';
import type { EmailTemplate } from './email-repository.ts';
import type { EmailContent } from './email-sender.ts';
import { createEmailService } from './email-service.ts';
import { renderInvitationEmail } from './invitation-email.ts';
import { createSmtpSender } from './smtp-sender.ts';

// `npm run email:test -- ar`: sends a code and both invitations, all made up, to look at in Mailpit.

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

function readSettings(): { url: string; email: ReturnType<typeof loadEmailConfig> } {
  try {
    return { url: loadDatabaseUrl(process.env), email: loadEmailConfig(process.env) };
  } catch (error) {
    if (error instanceof ConfigError) stop(error.message);
    throw error;
  }
}

if (process.env.NODE_ENV === 'production') stop('This command does not run in production.');

const locale = process.argv[2];
if (locale !== 'ar' && locale !== 'en') stop('Choose a language: npm run email:test -- ar (or en)');

const { url, email } = readSettings();
const logger = createLogger({ level: 'info' });
const database = createDatabase({
  url,
  onIdleError: (err) => {
    logger.error({ err }, 'database connection lost');
  },
});

try {
  const service = createEmailService({
    db: database.db,
    sender: createSmtpSender({ host: email.smtpHost, port: email.smtpPort, from: email.emailFrom }),
    logger,
  });
  const invitation = {
    locale: locale === 'ar' ? ('ar' as const) : ('en' as const),
    inviter: { name: locale === 'ar' ? 'سارة الأحمد' : 'Sara Alahmad', email: 'sara@example.com' },
    companyName: locale === 'ar' ? 'نسق للبرمجيات' : 'Nasaq Software',
    message:
      locale === 'ar'
        ? 'أهلًا عمر، بانتظارك في فريق المنصة.'
        : 'Hi Omar, we would love to have you on the platform team.',
    // Opens nothing: there is no such invitation.
    link: 'http://localhost:5173/invitations#example',
  };
  const examples: [EmailTemplate, EmailContent][] = [
    ['sign_up_code', renderCodeEmail({ purpose: 'sign_up', locale, code: '123456' })],
    ['invitation_new', renderInvitationEmail({ ...invitation, kind: 'new' })],
    ['invitation_account', renderInvitationEmail({ ...invitation, kind: 'account' })],
  ];
  for (const [template, content] of examples) {
    const queued = await service.queue(database.db, { to: 'test@example.com', template });
    await service.deliver(queued, content);
  }
} catch (err) {
  // EMAIL_FAILED was already logged, with its reason.
  if (!(err instanceof AppError)) logger.error({ err }, 'the test email was not sent');
  process.exitCode = 1;
} finally {
  await database.close();
}
