import { useEffect } from 'react';
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useRBAC } from '@/hooks/useRBAC';
import { PERMISSIONS, UserRole } from '@/types/auth-types';
import type { UserPermissionsResponse } from '@/types/rbac-types';
import { MAX_TIMEOUT_MS } from '@/features/_shared/landing/entryOpenBoundary';
import { RBAC_SAFETY_NET_MS } from '@/context/useRbacLifecycle';
import {
  mockAuthReturn,
  mockUser,
  renderWithAuthProvider as renderWithProvider,
} from './AuthContext.testHarness';
import { createChainableQuery, mockSupabase } from '@/test/mocks/supabase';

const { mockRbacService, mockUseAuth } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockRbacService: {
    getUserPermissions: vi.fn(),
    getUserRoles: vi.fn(),
    getUserRolesByEmail: vi.fn(),
    hasPermission: vi.fn(),
    checkPermission: vi.fn(),
    clearUserCache: vi.fn(),
    clearAllCache: vi.fn(),
  },
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mockUseAuth() }));
vi.mock('@/services/rbac/RBACService', () => ({ rbacService: mockRbacService }));

import { AuthProvider, SecretaryRoute } from '@/context/AuthContext';
import { PermissionChecker } from '@/services/rbac/PermissionChecker';

const MINUTE = 60 * 1000;
const STAFF_PERMISSION = PERMISSIONS.DOG_READ_ALL;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

/** A secretary answer whose one grant expires at `expiresAt` (null: never). */
function secretaryAnswer(expiresAt: string | null): UserPermissionsResponse {
  return {
    roles: [
      {
        role_id: 'role-secretary',
        role: { name: UserRole.SECRETARY, display_name: 'Secretary' },
        is_active: true,
        expires_at: expiresAt,
      },
    ],
    permissions: [],
    effectivePermissions: [STAFF_PERMISSION],
    effectivePermissionScopes: [],
  } as unknown as UserPermissionsResponse;
}

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * MINUTE).toISOString();
const offlineError = () => new TypeError('Failed to fetch');

const rbacRef: { current?: ReturnType<typeof useRBAC> } = {};

const Probe = () => {
  const auth = useAuthContext();
  const rbac = useRBAC();
  useEffect(() => {
    rbacRef.current = rbac;
  });
  return (
    <div>
      <span data-testid="roles">{auth.userWithRoles?.roles.join(',') ?? 'none'}</span>
      <span data-testid="rbac-error">{auth.rbacError ?? 'none'}</span>
      <span data-testid="expired-at">{auth.rbacAccessExpiredAt ?? 'none'}</span>
      <span data-testid="from-cache">{auth.rbacFromCacheAt ?? 'live'}</span>
    </div>
  );
};

const roles = () => screen.getByTestId('roles').textContent;
const expiredAt = () => screen.getByTestId('expired-at').textContent;
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function seedCache(data: UserPermissionsResponse, ageMs = 60 * MINUTE) {
  const cachedAt = new Date(Date.now() - ageMs).toISOString();
  localStorage.setItem(`myk9show:rbac-cache:${mockUser.id}`, JSON.stringify({ cachedAt, data }));
}

