import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuditLogger } from './AuditLogger';
import { ActionType } from '@/types/rbac-types';
import { mockSupabase, resetMockSupabase } from '@/test/mocks/supabase';
import { logger } from '@/services/LoggingService';

// AuditLogger reads/writes via the module-level `supabase` client, which is
// globally mocked to `mockSupabase` in src/test/setup.ts (@/lib/supabase).

beforeEach(() => {
  resetMockSupabase();
  vi.clearAllMocks();
});

describe('AuditLogger.logAuditEvent — actor resolution', () => {
  it('resolves the acting auth user to their people.id before inserting, not the auth uid', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'auth-uid-123' } },
      error: null,
    });

    const insertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'people') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((column: string, value: string) => {
              expect(column).toBe('auth_user_id');
              expect(value).toBe('auth-uid-123');
              return {
                maybeSingle: vi
                  .fn()
                  .mockResolvedValue({ data: { id: 'people-id-456' }, error: null }),
              };
            }),
          }),
        };
      }
      if (table === 'permission_audit_log') {
        return { insert: insertSpy };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const auditLogger = new AuditLogger();
    await auditLogger.logAuditEvent(ActionType.ROLE_CREATED, {
      targetId: 'role-1',
      targetType: 'role',
    });

    expect(insertSpy).toHaveBeenCalledTimes(1);
    const insertedRow = insertSpy.mock.calls[0][0];
    expect(insertedRow.user_id).toBe('people-id-456');
    expect(insertedRow.user_id).not.toBe('auth-uid-123');
  });

  it('inserts a null user_id when no people row matches the auth user (does not guess or drop the write)', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'auth-uid-orphan' } },
      error: null,
    });

    const insertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'people') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        };
      }
      if (table === 'permission_audit_log') {
        return { insert: insertSpy };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const auditLogger = new AuditLogger();
    await auditLogger.logAuditEvent(ActionType.ROLE_CREATED, { targetId: 'role-1' });

    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(insertSpy.mock.calls[0][0].user_id).toBeNull();
  });

  it('skips the people lookup entirely when there is no authenticated user', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });

    const insertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    const peopleSelect = vi.fn();
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'people') {
        return { select: peopleSelect };
      }
      if (table === 'permission_audit_log') {
        return { insert: insertSpy };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const auditLogger = new AuditLogger();
    await auditLogger.logAuditEvent(ActionType.ROLE_CREATED, { targetId: 'role-1' });

    expect(peopleSelect).not.toHaveBeenCalled();
    expect(insertSpy.mock.calls[0][0].user_id).toBeNull();
  });
});

describe('AuditLogger.logAuditEvent — insert failure visibility', () => {
  it('logs the insert error via logger.error instead of swallowing it silently', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});

    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'permission_audit_log') {
        return {
          insert: vi
            .fn()
            .mockResolvedValue({ data: null, error: { message: 'FK violation on user_id' } }),
        };
      }
      return { select: vi.fn().mockReturnValue({ eq: vi.fn() }) };
    });

    const auditLogger = new AuditLogger();
    await auditLogger.logAuditEvent(ActionType.ROLE_CREATED, { targetId: 'role-1' });

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [message, , , loggedError] = errorSpy.mock.calls[0];
    expect(message).toMatch(/audit log insert failed/i);
    expect((loggedError as Error).message).toContain('FK violation on user_id');
  });

  it('never throws out of logAuditEvent even when the insert fails', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'permission_audit_log') {
        return {
          insert: vi.fn().mockResolvedValue({ data: null, error: { message: 'boom' } }),
        };
      }
      return { select: vi.fn().mockReturnValue({ eq: vi.fn() }) };
    });

    const auditLogger = new AuditLogger();
    await expect(
      auditLogger.logAuditEvent(ActionType.ROLE_CREATED, { targetId: 'role-1' })
    ).resolves.toBeUndefined();
  });
});

