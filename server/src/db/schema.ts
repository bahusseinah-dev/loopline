import { randomUUIDv7 } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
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

/**
 * The id of a company, as proof that somebody may use it. A plain string does not fit, so the id
 * of a user or text from a request cannot be passed by mistake. Only two places may create one:
 * the membership check of a request, and creating a company.
 */
export type TenantId = string & { readonly __brand: 'TenantId' };

export const companies = pgTable('companies', {
  /** This is `tenant_id` in every table that belongs to a company. */
  id: uuid('id')
    .$type<TenantId>()
    .primaryKey()
    .$defaultFn(() => randomUUIDv7() as TenantId),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

// Every table that belongs to a company has this column. schema.test.ts checks it.
const tenantId = () =>
  uuid('tenant_id')
    .$type<TenantId>()
    .notNull()
    .references(() => companies.id);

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
    /**
     * Only a hint for which company to open first. It does not say that the user is still a
     * member.
     */
    lastCompanyId: uuid('last_company_id')
      .$type<TenantId>()
      .references(() => companies.id),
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

/** One period of a person in a company. Somebody who comes back gets a new row (D116). */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    tenantId: tenantId(),
    userId: userId(),
    role: text('role', { enum: ['ceo', 'employee'] }).notNull(),
    startedAt: time('started_at').notNull().defaultNow(),
    /** Null while the person is a member. */
    endedAt: time('ended_at'),
  },
  (table) => [
    uniqueIndex('memberships_tenant_id_user_id_active_unique')
      .on(table.tenantId, table.userId)
      .where(sql`${table.endedAt} is null`),
    index('memberships_user_id_index').on(table.userId),
    check('memberships_role_check', sql`${table.role} in ('ceo', 'employee')`),
  ],
);

export const teams = pgTable(
  'teams',
  {
    id: id(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    /** The most open tasks of one developer. Null means no limit (D74). */
    taskLimit: integer('task_limit'),
    archivedAt: time('archived_at'),
    createdAt: createdAt(),
  },
  (table) => [
    index('teams_tenant_id_index').on(table.tenantId),
    // The name of an archived team can be used again (D161).
    uniqueIndex('teams_tenant_id_name_lower_active_unique')
      .on(table.tenantId, sql`lower(${table.name})`)
      .where(sql`${table.archivedAt} is null`),
    check('teams_task_limit_check', sql`${table.taskLimit} >= 1`),
  ],
);

/** One period of a member in a team. Somebody who comes back gets a new row. */
export const teamMembers = pgTable(
  'team_members',
  {
    id: id(),
    tenantId: tenantId(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id),
    role: text('role', { enum: ['scrum_master', 'developer'] })
      .notNull()
      .default('developer'),
    joinedAt: time('joined_at').notNull().defaultNow(),
    /** Null while the person is in the team. */
    leftAt: time('left_at'),
  },
  (table) => [
    uniqueIndex('team_members_team_id_membership_id_active_unique')
      .on(table.teamId, table.membershipId)
      .where(sql`${table.leftAt} is null`),
    // One Scrum Master per team (D45).
    uniqueIndex('team_members_team_id_scrum_master_unique')
      .on(table.teamId)
      .where(sql`${table.role} = 'scrum_master' and ${table.leftAt} is null`),
    index('team_members_membership_id_index').on(table.membershipId),
    check('team_members_role_check', sql`${table.role} in ('scrum_master', 'developer')`),
  ],
);

/**
 * Who was given a permission, by whom, and until when (D41).
 *
 * One more index is only in the migration `permission_grants_index_and_activity_log_trigger`,
 * because Drizzle cannot write it: a permission is active only once per person and team.
 */
export const permissionGrants = pgTable(
  'permission_grants',
  {
    id: id(),
    tenantId: tenantId(),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id),
    permission: text('permission', { enum: ['invite_members', 'split_items'] }).notNull(),
    /** Only for `split_items`. Inviting is a permission in the whole company. */
    teamId: uuid('team_id').references(() => teams.id),
    grantedBy: uuid('granted_by')
      .notNull()
      .references(() => memberships.id),
    grantedAt: time('granted_at').notNull().defaultNow(),
    revokedBy: uuid('revoked_by').references(() => memberships.id),
    /** Null while the permission is active. */
    revokedAt: time('revoked_at'),
  },
  (table) => [
    check(
      'permission_grants_permission_check',
      sql`${table.permission} in ('invite_members', 'split_items')`,
    ),
    check(
      'permission_grants_team_id_check',
      sql`(${table.permission} = 'split_items') = (${table.teamId} is not null)`,
    ),
  ],
);

