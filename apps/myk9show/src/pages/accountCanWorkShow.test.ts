import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScopeType, UserRole, type RoleScope, type UserWithRoles } from '@/types/auth-types';
import { accountCanWorkShow } from './accountCanWorkShow';

type Result = { data: unknown; error: unknown };
const assignments = vi.fn<() => Result>();
const filters = vi.fn<(method: string, ...args: unknown[]) => void>();

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'shows') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: { club_id: 'c1' }, error: null }) }),
          }),
        };
      }
      const query = {
        select: () => query,
        eq: (...args: unknown[]) => (filters('eq', ...args), query),
        in: (...args: unknown[]) => (filters('in', ...args), query),
        is: (...args: unknown[]) => (filters('is', ...args), query),
        then: (resolve: (value: Result) => void) => resolve(assignments()),
      };
      return query;
    },
  },
}));

const account = (...scopes: Partial<RoleScope>[]) =>
  ({ databaseUserId: 'p1', scopes }) as unknown as UserWithRoles;
const noRole = () => false;
const can = (user: UserWithRoles | null) => accountCanWorkShow('s1', user, noRole);

describe('accountCanWorkShow (MYK9-3677)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    assignments.mockReturnValue({ data: [], error: null });
  });

  it('is false for an account with no staff arm', async () => {
    await expect(can(account())).resolves.toBe(false);
  });

  it('is true for a site admin', async () => {
    await expect(
      accountCanWorkShow('s1', account(), role => role === UserRole.SITE_ADMIN)
    ).resolves.toBe(true);
  });

  it('is true for a club admin whose grant is pinned to another show of the club', async () => {
    const scope = {
      roleId: UserRole.CLUB_ADMIN,
      scopeType: ScopeType.SHOW,
      scopeId: 'other-show',
      clubId: 'c1',
    };
    await expect(can(account(scope))).resolves.toBe(true);
  });

  it('is false for a secretary of another club', async () => {
    const scope = { roleId: UserRole.SECRETARY, scopeType: ScopeType.CLUB, scopeId: 'c2' };
    await expect(can(account(scope))).resolves.toBe(false);
  });

  it('is true for a class assignment here, with no judge role, on live classes only', async () => {
    assignments.mockReturnValue({ data: [{ show_id: null }], error: null });
    await expect(can(account())).resolves.toBe(true);
    expect(filters).toHaveBeenCalledWith('eq', 'classes.trials.show_id', 's1');
    expect(filters).toHaveBeenCalledWith('is', 'classes.deleted_at', null);
    expect(filters).toHaveBeenCalledWith('is', 'classes.trials.deleted_at', null);
  });

  it('is false when the assignment row names a different show', async () => {
    assignments.mockReturnValue({ data: [{ show_id: 's2' }], error: null });
    await expect(can(account())).resolves.toBe(false);
  });

  it('is false for an account confirmed to have no person record', async () => {
    const user = { scopes: [] } as unknown as UserWithRoles;
    await expect(accountCanWorkShow('s1', user, noRole, 'missing')).resolves.toBe(false);
    await expect(accountCanWorkShow('s1', user, noRole, 'unresolved')).resolves.toBe(true);
  });

  it('answers true when it cannot tell: roles not loaded, or the read failed', async () => {
    await expect(can(null)).resolves.toBe(true);
    assignments.mockReturnValue({ data: null, error: { message: 'x' } });
    await expect(can(account())).resolves.toBe(true);
  });
});