describe('AuditLogger.getAuditLogs — target-type filter', () => {
  it('applies target_type=role to the query when targetType is passed', async () => {
    const eqSpy = vi.fn().mockReturnValue({
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    });
    const orderSpy = vi.fn().mockReturnValue({ eq: eqSpy });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'permission_audit_log') {
        return { select: vi.fn().mockReturnValue({ order: orderSpy }) };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const auditLogger = new AuditLogger();
    await auditLogger.getAuditLogs({ limit: 200, targetType: 'role' });

    expect(eqSpy).toHaveBeenCalledWith('target_type', 'role');
  });

  it('does not filter by target_type when none is passed', async () => {
    const limitSpy = vi.fn().mockResolvedValue({ data: [], error: null });
    const orderSpy = vi.fn().mockReturnValue({ limit: limitSpy, eq: vi.fn() });
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'permission_audit_log') {
        return { select: vi.fn().mockReturnValue({ order: orderSpy }) };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const auditLogger = new AuditLogger();
    await auditLogger.getAuditLogs({ limit: 200 });

    expect(limitSpy).toHaveBeenCalledWith(200);
  });

  it('enriches role-change rows with readable actor and target person labels', async () => {
    const auditRow = {
      id: 'audit-1',
      action: ActionType.ROLE_ASSIGNED,
      user_id: 'actor-person',
      target_id: 'target-person',
      target_type: 'user',
      old_value: null,
      new_value: { role_name: 'secretary' },
      ip_address: null,
      user_agent: null,
      created_at: '2026-08-20T12:00:00.000Z',
    };

    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'permission_audit_log') {
        return {
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue({ data: [auditRow], error: null }),
            }),
          }),
        };
      }
      if (table === 'people') {
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 'actor-person',
                  first_name: 'Alex',
                  last_name: 'Admin',
                  email: 'alex@example.com',
                },
                {
                  id: 'target-person',
                  first_name: 'Sam',
                  last_name: 'Secretary',
                  email: 'sam@example.com',
                },
              ],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const auditLogger = new AuditLogger();
    const [entry] = await auditLogger.getAuditLogs({ limit: 200 });

    expect(entry.actor_email).toBe('alex@example.com');
    expect(entry.target_display).toBe('Sam Secretary (sam@example.com)');
    expect(entry.actor_name).toBe('Alex Admin');
    expect(entry.target_name).toBe('Sam Secretary');
  });

  describe('target names for role and club rows', () => {
    const baseRow = {
      action: 'club_authorized',
      user_id: 'actor-person',
      old_value: null,
      ip_address: null,
      user_agent: null,
      created_at: '2026-08-20T12:00:00.000Z',
    };
    const roleRow = {
      ...baseRow,
      id: 'audit-role',
      action: 'club_admin_reactivated',
      target_type: 'user_role',
      target_id: 'user-role-1',
      new_value: { person_id: 'target-person', club_id: 'club-1', role: 'club_admin' },
    };
    const clubRow = {
      ...baseRow,
      id: 'audit-club',
      target_type: 'club',
      target_id: 'club-1',
      new_value: { club_id: 'club-1', authorized: true },
    };

    function mockTables(
      rows: unknown[],
      people: unknown[],
      clubs: { data: unknown[] | null; error: unknown }
    ) {
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'permission_audit_log') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: rows, error: null }),
              }),
            }),
          };
        }
        if (table === 'people') {
          return {
            select: vi.fn().mockReturnValue({
              in: vi.fn().mockResolvedValue({ data: people, error: null }),
            }),
          };
        }
        if (table === 'clubs') {
          return {
            select: vi.fn().mockReturnValue({ in: vi.fn().mockResolvedValue(clubs) }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      });
    }

    const casey = {
      id: 'target-person',
      first_name: 'Casey',
      last_name: 'Morgan',
      email: 'casey@example.com',
    };

    it('names the person and role on a user_role row, keeping target_id as the id', async () => {
      mockTables([roleRow], [casey], { data: [], error: null });
      const [entry] = await new AuditLogger().getAuditLogs({ limit: 200 });

      expect(entry.target_name).toBe('Casey Morgan, Club Admin');
      expect(entry.target_id).toBe('user-role-1');
    });

    it('names the person without a role when the details carry none', async () => {
      mockTables([{ ...roleRow, new_value: { person_id: 'target-person' } }], [casey], {
        data: [],
        error: null,
      });
      const [entry] = await new AuditLogger().getAuditLogs({ limit: 200 });

      expect(entry.target_name).toBe('Casey Morgan');
    });

    it('names the club on a club row', async () => {
      mockTables([clubRow], [], { data: [{ id: 'club-1', name: 'Pine Ridge K9' }], error: null });
      const [entry] = await new AuditLogger().getAuditLogs({ limit: 200 });

      expect(entry.target_name).toBe('Pine Ridge K9');
      expect(entry.target_id).toBe('club-1');
    });

    it('leaves no name when the person or club is unknown', async () => {
      mockTables([roleRow, clubRow], [], { data: [], error: null });
      const [role, club] = await new AuditLogger().getAuditLogs({ limit: 200 });

      expect(role.target_name).toBeUndefined();
      expect(club.target_name).toBeUndefined();
    });

    it('keeps the list when the clubs read fails', async () => {
      mockTables([roleRow, clubRow], [casey], { data: null, error: { message: 'boom' } });
      const [role, club] = await new AuditLogger().getAuditLogs({ limit: 200 });

      expect(role.target_name).toBe('Casey Morgan, Club Admin');
      expect(club.target_name).toBeUndefined();
      expect(club.id).toBe('audit-club');
    });

    it('does not name club_access_request rows', async () => {
      const request = {
        ...baseRow,
        id: 'audit-req',
        target_type: 'club_access_request',
        target_id: 'req-1',
        new_value: { requester_person_id: 'target-person' },
      };
      mockTables([request], [casey], { data: [], error: null });
      const [entry] = await new AuditLogger().getAuditLogs({ limit: 200 });

      expect(entry.target_name).toBeUndefined();
    });

    it('reads people and clubs in batches of at most 100 ids', async () => {
      const rows = Array.from({ length: 250 }, (_, i) => ({
        ...clubRow,
        id: `audit-${i}`,
        user_id: `actor-${i}`,
        target_id: `club-${i}`,
      }));
      const peopleIn = vi.fn().mockResolvedValue({ data: [], error: null });
      const clubsIn = vi.fn().mockImplementation((_column: string, batch: string[]) =>
        Promise.resolve({
          data: batch.map(id => ({ id, name: `Club ${id}` })),
          error: null,
        })
      );
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'permission_audit_log') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: rows, error: null }),
              }),
            }),
          };
        }
        const inSpy = table === 'people' ? peopleIn : clubsIn;
        return { select: vi.fn().mockReturnValue({ in: inSpy }) };
      });

      const entries = await new AuditLogger().getAuditLogs({ limit: 1000 });

      expect(peopleIn.mock.calls.map(call => (call[1] as string[]).length)).toEqual([100, 100, 50]);
      expect(clubsIn.mock.calls.map(call => (call[1] as string[]).length)).toEqual([100, 100, 50]);
      expect(entries[249].target_name).toBe('Club club-249');
    });
  });
});
