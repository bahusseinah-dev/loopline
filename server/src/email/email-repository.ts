import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { emails } from '../db/schema.ts';

// Works with `db` and with the transaction object that Drizzle hands to a callback.
export type EmailDb = Pick<Db, 'insert' | 'update'>;

export type EmailTemplate = 'sign_up_code' | 'new_device_code' | 'account_exists';

export async function insertPendingEmail(
  db: EmailDb,
  values: { to: string; template: EmailTemplate },
): Promise<string> {
  const [row] = await db
    .insert(emails)
    .values({ toEmail: values.to, template: values.template })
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
