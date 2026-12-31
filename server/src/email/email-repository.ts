import { and, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.ts';
import { emails } from '../db/schema.ts';

// Works with `db` and with the transaction object that Drizzle hands to a callback.
export type EmailDb = Pick<Db, 'insert' | 'update'>;

export type EmailTemplate =
  | 'sign_up_code'
  | 'new_device_code'
  | 'password_reset_code'
  | 'account_exists'
  | 'no_account'
  | 'password_changed'
  | 'invitation_new'
  | 'invitation_account';

export async function insertPendingEmail(
  db: EmailDb,
  values: { to: string; template: EmailTemplate; createdAt: Date },
): Promise<string> {
  const [row] = await db
    .insert(emails)
    .values({ toEmail: values.to, template: values.template, createdAt: values.createdAt })
    .returning({ id: emails.id });
  if (row === undefined) throw new Error('the email row was not returned');
  return row.id;
}

// `last_error` is left alone, so a row that needed two attempts still says why.
export async function markEmailSent(
  db: EmailDb,
  id: string,
  result: { attempts: number; sentAt: Date },
): Promise<void> {
  await db
    .update(emails)
    .set({ status: 'sent', ...result })
    .where(eq(emails.id, id));
}

export async function recordFailedAttempt(
  db: EmailDb,
  id: string,
  result: { attempts: number; reason: string; final: boolean },
): Promise<void> {
  await db
    .update(emails)
    .set({
      status: result.final ? 'failed' : 'pending',
      attempts: result.attempts,
      lastError: result.reason,
    })
    .where(eq(emails.id, id));
}

/**
 * Until `tx` ends, any other transaction that asks for the same address waits here. A lock on the
 * text itself, because there may be no row to lock yet. In any letter case it is one address.
 */
export async function lockAddress(tx: Tx, address: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(lower(${address}), 0))`);
}

/**
 * When the emails to this address were made, newest first. An email that is still being sent
 * counts, and a failed one does not.
 */
export async function findRecentEmailTimes(
  tx: Tx,
  query: { to: string; templates: EmailTemplate[]; after: Date; limit: number },
): Promise<Date[]> {
  const rows = await tx
    .select({ createdAt: emails.createdAt })
    .from(emails)
    .where(
      and(
        eq(sql`lower(${emails.toEmail})`, sql`lower(${query.to})`),
        gt(emails.createdAt, query.after),
        inArray(emails.template, query.templates),
        ne(emails.status, 'failed'),
      ),
    )
    .orderBy(desc(emails.createdAt))
    .limit(query.limit);
  return rows.map((row) => row.createdAt);
}
