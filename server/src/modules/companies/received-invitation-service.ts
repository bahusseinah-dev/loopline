import type {
  AcceptInvitationResponse,
  OpenInvitationResponse,
  ReceivedInvitation,
} from '@loopline/shared';
import type { Db, Tx } from '../../db/client.ts';
import type { TenantId } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { findVerifiedEmail } from '../accounts/session-repository.ts';
import type { SignedInUser } from '../accounts/session-service.ts';
import { lockUser } from '../accounts/sign-in-repository.ts';
import { hashToken } from '../accounts/token-crypto.ts';
import { findAccountByEmail } from '../accounts/verification-code-repository.ts';
import {
  findInvitationByToken,
  findInvitationSentTo,
  findOpenInvitations,
  type FoundInvitation,
} from './across-companies.ts';
import { insertActivity } from './activity-log-repository.ts';
import { findActiveMembership, insertMembership, saveLastCompany } from './company-repository.ts';
import {
  endInvitation,
  insertDeveloper,
  lockCompany,
  lockInvitation,
  lockTeam,
  type InvitationStatus,
} from './invitation-repository.ts';

export type ReceivedInvitationService = {
  /**
   * Reads the invitation of a link (UC09). `userId` is undefined for somebody who is not signed in.
   * Throws NOT_FOUND, ALREADY_MEMBER, INVITATION_ALREADY_ANSWERED, INVITATION_CANCELLED,
   * INVITATION_EXPIRED or INVITATION_EMAIL_MISMATCH.
   */
  openInvitation: (token: string, userId: string | undefined) => Promise<OpenInvitationResponse>;
  /** What this person can answer now, also without a link (D34). */
  listInvitations: (userId: string) => Promise<ReceivedInvitation[]>;
  /**
   * Makes the person a member (UC09). Throws the same errors as `openInvitation`, but an invitation
   * to another email is NOT_FOUND.
   */
  acceptInvitation: (
    userId: string,
    id: string,
  ) => Promise<{ user: SignedInUser; company: AcceptInvitationResponse['company'] }>;
  declineInvitation: (userId: string, id: string) => Promise<void>;
};

/** Throws unless the invitation can be answered now. */
function requireOpen(
  { status, expiresAt }: { status: InvitationStatus; expiresAt: Date },
  now: Date,
): void {
  if (status === 'cancelled') throw new AppError('INVITATION_CANCELLED');
  if (status !== 'pending') throw new AppError('INVITATION_ALREADY_ANSWERED');
  if (expiresAt <= now) throw new AppError('INVITATION_EXPIRED');
}

/** Named one by one, so the id of the company never goes to somebody who is not in it. */
function received(found: FoundInvitation): ReceivedInvitation {
  const { id, companyName, inviterName, message, role, teamName, expiresAt } = found;
  return {
    id,
    companyName,
    inviterName,
    message,
    role,
    teamName,
    expiresAt: expiresAt.toISOString(),
  };
}

const sameEmail = (one: string, other: string | undefined) =>
  one.toLowerCase() === other?.toLowerCase();

