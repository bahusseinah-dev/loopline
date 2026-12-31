import type { CreateInvitationRequest, InvitationResponse } from '@loopline/shared';
import type { Db, Tx } from '../../db/client.ts';
import {
  findRecentEmailTimes,
  lockAddress,
  type EmailTemplate,
} from '../../email/email-repository.ts';
import type { EmailService } from '../../email/email-service.ts';
import { INVITATION_VALID_DAYS, renderInvitationEmail } from '../../email/invitation-email.ts';
import { AppError } from '../../errors.ts';
import { lockUser } from '../accounts/sign-in-repository.ts';
import { createToken, hashToken } from '../accounts/token-crypto.ts';
import { findAccountByEmail } from '../accounts/verification-code-repository.ts';
import { findInvitingTimesOfPerson } from './across-companies.ts';
import { findInvitingTimes, insertActivity } from './activity-log-repository.ts';
import type { Membership } from './company-repository.ts';
import {
  INVITATION_LIMITS,
  INVITATION_WINDOW_MS,
  type InvitationLimits,
} from './invitation-limits.ts';
import {
  hasInviteGrant,
  insertInvitation,
  isActiveMember,
  lockCompany,
  lockInviteGrant,
  lockMembership,
  lockPendingInvitation,
  lockScrumMaster,
  lockTeam,
  replaceInvitation,
} from './invitation-repository.ts';

const VALID_MS = INVITATION_VALID_DAYS * 24 * 60 * 60_000;

/**
 * Counted together, and apart from every code email: a stranger who invites somebody many times
 * must not use up the codes that this person needs to sign in, and the other way round (D167).
 */
const INVITATION_TEMPLATES: EmailTemplate[] = ['invitation_new', 'invitation_account'];

export type InvitationService = {
  /**
   * Throws FORBIDDEN unless the member may invite at all. For the route, which asks before it looks
   * at the fields (G1). `createInvitation` checks it again.
   */
  requireInviter: (membership: Membership) => Promise<void>;
  /**
   * Saves the invitation and sends its email (UC13). Throws FORBIDDEN, NOT_FOUND, VALIDATION,
   * ALREADY_MEMBER, INVITATION_PENDING or TOO_MANY_ATTEMPTS, and then nothing is saved. After
   * EMAIL_FAILED the invitation is saved.
   */
  createInvitation: (
    inviter: { userId: string; membership: Membership },
    input: CreateInvitationRequest,
  ) => Promise<InvitationResponse>;
};

