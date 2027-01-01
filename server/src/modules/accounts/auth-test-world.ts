import type { Express, Router } from 'express';
import { createApp } from '../../app.ts';
import type { Database } from '../../db/client.ts';
import { withCommits } from '../../db/test-database.ts';
import { EmailSendError, type EmailMessage } from '../../email/email-sender.ts';
import { createEmailService } from '../../email/email-service.ts';
import { createMemoryLogger } from '../../test-utils.ts';
import { createCompanyArea } from '../companies/company-area.ts';
import { createCompaniesRouter } from '../companies/company-routes.ts';
import { createCompanyService } from '../companies/company-service.ts';
import { INVITATION_LIMITS, type InvitationLimits } from '../companies/invitation-limits.ts';
import {
  createInvitationService,
  type InvitationService,
} from '../companies/invitation-service.ts';
import { createMemberService } from '../companies/member-service.ts';
import { createReceivedInvitationRouter } from '../companies/received-invitation-routes.ts';
import { createReceivedInvitationService } from '../companies/received-invitation-service.ts';
import { createAuthRouter } from './auth-routes.ts';
import { LIMITS, type Limits } from './limits.ts';
import {
  createPasswordChangeService,
  type PasswordChangeService,
} from './password-change-service.ts';
import { createPasswordResetService, type PasswordResetService } from './password-reset-service.ts';
import { createProfileRouter } from './profile-routes.ts';
import { createProfileService, type ProfileService } from './profile-service.ts';
import { createSessionService, type SessionService } from './session-service.ts';
import { createSignInService, type SignInService } from './sign-in-service.ts';
import { createSignUpService, type SignUpInput, type SignUpService } from './sign-up-service.ts';
import { createVerificationCodeService } from './verification-code-service.ts';

export const SARA: SignUpInput = {
  name: 'Sara',
  email: 'sara@example.com',
  password: 'camel under the moon',
  locale: 'en',
};
export const OTHER: SignUpInput = { ...SARA, name: 'Somebody', password: 'another long secret' };

/** Made up for the tests. */
export const APP_URL = 'https://app.loopline.test';

export type World = {
  app: Express;
  /** A second server on the same database, as after a restart. */
  restart: () => Express;
  service: SignUpService;
  signInService: SignInService;
  passwordResetService: PasswordResetService;
  passwordChangeService: PasswordChangeService;
  sessions: SessionService;
  profiles: ProfileService;
  invitations: InvitationService;
  sent: EmailMessage[];
  log: () => string;
  advance: (ms: number) => void;
  breakMail: (broken: boolean) => void;
  /** Runs just before each email leaves, to see what is already saved at that moment. */
  beforeSend: (look: () => Promise<void>) => void;
  /** Signs up and returns the token and the emailed code. */
  signUp: (input?: SignUpInput) => Promise<{ token: string; code: string }>;
};

export function codeIn(message: EmailMessage | undefined): string {
  const code = /^[0-9]{6}$/m.exec(message?.text ?? '')?.[0];
  if (code === undefined) throw new Error('there is no code in the email');
  return code;
}

export function wrong(code: string, n = 1): string {
  return String((Number(code) + n) % 1_000_000).padStart(6, '0');
}

/** Everything real except the mail server and the clock, on an empty test database. */
export async function inAuthWorld(
  database: Database,
  run: (world: World) => Promise<void>,
  options: {
    secureCookies?: boolean;
    limits?: Partial<Limits>;
    invitationLimits?: Partial<InvitationLimits>;
    trustProxyHops?: number;
    /** Routes inside a company that only this test has. */
    companyRouters?: Record<`/${string}`, Router>;
  } = {},
): Promise<void> {
  await withCommits(database.pool, async () => {
    let time = Date.parse('2030-01-01T00:00:00.000Z');
    let broken = false;
    let look = () => Promise.resolve();
    const now = () => new Date(time);
    const sent: EmailMessage[] = [];
    const { logger, lines } = createMemoryLogger();
    const { db } = database;
    const limits = { ...LIMITS, ...options.limits };

    const emailService = createEmailService({
      db,
      sender: {
        send: async (message) => {
          await look();
          if (broken) throw new EmailSendError('ECONNREFUSED');
          sent.push(message);
        },
      },
      logger,
      timing: { attemptMs: 1_000, waitsMs: [1, 1] },
      now,
    });
    const verificationCodes = createVerificationCodeService({
      db,
      emailService,
      // Made up for the tests.
      secret: 'fake-secret-for-tests-only-0123456789',
      limits,
      now,
    });
    const sessions = createSessionService({ db, now });
    const service = createSignUpService({ db, verificationCodes, sessions, now });
    const signInService = createSignInService({ db, verificationCodes, sessions, limits, now });
    const passwordResetService = createPasswordResetService({
      db,
      verificationCodes,
      sessions,
      emailService,
      now,
    });
    const passwordChangeService = createPasswordChangeService({
      db,
      sessions,
      emailService,
      limits,
      now,
    });
    const profiles = createProfileService({ db, now });
    const companies = createCompanyService({ db, now });
    const invitationLimits = { ...INVITATION_LIMITS, ...options.invitationLimits };
    const invitations = createInvitationService({
      db,
      emailService,
      appUrl: APP_URL,
      limits: invitationLimits,
      now,
    });
    const receivedInvitations = createReceivedInvitationService({ db, now });
    const startServer = () =>
      createApp({
        logger,
        checkDatabase: database.check,
        trustProxyHops: options.trustProxyHops ?? 0,
        authRouter: createAuthRouter({
          signUp: service,
          signIn: signInService,
          passwordReset: passwordResetService,
          passwordChange: passwordChangeService,
          sessions,
          secureCookies: options.secureCookies ?? false,
          limits,
        }),
        profileRouter: createProfileRouter({ profiles, sessions }),
        companiesRouter: createCompaniesRouter({ companies, sessions }),
        receivedInvitationsRouter: createReceivedInvitationRouter({
          receivedInvitations,
          sessions,
          limits: invitationLimits,
        }),
        companyArea: createCompanyArea({
          companies,
          invitations,
          members: createMemberService({ db, now }),
          sessions,
          testRouters: options.companyRouters ?? {},
        }),
      });

    await run({
      app: startServer(),
      restart: startServer,
      service,
      signInService,
      passwordResetService,
      passwordChangeService,
      sessions,
      profiles,
      invitations,
      sent,
      log: () => JSON.stringify(lines()),
      advance: (ms) => {
        time += ms;
      },
      breakMail: (value) => {
        broken = value;
      },
      beforeSend: (value) => {
        look = value;
      },
      signUp: async (input = SARA) => {
        const { token, send } = await service.startSignUp(input);
        await send();
        return { token, code: codeIn(sent.at(-1)) };
      },
    });
  });
}