describe('AuthContext RBAC trust deadline (MYK9-2667)', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
    localStorage.clear();
    vi.clearAllMocks();
    rbacRef.current = undefined;
    mockSupabase.from.mockImplementation(() => createChainableQuery());
    mockUseAuth.mockReturnValue(mockAuthReturn);
    mockRbacService.getUserRoles.mockResolvedValue([]);
    mockRbacService.getUserRolesByEmail.mockResolvedValue([]);
    mockRbacService.hasPermission.mockResolvedValue(false);
    mockRbacService.checkPermission.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('cold boot from a cache past its expiry gives the default exhibitor, not the cached roles', async () => {
    const expires = new Date(Date.now() - 30 * MINUTE).toISOString();
    seedCache(secretaryAnswer(expires));
    mockRbacService.getUserPermissions.mockRejectedValue(offlineError());

    renderWithProvider(AuthProvider, <Probe />);
    await settle(5_000);

    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(expiredAt()).toBe(expires);
    expect(screen.getByTestId('rbac-error')).toHaveTextContent('none');
    expect(screen.getByTestId('from-cache')).toHaveTextContent('live');
    // The stored copy is left for the next successful load to overwrite.
    expect(localStorage.getItem(`myk9show:rbac-cache:${mockUser.id}`)).not.toBeNull();
  });

  it('cold boot from a cache still within its expiry keeps the roles', async () => {
    seedCache(secretaryAnswer(inMinutes(30)));
    mockRbacService.getUserPermissions.mockRejectedValue(offlineError());

    renderWithProvider(AuthProvider, <Probe />);
    await settle(5_000);

    expect(roles()).toBe(UserRole.SECRETARY);
    expect(expiredAt()).toBe('none');
    expect(screen.getByTestId('from-cache')).not.toHaveTextContent('live');
  });

  it('a server answer that arrives already past its expiry lands as exhibitor, without a refresh loop', async () => {
    const expires = new Date(Date.now() - 5_000).toISOString();
    mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(expires));
    mockRbacService.getUserPermissions.mockRejectedValue(offlineError());

    renderWithProvider(AuthProvider, <Probe />);
    await settle();

    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(expiredAt()).toBe(expires);
    const callsAfterLoad = mockRbacService.getUserPermissions.mock.calls.length;

    // Offline afterwards: a failed refresh keeps exhibitor, and nothing re-fires on its own.
    await settle(MINUTE);
    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(mockRbacService.getUserPermissions.mock.calls.length).toBe(callsAfterLoad);
  });

  it('a mounted app crossing the expiry offline drops to exhibitor without a remount', async () => {
    const expires = inMinutes(10);
    mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(expires));
    mockRbacService.getUserPermissions.mockRejectedValue(offlineError());

    renderWithProvider(AuthProvider, <Probe />);
    await settle();
    expect(roles()).toBe(UserRole.SECRETARY);

    await settle(9 * MINUTE);
    expect(roles()).toBe(UserRole.SECRETARY);

    await settle(MINUTE + 5_000);
    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(expiredAt()).toBe(expires);
    expect(mockRbacService.clearUserCache).toHaveBeenCalledWith(mockUser.id);
  });

  it('is the exhibitor at the deadline while the refresh is still pending, and a successful refresh restores a still-granted role', async () => {
    const expires = inMinutes(10);
    mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(expires));
    const refresh = deferred<UserPermissionsResponse>();
    mockRbacService.getUserPermissions.mockReturnValueOnce(refresh.promise);

    renderWithProvider(AuthProvider, <Probe />);
    await settle();
    await settle(10 * MINUTE);

    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(mockRbacService.getUserPermissions).toHaveBeenLastCalledWith(mockUser.id, undefined, {
      bypassCache: true,
    });

    await act(async () => {
      refresh.resolve(secretaryAnswer(null));
    });

    expect(roles()).toBe(UserRole.SECRETARY);
    expect(expiredAt()).toBe('none');
  });

  it('a refresh already in flight at the deadline is superseded, not trusted', async () => {
    const expires = inMinutes(RBAC_SAFETY_NET_MS / MINUTE - 1);
    mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(expires));
    const stale = deferred<UserPermissionsResponse>();
    mockRbacService.getUserPermissions.mockReturnValueOnce(stale.promise);
    const fresh = deferred<UserPermissionsResponse>();
    mockRbacService.getUserPermissions.mockReturnValueOnce(fresh.promise);

    renderWithProvider(AuthProvider, <Probe />);
    await settle();
    // Focus refresh starts a request that stays pending across the deadline.
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await settle(RBAC_SAFETY_NET_MS);

    await act(async () => {
      stale.resolve(secretaryAnswer(inMinutes(60)));
    });
    expect(roles()).toBe(UserRole.EXHIBITOR);

    await act(async () => {
      fresh.resolve(secretaryAnswer(null));
    });
    expect(roles()).toBe(UserRole.SECRETARY);
  });

  it('a failed refresh after expiry does not bring the roles back, and survives a second failure', async () => {
    const expires = inMinutes(10);
    mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(expires));
    mockRbacService.getUserPermissions.mockRejectedValue(new Error('server down'));

    renderWithProvider(AuthProvider, <Probe />);
    await settle();
    await settle(10 * MINUTE + 5_000);

    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(screen.getByTestId('rbac-error')).toHaveTextContent('none');

    const callsAfterFirstFailure = mockRbacService.getUserPermissions.mock.calls.length;
    await settle(RBAC_SAFETY_NET_MS + 5_000);

    expect(mockRbacService.getUserPermissions.mock.calls.length).toBeGreaterThan(
      callsAfterFirstFailure
    );
    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(expiredAt()).toBe(expires);
    expect(screen.getByTestId('rbac-error')).toHaveTextContent('none');
  });

  it('a capped wake before the expiry, offline, changes nothing and re-arms for the rest', async () => {
    const expires = new Date(Date.now() + MAX_TIMEOUT_MS + 10 * MINUTE).toISOString();
    mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(expires));
    // Later refreshes (the safety net) stay pending, so nothing else touches the state.
    mockRbacService.getUserPermissions.mockReturnValue(new Promise(() => undefined));

    renderWithProvider(AuthProvider, <Probe />);
    await settle();
    await settle(MAX_TIMEOUT_MS + 1_000);

    expect(roles()).toBe(UserRole.SECRETARY);
    expect(expiredAt()).toBe('none');
    expect(mockRbacService.clearUserCache).not.toHaveBeenCalledWith(mockUser.id);

    await settle(10 * MINUTE);
    expect(roles()).toBe(UserRole.EXHIBITOR);
    expect(expiredAt()).toBe(expires);
  });

  describe('async permission checks', () => {
    const checker = new PermissionChecker();

    beforeEach(() => {
      mockRbacService.checkPermission.mockImplementation((...args: [string, string]) =>
        checker.checkPermission(...args)
      );
      mockRbacService.clearUserCache.mockImplementation((id: string) => checker.clearUserCache(id));
      mockSupabase.rpc.mockResolvedValue({ data: true, error: null });
    });

    it('after expiry, checkPermission does not return a staff permission it cached before the deadline', async () => {
      mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(inMinutes(10)));
      mockRbacService.getUserPermissions.mockReturnValue(new Promise(() => undefined));
      renderWithProvider(AuthProvider, <Probe />);
      await settle();

      let before: boolean | undefined;
      await act(async () => {
        before = await rbacRef.current?.checkPermission(STAFF_PERMISSION);
      });
      expect(before).toBe(true);

      await settle(10 * MINUTE);
      let after: boolean | undefined;
      await act(async () => {
        after = await rbacRef.current?.checkPermission(STAFF_PERMISSION);
      });
      expect(after).toBe(false);
    });

    it('after expiry, with the refresh pending, a server yes does not grant a staff permission and the RPC is not called', async () => {
      mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(inMinutes(10)));
      mockRbacService.getUserPermissions.mockReturnValue(new Promise(() => undefined));
      renderWithProvider(AuthProvider, <Probe />);
      await settle();
      await settle(10 * MINUTE);
      mockSupabase.rpc.mockClear();

      let staff: boolean | undefined;
      let exhibitor: boolean | undefined;
      await act(async () => {
        staff = await rbacRef.current?.checkPermission(STAFF_PERMISSION);
        exhibitor = await rbacRef.current?.checkPermission(PERMISSIONS.DOG_READ);
      });

      expect(staff).toBe(false);
      expect(exhibitor).toBe(true);
      expect(mockSupabase.rpc).not.toHaveBeenCalledWith('user_has_permission', expect.anything());
    });

    it('after expiry, a scoped exhibitor check is refused, matching hasPermission', async () => {
      mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(inMinutes(10)));
      mockRbacService.getUserPermissions.mockReturnValue(new Promise(() => undefined));
      renderWithProvider(AuthProvider, <Probe />);
      await settle();
      await settle(10 * MINUTE);

      let scopedAsync: boolean | undefined;
      let unscopedAsync: boolean | undefined;
      await act(async () => {
        scopedAsync = await rbacRef.current?.checkPermission(PERMISSIONS.DOG_READ, {
          type: 'show',
          id: 'show-1',
        });
        unscopedAsync = await rbacRef.current?.checkPermission(PERMISSIONS.DOG_READ);
      });

      expect(scopedAsync).toBe(false);
      expect(unscopedAsync).toBe(true);
      expect(
        rbacRef.current?.hasPermission?.(PERMISSIONS.DOG_READ, { type: 'show', id: 'show-1' })
      ).toBe(false);
    });
  });

  it('a mounted SecretaryRoute stops admitting the desk once the grant expires', async () => {
    mockRbacService.getUserPermissions.mockResolvedValueOnce(secretaryAnswer(inMinutes(10)));
    mockRbacService.getUserPermissions.mockRejectedValue(offlineError());

    renderWithProvider(
      AuthProvider,
      <SecretaryRoute fallback={<span>denied</span>}>
        <span>secretary desk</span>
      </SecretaryRoute>
    );
    await settle();
    expect(screen.getByText('secretary desk')).toBeInTheDocument();

    await settle(10 * MINUTE + 5_000);

    expect(screen.queryByText('secretary desk')).not.toBeInTheDocument();
    expect(screen.getByText('denied')).toBeInTheDocument();
  });
});
