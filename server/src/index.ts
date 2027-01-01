import { createApp } from './app.ts';
import { ConfigError, loadConfig, type Config } from './config.ts';
import { createDatabase } from './db/client.ts';
import { databaseErrorReason } from './db/errors.ts';
import { createEmailService } from './email/email-service.ts';
import { createSmtpSender } from './email/smtp-sender.ts';
import { createLogger } from './logger.ts';
import { createAuthRouter } from './modules/accounts/auth-routes.ts';
import { createPasswordChangeService } from './modules/accounts/password-change-service.ts';
import { createPasswordResetService } from './modules/accounts/password-reset-service.ts';
import { createProfileRouter } from './modules/accounts/profile-routes.ts';
import { createProfileService } from './modules/accounts/profile-service.ts';
import { createSessionService } from './modules/accounts/session-service.ts';
import { createSignInService } from './modules/accounts/sign-in-service.ts';
import { createSignUpService } from './modules/accounts/sign-up-service.ts';
import { createVerificationCodeService } from './modules/accounts/verification-code-service.ts';
import { createCompanyArea } from './modules/companies/company-area.ts';
import { createCompaniesRouter } from './modules/companies/company-routes.ts';
import { createCompanyService } from './modules/companies/company-service.ts';
import { createInvitationService } from './modules/companies/invitation-service.ts';
import { createMemberService } from './modules/companies/member-service.ts';
import { createReceivedInvitationRouter } from './modules/companies/received-invitation-routes.ts';
import { createReceivedInvitationService } from './modules/companies/received-invitation-service.ts';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      // No logger yet: its level comes from this config. The message never holds a value.
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const config = readConfig();
const logger = createLogger({ level: config.logLevel });
const database = createDatabase({
  url: config.databaseUrl,
  onIdleError: (error) => {
    logger.error({ reason: databaseErrorReason(error) }, 'database connection lost');
  },
});
const { db } = database;
const emailService = createEmailService({
  db,
  sender: createSmtpSender({
    host: config.smtpHost,
    port: config.smtpPort,
    from: config.emailFrom,
  }),
  logger,
});
const verificationCodes = createVerificationCodeService({
  db,
  emailService,
  secret: config.verificationCodeSecret,
});
const sessions = createSessionService({ db });
const companies = createCompanyService({ db });
const invitations = createInvitationService({ db, emailService, appUrl: config.appUrl });
const signUp = createSignUpService({ db, verificationCodes, sessions });
const signIn = createSignInService({ db, verificationCodes, sessions });
const passwordReset = createPasswordResetService({
  db,
  verificationCodes,
  sessions,
  emailService,
});
const passwordChange = createPasswordChangeService({ db, sessions, emailService });
// Loaded only here, so in production the page does not exist and its packages are never loaded.
const docsRouter =
  config.nodeEnv === 'development'
    ? (await import('./docs/docs-router.ts')).createDocsRouter()
    : undefined;
const app = createApp({
  logger,
  checkDatabase: database.check,
  trustProxyHops: config.trustProxyHops,
  authRouter: createAuthRouter({
    signUp,
    signIn,
    passwordReset,
    passwordChange,
    sessions,
    secureCookies: config.nodeEnv === 'production',
  }),
  profileRouter: createProfileRouter({ profiles: createProfileService({ db }), sessions }),
  companiesRouter: createCompaniesRouter({ companies, sessions }),
  receivedInvitationsRouter: createReceivedInvitationRouter({
    receivedInvitations: createReceivedInvitationService({ db }),
    sessions,
  }),
  companyArea: createCompanyArea({
    companies,
    invitations,
    members: createMemberService({ db }),
    sessions,
  }),
  docsRouter,
});

const server = app.listen(config.port, config.host, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'server failed to start');
    process.exit(1);
  }
  logger.info({ host: config.host, port: config.port, env: config.nodeEnv }, 'server started');
});

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  // If open connections do not finish in time, exit anyway rather than hang.
  setTimeout(() => {
    logger.error('shutdown timed out, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  // Stop accepting new connections; the callback runs once the open ones are done.
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'error while closing the server');
      process.exitCode = 1;
    }
    logger.info('server closed');
    // Only now: requests that were still running may have needed the database.
    database.close().then(
      () => {
        logger.info('database pool closed');
      },
      (err: unknown) => {
        logger.error({ err }, 'error while closing the database pool');
        process.exitCode = 1;
      },
    );
  });
  // Idle keep-alive connections would otherwise hold close() open until they time out.
  server.closeIdleConnections();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
