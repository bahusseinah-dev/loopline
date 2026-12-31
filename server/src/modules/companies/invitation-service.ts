import type { CreateInvitationRequest, InvitationResponse, SentInvitation } from '@loopline/shared';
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
  endInvitation,
  findActiveInviter,
  findInvitation,
  findSentInvitations,
  hasInviteGrant,
  insertInvitation,
  isActiveMember,
  lockCompany,
  lockInvitation,
  lockInviteGrant,
  lockMembership,
  lockPendingInvitation,
  lockScrumMaster,
  lockTeam,
  renewLink,
  replaceInvitation,
  type InvitationRow,
  type Inviter,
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
  /** All of the company for a `ceo`, and only their own for another inviter. Or FORBIDDEN (D159). */
  listInvitations: (membership: Membership) => Promise<SentInvitation[]>;
  /** The link stops working at once (UC14). Throws NOT_FOUND, FORBIDDEN or STALE_STATE. */
  cancelInvitation: (membership: Membership, id: string) => Promise<void>;
  /**
   * Sends a new link, and ends the old one (UC14). Throws NOT_FOUND, FORBIDDEN, STALE_STATE or
   * TOO_MANY_ATTEMPTS, and then the old link still works. After EMAIL_FAILED it does not.
   */
  resendInvitation: (
    sender: { userId: string; membership: Membership },
    id: string,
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

  /** The company, and the newest state of the membership. Every change to an invitation starts so. */
  async function lockMember(tx: Tx, { tenantId, id: membershipId }: Membership) {
    const company = await lockCompany(tx, { tenantId });
    if (company === undefined) throw new Error('the company of the request was not found');
    // Changed since the request began, for example while it waited for a lock.
    const membership = await lockMembership(tx, { tenantId, membershipId });
    if (membership === undefined) throw new AppError('NOT_A_MEMBER');
    return { company, membership };
  }

  /** An employee only while they hold the permission. Then nobody can revoke it until `tx` ends. */
  async function requireInviteGrant(
    tx: Tx,
    { id: membershipId, tenantId, role }: Membership,
  ): Promise<void> {
    if (role === 'ceo') return;
    if (!(await lockInviteGrant(tx, { tenantId, membershipId }))) throw new AppError('FORBIDDEN');
  }

  /** Another inviter manages only what they sent in this membership (D159, D178). */
  function requireOwn({ id, role }: Membership, { invitedBy }: InvitationRow): void {
    if (role !== 'ceo' && invitedBy !== id) throw new AppError('FORBIDDEN');
  }

  /** Call it when everything else is locked. Expired ones are pending too. */
  async function lockPending(
    tx: Tx,
    { tenantId, id }: { tenantId: Membership['tenantId']; id: string },
  ): Promise<InvitationRow> {
    const invitation = await lockInvitation(tx, { tenantId, id });
    if (invitation?.status !== 'pending') throw new AppError('STALE_STATE');
    return invitation;
  }

  /**
   * The rules about the role and the team (D40, D158). Locks what they depend on. An archived team
   * is not refused here, because only a new invitation cannot have one (D179).
   */
  async function checkPermission(
    tx: Tx,
    membership: Membership,
    { role, teamId }: { role: Membership['role']; teamId: string | null },
  ): Promise<{ teamArchived: boolean }> {
    const { id: membershipId, tenantId } = membership;
    const isCeo = membership.role === 'ceo';
    await requireInviteGrant(tx, membership);
    if (!isCeo && role === 'ceo') throw new AppError('FORBIDDEN');
    if (teamId === null) return { teamArchived: false };

    const team = await lockTeam(tx, { tenantId, teamId });
    if (team === undefined) throw new AppError('NOT_FOUND');
    if (!isCeo && !(await lockScrumMaster(tx, { tenantId, teamId, membershipId }))) {
      throw new AppError('FORBIDDEN');
    }
    return { teamArchived: team.archivedAt !== null };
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

  /** To the person's account if they have one, in their language. Otherwise in the inviter's (D90). */
  async function queueEmail(
    tx: Tx,
    options: {
      email: string;
      inviter: Inviter;
      companyName: string;
      message: string | null;
      token: string;
    },
  ) {
    const { email, inviter, companyName, message, token } = options;
    const account = await findAccountByEmail(tx, email);
    const kind = account === undefined ? 'new' : 'account';
    return {
      queued: await emailService.queue(tx, {
        to: account?.email ?? email,
        template: `invitation_${kind}`,
      }),
      content: renderInvitationEmail({
        kind,
        locale: account?.locale ?? inviter.locale,
        inviter,
        companyName,
        message,
        // After `#`, which a browser never sends, so the token is in no log of a server.
        link: `${appUrl}/invitations#${token}`,
      }),
    };
  }

  async function requireInviter({ id: membershipId, tenantId, role }: Membership): Promise<void> {
    if (role === 'ceo') return;
    if (!(await hasInviteGrant(db, { tenantId, membershipId }))) throw new AppError('FORBIDDEN');
  }

  return {
    requireInviter,

    createInvitation: async ({ userId, membership: requested }, input) => {
      const { id: membershipId, tenantId } = requested;
      const { email, role, teamId = null } = input;
      const message = input.message === undefined || input.message === '' ? null : input.message;
      const token = createToken();

      const { invitation, queued, content } = await db.transaction(async (tx) => {
        // Always in this order, so two requests cannot block each other: person, company,
        // membership, grant, team, address, invitation. The person first because their limit is
        // about all their companies.
        const inviter = (await lockUser(tx, userId))?.user;
        if (inviter === undefined) throw new Error('the person of the request was not found');
        const { company, membership } = await lockMember(tx, requested);
        const { teamArchived } = await checkPermission(tx, membership, { role, teamId });
        if (teamArchived) {
          throw new AppError('VALIDATION', { fields: [{ path: 'teamId', rule: 'archived' }] });
        }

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

        const companyName = company.name;
        return {
          invitation: saved,
          ...(await queueEmail(tx, { email, inviter, companyName, message, token })),
        };
      });

      // Only now, when nothing is locked any more (D137).
      await emailService.deliver(queued, content);
      return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
    },

    listInvitations: async (membership) => {
      await requireInviter(membership);
      const { id, tenantId, role } = membership;
      const invitedBy = role === 'ceo' ? undefined : id;
      const now = clock();
      return (await findSentInvitations(db, { tenantId, invitedBy })).map(
        ({ status, expiresAt, respondedAt, ...invitation }) => ({
          ...invitation,
          status: status === 'pending' && expiresAt <= now ? 'expired' : status,
          expiresAt: expiresAt.toISOString(),
          endedAt: respondedAt?.toISOString() ?? null,
        }),
      );
    },

    cancelInvitation: async (requested, id) => {
      await db.transaction(async (tx) => {
        const { membership } = await lockMember(tx, requested);
        const { tenantId } = membership;
        // Before the permission (G1).
        const found = await findInvitation(tx, { tenantId, id });
        if (found === undefined) throw new AppError('NOT_FOUND');
        await requireInviteGrant(tx, membership);
        requireOwn(membership, found);
        // The role and the team are not checked: taking an invitation back is always safe.
        const { email, role, teamId } = await lockPending(tx, { tenantId, id });

        const now = clock();
        await endInvitation(tx, { tenantId, id, status: 'cancelled', respondedAt: now });
        await insertActivity(tx, {
          tenantId,
          actorId: membership.id,
          action: 'invitation_cancelled',
          targetType: 'invitation',
          targetId: id,
          teamId,
          details: { email, role },
          createdAt: now,
        });
      });
    },

    resendInvitation: async ({ userId, membership: requested }, id) => {
      const token = createToken();

      const { invitation, queued, content } = await db.transaction(async (tx) => {
        // The order of `createInvitation`.
        const sender = (await lockUser(tx, userId))?.user;
        if (sender === undefined) throw new Error('the person of the request was not found');
        const { company, membership } = await lockMember(tx, requested);
        const { tenantId } = membership;
        const found = await findInvitation(tx, { tenantId, id });
        if (found === undefined) throw new AppError('NOT_FOUND');
        // As for a new one: nobody sends again what they could not send today (D179).
        await checkPermission(tx, membership, found);
        requireOwn(membership, found);

        await lockAddress(tx, found.email);
        const { email, role, teamId, message, invitedBy } = await lockPending(tx, { tenantId, id });
        // After the locks, so that a request that had to wait does not decide with an old time.
        const now = clock();
        await checkLimits(tx, { membership, userId, email }, now);

        // Whoever invited stays the inviter. If they left, it is the one who sends it now (D178).
        const first = await findActiveInviter(tx, { tenantId, membershipId: invitedBy });
        const saved = await renewLink(tx, {
          tenantId,
          id,
          tokenHash: hashToken(token),
          invitedBy: first === undefined ? membership.id : invitedBy,
          expiresAt: new Date(now.getTime() + VALID_MS),
        });
        await insertActivity(tx, {
          tenantId,
          actorId: membership.id,
          action: 'invitation_resent',
          targetType: 'invitation',
          targetId: id,
          teamId,
          details: { email, role },
          createdAt: now,
        });
        const inviter = first ?? sender;
        const companyName = company.name;
        return {
          invitation: saved,
          ...(await queueEmail(tx, { email, inviter, companyName, message, token })),
        };
      });

      // Only now, when nothing is locked any more (D137).
      await emailService.deliver(queued, content);
      return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
    },
  };
}