export function createReceivedInvitationService(options: {
  db: Db;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): ReceivedInvitationService {
  const { db, now: clock = () => new Date() } = options;

  async function refuseMember(
    from: Pick<Db, 'select'>,
    company: { tenantId: TenantId; name: string },
    userId: string,
  ): Promise<void> {
    const { tenantId, name } = company;
    if ((await findActiveMembership(from, { tenantId, userId })) !== undefined) {
      throw new AppError('ALREADY_MEMBER', { company: { id: tenantId, name } });
    }
  }

  /**
   * Everything that accepting and declining check, with the locks in the order of
   * `createInvitation`: person, company, team, invitation. Whoever changes an invitation holds the
   * lock of its company, so what is read after that lock stays true.
   */
  async function lockForAnswer(tx: Tx, userId: string, id: string) {
    // The same person in two tabs: the second one waits here.
    const locked = await lockUser(tx, userId);
    if (locked === undefined) throw new Error('the user of the session was not found');
    const email = await findVerifiedEmail(tx, userId);
    if (email === undefined) throw new AppError('NOT_FOUND');
    const first = await findInvitationSentTo(tx, { id, email });
    if (first === undefined) throw new AppError('NOT_FOUND');

    const { tenantId } = first;
    const company = await lockCompany(tx, { tenantId });
    // Again, because a renewal can have changed the team while this waited.
    const found = await findInvitationSentTo(tx, { id, email });
    if (company === undefined || found === undefined) {
      throw new Error('the company or the invitation is gone');
    }
    const { teamId } = found;
    const team = teamId === null ? undefined : await lockTeam(tx, { tenantId, teamId });
    const invitation = await lockInvitation(tx, { tenantId, id });
    if (invitation === undefined) throw new Error('the invitation is gone');

    await refuseMember(tx, { tenantId, name: company.name }, userId);
    // After the locks, so that a request that had to wait does not decide with an old time.
    const now = clock();
    requireOpen(invitation, now);
    const teamArchived = team !== undefined && team.archivedAt !== null;
    return { tenantId, companyName: company.name, invitation, teamId, teamArchived, now };
  }

  return {
    openInvitation: async (token, userId) => {
      const found = await findInvitationByToken(db, { tokenHash: hashToken(token) });
      if (found === undefined) throw new AppError('NOT_FOUND');
      const email = userId === undefined ? undefined : await findVerifiedEmail(db, userId);
      const isInvited = sameEmail(found.email, email);

      // The state before the wrong email: nobody should change their account to read "expired"
      // (D171). Somebody who is in the company already needs only the way in.
      if (userId !== undefined && isInvited) {
        await refuseMember(db, { tenantId: found.tenantId, name: found.companyName }, userId);
      }
      requireOpen(found, clock());

      if (userId === undefined) {
        const account = await findAccountByEmail(db, found.email);
        return {
          status: 'sign_in_first',
          companyName: found.companyName,
          email: found.email,
          hasAccount: account !== undefined,
        };
      }
      if (!isInvited) {
        throw new AppError('INVITATION_EMAIL_MISMATCH', { invitedEmail: found.email });
      }
      return { status: 'ready', invitation: received(found) };
    },

    listInvitations: async (userId) => {
      const email = await findVerifiedEmail(db, userId);
      if (email === undefined) return [];
      return (await findOpenInvitations(db, { email, now: clock() })).map(received);
    },

    acceptInvitation: async (userId, id) =>
      db.transaction(async (tx) => {
        const answer = await lockForAnswer(tx, userId, id);
        const { tenantId, companyName, invitation, teamId, teamArchived, now } = answer;
        const { email, role } = invitation;

        // Always a new one, also for somebody who was here before (UC15).
        const membershipId = await insertMembership(tx, { tenantId, userId, role, startedAt: now });
        await endInvitation(tx, { tenantId, id, status: 'accepted', respondedAt: now });
        await insertActivity(tx, {
          tenantId,
          actorId: membershipId,
          action: 'invitation_accepted',
          targetType: 'invitation',
          targetId: id,
          teamId,
          // Says why the person is not in the team of their invitation.
          details: { email, role, ...(teamArchived && { teamArchived: true }) },
          createdAt: now,
        });
        if (teamId !== null && !teamArchived) {
          await insertDeveloper(tx, { tenantId, teamId, membershipId, joinedAt: now });
          await insertActivity(tx, {
            tenantId,
            actorId: membershipId,
            action: 'team_member_added',
            targetType: 'membership',
            targetId: membershipId,
            teamId,
            details: { role: 'developer' },
            createdAt: now,
          });
        }
        const user = await saveLastCompany(tx, { tenantId, userId });
        if (user === undefined) throw new Error('the user of the session was not found');
        // The permission to invite belongs to a membership, and this one is new.
        const canInvite = role === 'ceo';
        return { user, company: { id: tenantId, name: companyName, role, canInvite } };
      }),

    declineInvitation: async (userId, id) => {
      await db.transaction(async (tx) => {
        const { tenantId, invitation, teamId, now } = await lockForAnswer(tx, userId, id);
        await endInvitation(tx, { tenantId, id, status: 'declined', respondedAt: now });
        await insertActivity(tx, {
          tenantId,
          actorId: null,
          action: 'invitation_declined',
          targetType: 'invitation',
          targetId: id,
          teamId,
          details: { email: invitation.email, role: invitation.role },
          createdAt: now,
        });
      });
    },
  };
}
