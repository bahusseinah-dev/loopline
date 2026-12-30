import { randomUUIDv7 } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Table definitions, as in docs/diagrams/erd.md. `npm run db:generate` compares this file with
// the last migration and writes the difference as a new one.
//
// `text({ enum })` only narrows the TypeScript type. The check() next to it is what makes
// PostgreSQL refuse other values, so the two lists must stay the same.

// The server creates the ids, not the database (D136). Version 7 ids sort by creation time.
const id = () => uuid('id').primaryKey().$defaultFn(randomUUIDv7);
const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time('created_at').notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    /** Null until the email is verified. */
    emailVerifiedAt: time('email_verified_at'),
    /** Null for people who only sign in with Google or GitHub. */
    passwordHash: text('password_hash'),
    name: text('name').notNull(),
    avatarUrl: text('avatar_url'),
    locale: text('locale', { enum: ['ar', 'en'] }).notNull(),
    isSystemAdmin: boolean('is_system_admin').notNull().default(false),
    // last_company_id comes with the companies table, in task 18.
    /** Null until the name and specialties step is saved (D133). */
    profileCompletedAt: time('profile_completed_at'),
    createdAt: createdAt(),
  },
  (table) => [
    // Same email in another letter case = same account (D33).
    uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`),
    check('users_locale_check', sql`${table.locale} in ('ar', 'en')`),
  ],
);

// No onDelete on the user_id columns below: PostgreSQL then refuses to delete a user who still
// has rows here (D136).
const userId = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id);

/**
 * No rows can mean two things: "I don't code", or not saved yet. users.profile_completed_at tells
 * them apart (D134).
 */
export const userSpecialties = pgTable(
  'user_specialties',
  {
    userId: userId(),
    specialty: text('specialty', { enum: ['frontend', 'backend', 'database', 'mobile'] }).notNull(),
  },
  (table) => [
    // Starts with user_id, so it is also the index for finding the rows of one user.
    primaryKey({ name: 'user_specialties_pk', columns: [table.userId, table.specialty] }),
    check(
      'user_specialties_specialty_check',
      sql`${table.specialty} in ('frontend', 'backend', 'database', 'mobile')`,
    ),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: userId(),
    tokenHash: text('token_hash').notNull().unique('sessions_token_hash_unique'),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
    createdAt: createdAt(),
  },
  (table) => [index('sessions_user_id_index').on(table.userId)],
);

export const trustedDevices = pgTable('trusted_devices', {
  id: id(),
  userId: userId(),
  tokenHash: text('token_hash').notNull().unique('trusted_devices_token_hash_unique'),
  lastUsedAt: time('last_used_at').notNull().defaultNow(),
  createdAt: createdAt(),
});

/** Someone who filled in the sign-up form. The user is created after the correct code (D139). */
export const signUpAttempts = pgTable(
  'sign_up_attempts',
  {
    id: id(),
    /** Hash of the token in the browser's cookie. The token itself is never stored. */
    tokenHash: text('token_hash').notNull().unique('sign_up_attempts_token_hash_unique'),
    /** Not unique: two people may try the same email, and each has their own attempt. */
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    locale: text('locale', { enum: ['ar', 'en'] }).notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (table) => [check('sign_up_attempts_locale_check', sql`${table.locale} in ('ar', 'en')`)],
);

/**
 * Someone on a new device whose password was correct and who still has to enter the code. It opens
 * nothing by itself, so it can never be mistaken for a session (D144).
 */
export const signInAttempts = pgTable(
  'sign_in_attempts',
  {
    id: id(),
    /** Hash of the token in the browser's cookie. The token itself is never stored. */
    tokenHash: text('token_hash').notNull().unique('sign_in_attempts_token_hash_unique'),
    userId: userId(),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('sign_in_attempts_user_id_index').on(table.userId)],
);

export const verificationCodes = pgTable(
  'verification_codes',
  {
    id: id(),
    /** Null for sign-up codes: there is no user yet. */
    userId: uuid('user_id').references(() => users.id),
    /** Only for sign-up codes. */
    signUpAttemptId: uuid('sign_up_attempt_id').references(() => signUpAttempts.id),
    /** The email that carried the code. Its status decides when a new code may be sent (D138). */
    emailId: uuid('email_id')
      .notNull()
      .references(() => emails.id),
    purpose: text('purpose', { enum: ['sign_up', 'new_device', 'password_reset'] }).notNull(),
    codeHash: text('code_hash').notNull(),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
    createdAt: createdAt(),
  },
  (table) => [
    index('verification_codes_user_id_purpose_index').on(table.userId, table.purpose),
    index('verification_codes_sign_up_attempt_id_index').on(table.signUpAttemptId),
    check(
      'verification_codes_purpose_check',
      sql`${table.purpose} in ('sign_up', 'new_device', 'password_reset')`,
    ),
    // A sign-up code belongs to an attempt, and every other code to a user. Never both or none.
    check(
      'verification_codes_owner_check',
      sql`case when ${table.purpose} = 'sign_up'
        then ${table.signUpAttemptId} is not null and ${table.userId} is null
        else ${table.userId} is not null and ${table.signUpAttemptId} is null end`,
    ),
  ],
);

export const emails = pgTable(
  'emails',
  {
    id: id(),
    toEmail: text('to_email').notNull(),
    /** The kind of email. The verification code itself is never stored in this table. */
    template: text('template').notNull(),
    status: text('status', { enum: ['pending', 'sent', 'failed'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    sentAt: time('sent_at'),
    createdAt: createdAt(),
  },
  (table) => [
    // For the limit per address, which ignores letter case and looks back one day (D141).
    index('emails_to_email_lower_created_at_index').on(
      sql`lower(${table.toEmail})`,
      table.createdAt,
    ),
    check('emails_status_check', sql`${table.status} in ('pending', 'sent', 'failed')`),
  ],
);
