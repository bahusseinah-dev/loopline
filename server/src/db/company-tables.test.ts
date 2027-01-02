import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from './client.ts';
import {
  activityLog,
  companies,
  invitations,
  memberships,
  permissionGrants,
  teamMembers,
  teams,
  users,
  type TenantId,
} from './schema.ts';
import { insertRow, refusal, type Row } from './sql-test-utils.ts';
import { openTestDatabase, withRollback, type Tx } from './test-database.ts';

// The tables of teams, permissions, invitations and the activity log. The rest is in
// schema.test.ts, also the check that every one of them has a tenant_id.

const LATER = new Date('2030-01-01T00:00:00.000Z');
const ANY_ID = expect.stringMatching(/^[0-9a-f-]{14}-?7/) as string;
const ANY_DATE = expect.any(Date) as Date;

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

type Refs = {
  tenantId: TenantId;
  otherTenantId: TenantId;
  teamId: string;
  otherTeamId: string;
  /** Two members of the same company. */
  saraId: string;
  omarId: string;
};

async function addRefs(tx: Tx): Promise<Refs> {
  const [company, otherCompany] = await tx
    .insert(companies)
    .values([{ name: 'Nasaq' }, { name: 'Other' }])
    .returning();
  const [sara, omar] = await tx
    .insert(users)
    .values([
      { email: 'sara@example.com', name: 'Sara', locale: 'ar' },
      { email: 'omar@example.com', name: 'Omar', locale: 'ar' },
    ])
    .returning();
  if (!company || !otherCompany || !sara || !omar) throw new Error('a row was not returned');
  const tenantId = company.id;
  const [saras, omars] = await tx
    .insert(memberships)
    .values([
      { tenantId, userId: sara.id, role: 'ceo' },
      { tenantId, userId: omar.id, role: 'employee' },
    ])
    .returning();
  const [team, otherTeam] = await tx
    .insert(teams)
    .values([
      { tenantId, name: 'First' },
      { tenantId, name: 'Second' },
    ])
    .returning();
  if (!saras || !omars || !team || !otherTeam) throw new Error('a row was not returned');
  return {
    tenantId,
    otherTenantId: otherCompany.id,
    teamId: team.id,
    otherTeamId: otherTeam.id,
    saraId: saras.id,
    omarId: omars.id,
  };
}

// Only the columns that have no default. Each test breaks one value.
const validRows: Record<string, (refs: Refs) => Row> = {
  teams: ({ tenantId }) => ({ id: randomUUID(), tenant_id: tenantId, name: 'Platform' }),
  team_members: ({ tenantId, teamId, omarId }) => ({
    id: randomUUID(),
    tenant_id: tenantId,
    team_id: teamId,
    membership_id: omarId,
  }),
  permission_grants: ({ tenantId, omarId, saraId }) => ({
    id: randomUUID(),
    tenant_id: tenantId,
    membership_id: omarId,
    permission: 'invite_members',
    granted_by: saraId,
  }),
  invitations: ({ tenantId, saraId }) => ({
    id: randomUUID(),
    tenant_id: tenantId,
    email: 'new@example.com',
    token_hash: 'hash',
    invited_by: saraId,
    expires_at: LATER.toISOString(),
  }),
  activity_log: ({ tenantId }) => ({
    id: randomUUID(),
    tenant_id: tenantId,
    action: 'invitation_sent',
    target_type: 'invitation',
    target_id: randomUUID(),
  }),
};
const NO_REFS = {
  tenantId: '',
  otherTenantId: '',
  teamId: '',
  otherTeamId: '',
  saraId: '',
  omarId: '',
} as Refs;

function rowOf(table: string, refs: Refs, changes: Row = {}): Row {
  const make = validRows[table];
  if (make === undefined) throw new Error(`no valid row for ${table}`);
  return { ...make(refs), ...changes };
}

const inRollback = (run: (tx: Tx, refs: Refs) => Promise<void>) =>
  withRollback(database.db, async (tx) => {
    await run(tx, await addRefs(tx));
  });

