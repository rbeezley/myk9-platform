/**
 * MYK9-2814: known offline, the RBAC load does not ask the server. Asking waited on auth-js's
 * token-refresh backoff (~25 s past the token's expiry) before it failed and fell back to the
 * saved copy, and ProtectedRoute showed its skeleton until then. The `getUserPermissions` mock
 * below never answers, as the real call does not while that refresh holds it.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import {
  accessForRole,
  createAuthWrapper,
  mockAuthReturn,
  mockUser,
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

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/services/rbac/RBACService', () => ({
  rbacService: mockRbacService,
}));

import { AuthProvider, ProtectedRoute } from '@/context/AuthContext';
import { saveRbacPermissionsCache } from '@/context/rbacPermissionsCache';

function setBrowserOnline(online: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
}

const JudgeSurface = () => {
  const auth = useAuthContext();
  return (
    <div>
      <span data-testid="roles">{auth.userWithRoles?.roles.join(',') ?? 'none'}</span>
      <span data-testid="from-cache">{auth.rbacFromCacheAt ?? 'live'}</span>
      <ProtectedRoute requiredRole={UserRole.JUDGE} fallback={<span>denied</span>}>
        <span>judge class</span>
      </ProtectedRoute>
    </div>
  );
};

describe('AuthContext RBAC: cold start offline (MYK9-2814)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockSupabase.from.mockImplementation(() => createChainableQuery());
    mockUseAuth.mockReturnValue(mockAuthReturn);
    // The real call does not answer while auth-js retries the token refresh.
    mockRbacService.getUserPermissions.mockImplementation(() => new Promise(() => undefined));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('paints the saved roles at once and does not ask the server', async () => {
    setBrowserOnline(false);
    saveRbacPermissionsCache(mockUser.id, accessForRole(UserRole.JUDGE));

    render(<JudgeSurface />, { wrapper: createAuthWrapper(AuthProvider) });

    expect(await screen.findByText('judge class')).toBeInTheDocument();
    expect(screen.getByTestId('roles')).toHaveTextContent(UserRole.JUDGE);
    expect(screen.getByTestId('from-cache')).not.toHaveTextContent('live');
    expect(screen.queryByTestId('loading-skeleton')).not.toBeInTheDocument();
    expect(mockRbacService.getUserPermissions).not.toHaveBeenCalled();
  });

  it('asks the server as soon as the browser is back online', async () => {
    setBrowserOnline(false);
    saveRbacPermissionsCache(mockUser.id, accessForRole(UserRole.JUDGE));
    render(<JudgeSurface />, { wrapper: createAuthWrapper(AuthProvider) });
    await screen.findByText('judge class');

    mockRbacService.getUserPermissions.mockResolvedValue(accessForRole(UserRole.JUDGE));
    setBrowserOnline(true);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(screen.getByTestId('from-cache')).toHaveTextContent('live'));
    expect(mockRbacService.getUserPermissions).toHaveBeenCalledWith(mockUser.id, undefined, {
      bypassCache: true,
    });
  });

  it('offline with no saved copy settles at no roles instead of waiting', async () => {
    setBrowserOnline(false);

    render(<JudgeSurface />, { wrapper: createAuthWrapper(AuthProvider) });

    expect(await screen.findByText('denied')).toBeInTheDocument();
    expect(screen.getByTestId('roles')).toHaveTextContent('none');
    expect(mockRbacService.getUserPermissions).not.toHaveBeenCalled();
  });
});
