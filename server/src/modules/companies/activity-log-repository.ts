import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { activityLog, type TenantId } from '../../db/schema.ts';

/** From the list in docs/diagrams/use-case-descriptions.md. Each use case adds its own. */
export type ActivityAction =
  | 'invitation_sent'
  | 'invitation_resent'
  | 'invitation_cancelled'
  | 'invitation_accepted'
  | 'invitation_declined'
  | 'team_member_added'
  | 'team_member_removed'
  | 'scrum_master_changed'
  | 'membership_ended'
  | 'membership_left'
  | 'member_promoted'
  | 'member_demoted'
  | 'permission_granted'
  | 'permission_revoked';

/** Every email with an invitation wrote one of these. Both count towards the limits (D167). */
export const INVITING: ActivityAction[] = ['invitation_sent', 'invitation_resent'];

/** Call it in the transaction of the action: without its row the action must not happen (D95). */
export async function insertActivity(
  tx: Tx,
  {
    tenantId,
    ...activity
  }: {
    tenantId: TenantId;
    /**
     * The membership of the person who did it. Null when they have none: somebody who declines an
     * invitation never was in the company (D172).
     */
    actorId: string | null;
    action: ActivityAction;
    targetType: 'invitation' | 'membership' | 'team';
    targetId: string;
    /** When it is about a team, so that its Scrum Master can see it (D92). */
    teamId: string | null;
    details: Record<string, unknown>;
    createdAt: Date;
  },
): Promise<void> {
  await tx.insert(activityLog).values({ tenantId, ...activity });
}

/** When somebody of this company last invited, newest first. */
export async function findInvitingTimes(
  tx: Tx,
  { tenantId, after, limit }: { tenantId: TenantId; after: Date; limit: number },
): Promise<Date[]> {
  const rows = await tx
    .select({ createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(
      and(
        eq(activityLog.tenantId, tenantId),
        gt(activityLog.createdAt, after),
        inArray(activityLog.action, INVITING),
      ),
    )
    .orderBy(desc(activityLog.createdAt))
    .limit(limit);
  return rows.map((row) => row.createdAt);
}