export const invitations = pgTable(
  'invitations',
  {
    id: id(),
    tenantId: tenantId(),
    /** As typed. The account can have it in another letter case. */
    email: text('email').notNull(),
    role: text('role', { enum: ['ceo', 'employee'] })
      .notNull()
      .default('employee'),
    teamId: uuid('team_id').references(() => teams.id),
    message: text('message'),
    /** Hash of the token in the emailed link. A new token replaces it, and ends the old link. */
    tokenHash: text('token_hash').notNull().unique('invitations_token_hash_unique'),
    /** "Expired" is not a status: it is `pending` with `expires_at` in the past. */
    status: text('status', { enum: ['pending', 'accepted', 'declined', 'cancelled'] })
      .notNull()
      .default('pending'),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => memberships.id),
    expiresAt: time('expires_at').notNull(),
    respondedAt: time('responded_at'),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('invitations_tenant_id_email_lower_pending_unique')
      .on(table.tenantId, sql`lower(${table.email})`)
      .where(sql`${table.status} = 'pending'`),
    check('invitations_role_check', sql`${table.role} in ('ceo', 'employee')`),
    check(
      'invitations_status_check',
      sql`${table.status} in ('pending', 'accepted', 'declined', 'cancelled')`,
    ),
  ],
);

/**
 * Sensitive actions. Rows are only ever added: a trigger in the migration
 * `permission_grants_index_and_activity_log_trigger` refuses every change (D93).
 * `project_id` comes with the table `projects`.
 */
export const activityLog = pgTable(
  'activity_log',
  {
    id: id(),
    tenantId: tenantId(),
    /** Null means the system. */
    actorId: uuid('actor_id').references(() => memberships.id),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    /** So that a Scrum Master can see the log of their team (D92). */
    teamId: uuid('team_id').references(() => teams.id),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [index('activity_log_tenant_id_created_at_index').on(table.tenantId, table.createdAt)],
);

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

/**
 * Someone who forgot their password and still has to enter the code and a new one. Also for an
 * email without an account. It does not say which: nobody may learn that from us (D153).
 */
export const passwordResetAttempts = pgTable(
  'password_reset_attempts',
  {
    id: id(),
    /** Hash of the token in the browser's cookie. The token itself is never stored. */
    tokenHash: text('token_hash').notNull().unique('password_reset_attempts_token_hash_unique'),
    /** As typed. The account can have it in another letter case. */
    email: text('email').notNull(),
    /** The language of the page, for the email to an address without an account. */
    locale: text('locale', { enum: ['ar', 'en'] }).notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (table) => [check('password_reset_attempts_locale_check', sql`${table.locale} in ('ar', 'en')`)],
);

export const verificationCodes = pgTable(
  'verification_codes',
  {
    id: id(),
    /** Only for new-device codes. The other two may have no user. */
    userId: uuid('user_id').references(() => users.id),
    /** Only for sign-up codes. */
    signUpAttemptId: uuid('sign_up_attempt_id').references(() => signUpAttempts.id),
    /** Only for password-reset codes. */
    passwordResetAttemptId: uuid('password_reset_attempt_id'),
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
    // The name that Drizzle would choose is too long for PostgreSQL, which would cut it.
    foreignKey({
      name: 'verification_codes_password_reset_attempt_id_fk',
      columns: [table.passwordResetAttemptId],
      foreignColumns: [passwordResetAttempts.id],
    }),
    index('verification_codes_user_id_purpose_index').on(table.userId, table.purpose),
    index('verification_codes_sign_up_attempt_id_index').on(table.signUpAttemptId),
    index('verification_codes_password_reset_attempt_id_index').on(table.passwordResetAttemptId),
    check(
      'verification_codes_purpose_check',
      sql`${table.purpose} in ('sign_up', 'new_device', 'password_reset')`,
    ),
    // Each purpose has its own kind of owner. Never another one, two or none.
    check(
      'verification_codes_owner_check',
      sql`(${table.signUpAttemptId} is not null) = (${table.purpose} = 'sign_up')
        and (${table.userId} is not null) = (${table.purpose} = 'new_device')
        and (${table.passwordResetAttemptId} is not null) = (${table.purpose} = 'password_reset')`,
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