describe('defaults', () => {
  it('teams', async () => {
    await inRollback(async (tx, { tenantId }) => {
      const [row] = await tx.insert(teams).values({ tenantId, name: 'Platform' }).returning();
      expect(row).toEqual({
        id: ANY_ID,
        tenantId,
        name: 'Platform',
        taskLimit: null,
        archivedAt: null,
        createdAt: ANY_DATE,
      });
    });
  });

  it('team_members: a new one is a developer', async () => {
    await inRollback(async (tx, { tenantId, teamId, omarId }) => {
      const values = { tenantId, teamId, membershipId: omarId };
      const [row] = await tx.insert(teamMembers).values(values).returning();
      expect(row).toEqual({
        ...values,
        id: ANY_ID,
        role: 'developer',
        joinedAt: ANY_DATE,
        leftAt: null,
      });
    });
  });

  it('permission_grants', async () => {
    await inRollback(async (tx, { tenantId, omarId, saraId }) => {
      const values = {
        tenantId,
        membershipId: omarId,
        permission: 'invite_members' as const,
        grantedBy: saraId,
      };
      const [row] = await tx.insert(permissionGrants).values(values).returning();
      expect(row).toEqual({
        ...values,
        id: ANY_ID,
        teamId: null,
        grantedAt: ANY_DATE,
        revokedBy: null,
        revokedAt: null,
      });
    });
  });

  it('invitations: a new one is pending, for an employee', async () => {
    await inRollback(async (tx, { tenantId, saraId }) => {
      const values = {
        tenantId,
        email: 'New@example.com',
        tokenHash: 'hash',
        invitedBy: saraId,
        expiresAt: LATER,
      };
      const [row] = await tx.insert(invitations).values(values).returning();
      expect(row).toEqual({
        ...values,
        id: ANY_ID,
        role: 'employee',
        teamId: null,
        message: null,
        status: 'pending',
        respondedAt: null,
        createdAt: ANY_DATE,
      });
    });
  });

  it('activity_log: details are an empty object, and the system has no actor', async () => {
    await inRollback(async (tx, { tenantId }) => {
      const values = {
        tenantId,
        action: 'team_created',
        targetType: 'team',
        targetId: randomUUID(),
      };
      const [row] = await tx.insert(activityLog).values(values).returning();
      expect(row).toEqual({
        ...values,
        id: ANY_ID,
        actorId: null,
        teamId: null,
        details: {},
        createdAt: ANY_DATE,
      });
    });
  });
});

describe('PostgreSQL accepts', () => {
  it.each(Object.keys(validRows))('%s: the plain row', async (table) => {
    await inRollback(async (tx, refs) => {
      expect((await tx.execute(insertRow(table, rowOf(table, refs)))).rowCount).toBe(1);
    });
  });

  it.each([
    ['team_members', 'role', ['scrum_master', 'developer']],
    ['invitations', 'role', ['ceo', 'employee']],
    ['invitations', 'status', ['pending', 'accepted', 'declined', 'cancelled']],
    ['teams', 'task_limit', [1, null]],
  ])('%s.%s: every value of the ERD', async (table, column, values) => {
    // One transaction for all values: each one waits for the lock that the test files share.
    await inRollback(async (tx, refs) => {
      for (const value of values) {
        const row = rowOf(table, refs, { [column]: value });
        await tx.execute(sql`savepoint before_value`);
        expect((await tx.execute(insertRow(table, row))).rowCount).toBe(1);
        // Without the row of this value, the next one breaks no unique index.
        await tx.execute(sql`rollback to savepoint before_value`);
      }
    });
  });

  it('the name of an archived team, and the same name in another company', async () => {
    await inRollback(async (tx, refs) => {
      const add = (changes: Row = {}) =>
        tx.execute(insertRow('teams', rowOf('teams', refs, changes)));
      await add({ archived_at: LATER.toISOString() });
      await add({ archived_at: LATER.toISOString() });
      await add();
      await add({ tenant_id: refs.otherTenantId });
    });
  });

  it('somebody who left a team and came back, and a new Scrum Master after the old one', async () => {
    await inRollback(async (tx, refs) => {
      const add = (changes: Row) =>
        tx.execute(insertRow('team_members', rowOf('team_members', refs, changes)));
      await add({ role: 'scrum_master', left_at: LATER.toISOString() });
      await add({ role: 'scrum_master' });
      await add({ role: 'scrum_master', team_id: refs.otherTeamId });
    });
  });

  it('a permission again after it was revoked, and split_items in two teams', async () => {
    await inRollback(async (tx, refs) => {
      const add = (changes: Row = {}) =>
        tx.execute(insertRow('permission_grants', rowOf('permission_grants', refs, changes)));
      await add({ revoked_at: LATER.toISOString(), revoked_by: refs.saraId });
      await add();
      await add({ permission: 'split_items', team_id: refs.teamId });
      await add({ permission: 'split_items', team_id: refs.otherTeamId });
    });
  });

  it('a new invitation after an answered one, and the same email in another company', async () => {
    await inRollback(async (tx, refs) => {
      const add = (changes: Row) =>
        tx.execute(insertRow('invitations', rowOf('invitations', refs, changes)));
      await add({ status: 'declined', token_hash: '1' });
      await add({ status: 'cancelled', token_hash: '2' });
      await add({ token_hash: '3' });
      await add({ tenant_id: refs.otherTenantId, token_hash: '4' });
    });
  });
});