export function createInvitationService(options: {
  db: Db;
  emailService: EmailService;
  /** The origin of the web app. */
  appUrl: string;
  limits?: InvitationLimits;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): InvitationService {
  const { db, emailService, appUrl, limits = INVITATION_LIMITS } = options;
  const { now: clock = () => new Date() } = options;

  /** The rules about the role and the team (D40, D158). Locks what they depend on. */
  async function checkPermission(
    tx: Tx,
    membership: Membership,
    { role, teamId }: { role: Membership['role']; teamId: string | null },
  ): Promise<void> {
    const { id: membershipId, tenantId } = membership;
    const isCeo = membership.role === 'ceo';
    if (!isCeo && !(await lockInviteGrant(tx, { tenantId, membershipId }))) {
      throw new AppError('FORBIDDEN');
    }
    if (!isCeo && role === 'ceo') throw new AppError('FORBIDDEN');
    if (teamId === null) return;

    const team = await lockTeam(tx, { tenantId, teamId });
    if (team === undefined) throw new AppError('NOT_FOUND');
    if (!isCeo && !(await lockScrumMaster(tx, { tenantId, teamId, membershipId }))) {
      throw new AppError('FORBIDDEN');
    }
    if (team.archivedAt !== null) {
      throw new AppError('VALIDATION', { fields: [{ path: 'teamId', rule: 'archived' }] });
    }
  }

  /**
   * Call it with the person, the company and the address locked. Then nobody else can take the
   * place that was free here. The window slides: a place is free again after 24 hours.
   */
  async function checkLimits(
    tx: Tx,
    { membership, userId, email }: { membership: Membership; userId: string; email: string },
    now: Date,
  ): Promise<void> {
    const after = new Date(now.getTime() - INVITATION_WINDOW_MS);
    const { perPerson, perCompany, perAddress } = limits;
    const { tenantId } = membership;
    // Newest first, so the last one of each full list has to leave the window.
    const blocking = [
      (await findInvitingTimesOfPerson(tx, { userId, after, limit: perPerson }))[perPerson - 1],
      (await findInvitingTimes(tx, { tenantId, after, limit: perCompany }))[perCompany - 1],
      (
        await findRecentEmailTimes(tx, {
          to: email,
          templates: INVITATION_TEMPLATES,
          after,
          limit: perAddress,
        })
      )[perAddress - 1],
    ].filter((time) => time !== undefined);
    if (blocking.length === 0) return;

    const freeAt = Math.max(...blocking.map((time) => time.getTime())) + INVITATION_WINDOW_MS;
    // Never says which limit it was: the one of the address tells about other companies.
    throw new AppError('TOO_MANY_ATTEMPTS', {
      retryAfterSeconds: Math.ceil((freeAt - now.getTime()) / 1_000),
    });
  }

  return {
    requireInviter: async ({ id: membershipId, tenantId, role }) => {
      if (role === 'ceo') return;
      if (!(await hasInviteGrant(db, { tenantId, membershipId }))) throw new AppError('FORBIDDEN');
    },

    createInvitation: async ({ userId, membership: { id: membershipId, tenantId } }, input) => {
      const { email, role, teamId = null } = input;
      const message = input.message === undefined || input.message === '' ? null : input.message;
      const token = createToken();

      const { invitation, queued, content } = await db.transaction(async (tx) => {
        // Always in this order, so two requests cannot block each other: person, company,
        // membership, grant, team, address, invitation. The person first because their limit is
        // about all their companies.
        const inviter = (await lockUser(tx, userId))?.user;
        const company = await lockCompany(tx, { tenantId });
        if (inviter === undefined || company === undefined) {
          throw new Error('the person or the company of the request was not found');
        }
        // Changed since the request began, for example while it waited for a lock.
        const membership = await lockMembership(tx, { tenantId, membershipId });
        if (membership === undefined) throw new AppError('NOT_A_MEMBER');
        await checkPermission(tx, membership, { role, teamId });

        await lockAddress(tx, email);
        // Before the question about the member: whoever accepts it at this moment is one then.
        const pending = await lockPendingInvitation(tx, { tenantId, email });
        if (await isActiveMember(tx, { tenantId, email })) throw new AppError('ALREADY_MEMBER');
        // After the locks, so that a request that had to wait does not decide with an old time.
        const now = clock();
        if (pending !== undefined && pending.expiresAt > now) {
          throw new AppError('INVITATION_PENDING');
        }
        await checkLimits(tx, { membership, userId, email }, now);

        const values = {
          tenantId,
          email,
          role,
          teamId,
          message,
          tokenHash: hashToken(token),
          invitedBy: membershipId,
          expiresAt: new Date(now.getTime() + VALID_MS),
        };
        const saved =
          pending === undefined
            ? await insertInvitation(tx, { ...values, createdAt: now })
            : await replaceInvitation(tx, { ...values, id: pending.id });
        await insertActivity(tx, {
          tenantId,
          actorId: membershipId,
          action: 'invitation_sent',
          targetType: 'invitation',
          targetId: saved.id,
          teamId,
          details: { email, role, ...(pending !== undefined && { renewed: true }) },
          createdAt: now,
        });

        const account = await findAccountByEmail(tx, email);
        const kind = account === undefined ? 'new' : 'account';
        return {
          invitation: saved,
          queued: await emailService.queue(tx, {
            to: account?.email ?? email,
            template: `invitation_${kind}`,
          }),
          content: renderInvitationEmail({
            kind,
            locale: account?.locale ?? inviter.locale,
            inviter,
            companyName: company.name,
            message,
            // After `#`, which a browser never sends, so the token is in no log of a server.
            link: `${appUrl}/invitations#${token}`,
          }),
        };
      });

      // Only now, when nothing is locked any more (D137).
      await emailService.deliver(queued, content);
      return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
    },
  };
}
