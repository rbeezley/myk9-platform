import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole, type UserWithRoles } from '@/types/auth-types';
import { accountCanWorkShow } from './accountCanWorkShow';

const assignments = vi.fn<() => Promise<{ data: unknown; error: unknown }>>();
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
      return {
        select: () => ({
          eq: () => ({ eq: () => ({ in: () => ({ limit: () => assignments() }) }) }),
        }),
      };
    },
  },
}));

const account = { databaseUserId: 'p1', roles: [], scopes: [] } as unknown as UserWithRoles;
const holding =
  (...held: UserRole[]) =>
  (role: UserRole) =>
    held.includes(role);

describe('accountCanWorkShow (MYK9-3677)', () => {
  beforeEach(() => assignments.mockResolvedValue({ data: [], error: null }));

  it('is false for an exhibitor-only account', async () => {
    await expect(accountCanWorkShow('s1', account, holding(UserRole.EXHIBITOR))).resolves.toBe(
      false
    );
  });

  it('is true for a site admin', async () => {
    await expect(accountCanWorkShow('s1', account, holding(UserRole.SITE_ADMIN))).resolves.toBe(
      true
    );
  });

  it('is false for a judge with no assignment at this show', async () => {
    await expect(accountCanWorkShow('s1', account, holding(UserRole.JUDGE))).resolves.toBe(false);
  });

  it('is true for a judge assigned at this show', async () => {
    assignments.mockResolvedValue({ data: [{ id: 'a1' }], error: null });
    await expect(accountCanWorkShow('s1', account, holding(UserRole.JUDGE))).resolves.toBe(true);
  });

  it('answers true when it cannot tell: roles not loaded, or the read failed', async () => {
    await expect(accountCanWorkShow('s1', null, holding())).resolves.toBe(true);
    assignments.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(accountCanWorkShow('s1', account, holding(UserRole.JUDGE))).resolves.toBe(true);
  });
});