describe('PostgreSQL refuses', () => {
  it.each([
    [
      'teams',
      { name: 'Platform' },
      { name: 'PLATFORM' },
      'teams_tenant_id_name_lower_active_unique',
    ],
    [
      'invitations',
      { token_hash: '1' },
      { token_hash: '2', email: 'NEW@Example.com' },
      'invitations_tenant_id_email_lower_pending_unique',
    ],
    [
      'invitations',
      { status: 'declined' },
      { email: 'another@example.com' },
      'invitations_token_hash_unique',
    ],
    ['team_members', {}, {}, 'team_members_team_id_membership_id_active_unique'],
    // Without NULLS NOT DISTINCT this one would be accepted.
    ['permission_grants', {}, {}, 'permission_grants_active_unique'],
  ])('%s: %j and then %j', async (table, first, second, constraint) => {
    await inRollback(async (tx, refs) => {
      await tx.execute(insertRow(table, rowOf(table, refs, first)));
      const again = insertRow(table, rowOf(table, refs, second));
      expect(await refusal(tx, again)).toMatchObject({ code: '23505', constraint });
    });
  });

  it('split_items twice in one team', async () => {
    await inRollback(async (tx, refs) => {
      const changes = { permission: 'split_items', team_id: refs.teamId };
      const add = () => insertRow('permission_grants', rowOf('permission_grants', refs, changes));
      await tx.execute(add());
      expect(await refusal(tx, add())).toMatchObject({
        code: '23505',
        constraint: 'permission_grants_active_unique',
      });
    });
  });

  it('a second Scrum Master in a team', async () => {
    await inRollback(async (tx, refs) => {
      const add = (membershipId: string) => {
        const changes = { role: 'scrum_master', membership_id: membershipId };
        return insertRow('team_members', rowOf('team_members', refs, changes));
      };
      await tx.execute(add(refs.omarId));
      expect(await refusal(tx, add(refs.saraId))).toMatchObject({
        code: '23505',
        constraint: 'team_members_team_id_scrum_master_unique',
      });
    });
  });

  it.each([
    ['teams', { task_limit: 0 }, 'teams_task_limit_check'],
    ['team_members', { role: 'ceo' }, 'team_members_role_check'],
    ['invitations', { role: 'scrum_master' }, 'invitations_role_check'],
    // It is worked out from expires_at, and never stored.
    ['invitations', { status: 'expired' }, 'invitations_status_check'],
    ['permission_grants', { permission: 'other' }, 'permission_grants_permission_check'],
    // Splitting is a permission in one team, and here there is none.
    ['permission_grants', { permission: 'split_items' }, 'permission_grants_team_id_check'],
  ])('%s: %j', async (table, changes, constraint) => {
    await inRollback(async (tx, refs) => {
      const statement = insertRow(table, rowOf(table, refs, changes));
      expect(await refusal(tx, statement)).toMatchObject({ code: '23514', constraint });
    });
  });

  it('permission_grants: invite_members in one team', async () => {
    await inRollback(async (tx, refs) => {
      const row = rowOf('permission_grants', refs, { team_id: refs.teamId });
      expect(await refusal(tx, insertRow('permission_grants', row))).toMatchObject({
        code: '23514',
        constraint: 'permission_grants_team_id_check',
      });
    });
  });

  const required = Object.entries(validRows).flatMap(([table, make]) =>
    Object.keys(make(NO_REFS)).map((column) => [table, column] as const),
  );
  it.each(required)('%s without %s', async (table, column) => {
    await inRollback(async (tx, refs) => {
      const row = rowOf(table, refs);
      const others = Object.fromEntries(Object.entries(row).filter(([name]) => name !== column));
      const expected = { code: '23502', table, column };
      expect(await refusal(tx, insertRow(table, others))).toMatchObject(expected);
    });
  });

  it.each([
    ['teams', 'tenant_id', 'companies'],
    ['team_members', 'tenant_id', 'companies'],
    ['team_members', 'team_id', 'teams'],
    ['team_members', 'membership_id', 'memberships'],
    ['permission_grants', 'tenant_id', 'companies'],
    ['permission_grants', 'membership_id', 'memberships'],
    ['permission_grants', 'team_id', 'teams'],
    ['permission_grants', 'granted_by', 'memberships'],
    ['permission_grants', 'revoked_by', 'memberships'],
    ['invitations', 'tenant_id', 'companies'],
    ['invitations', 'team_id', 'teams'],
    ['invitations', 'invited_by', 'memberships'],
    ['activity_log', 'tenant_id', 'companies'],
    ['activity_log', 'actor_id', 'memberships'],
    ['activity_log', 'team_id', 'teams'],
  ])('%s.%s: an id that is not in %s', async (table, column, parent) => {
    await inRollback(async (tx, refs) => {
      const changes: Row = { [column]: randomUUID() };
      if (table === 'permission_grants' && column === 'team_id') changes.permission = 'split_items';
      const statement = insertRow(table, rowOf(table, refs, changes));
      expect(await refusal(tx, statement)).toMatchObject({
        code: '23503',
        constraint: `${table}_${column}_${parent}_id_fk`,
      });
    });
  });
});

describe('activity_log (D93)', () => {
  it.each([
    ['changing a row', sql`update activity_log set action = 'other'`],
    ['deleting a row', sql`delete from activity_log`],
  ])('refuses %s, and keeps it', async (_name, statement) => {
    await inRollback(async (tx, refs) => {
      const row = rowOf('activity_log', refs);
      await tx.execute(insertRow('activity_log', row));

      expect(await refusal(tx, statement)).toMatchObject({ code: '23001', table: 'activity_log' });
      const left = await tx
        .select()
        .from(activityLog)
        .where(eq(activityLog.id, String(row.id)));
      expect(left).toMatchObject([{ action: 'invitation_sent' }]);
    });
  });
});
