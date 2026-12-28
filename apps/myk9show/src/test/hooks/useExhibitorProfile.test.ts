/**
 * Unit tests for useExhibitorProfile hook
 * Tests profile fetching, creation, and derived state
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';

// Mock user from auth context
const mockUser = { id: 'user-123', email: 'test@example.com' };
let currentUser: typeof mockUser | null = mockUser;

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: currentUser }),
}));

// Mock Supabase. select() captures its argument so tests can branch on whether
// which columns the nested person select requested.
const mockSupabaseQuery = vi.fn();
const mockSupabaseInsert = vi.fn();
const mockSupabaseUpdate = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: (selectArg?: string) => ({
        eq: (column: string, value: string) => ({
          maybeSingle: () =>
            mockSupabaseQuery(table, 'maybeSingle', { column, value, select: selectArg }),
          single: () => mockSupabaseQuery(table, 'single', { column, value, select: selectArg }),
        }),
      }),
      insert: (data: Record<string, unknown>) => ({
        select: () => ({
          single: () => mockSupabaseInsert(table, data),
        }),
      }),
      update: (data: Record<string, unknown>) => ({
        // Awaitable directly, or through .select().single() like a returning update.
        eq: (column: string, value: string) => {
          const result = mockSupabaseUpdate(table, data, { column, value });
          return Object.assign(Promise.resolve(result), {
            select: () => ({ single: () => Promise.resolve(result) }),
          });
        },
      }),
    }),
  },
}));

// Create a wrapper component with QueryClient
function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
}

function createWrapper(queryClient = createQueryClient()) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

describe('useExhibitorProfile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentUser = mockUser;

    // Default mock responses
    mockSupabaseQuery.mockResolvedValue({ data: null, error: null });
    mockSupabaseInsert.mockResolvedValue({ data: null, error: null });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('onboarding completion', () => {
    it('updates cached profile completion state before refetch so completion redirect cannot see stale state', async () => {
      const mockProfile = {
        id: 'profile-123',
        person_id: 'person-456',
        auth_user_id: 'user-123',
        default_handler_id: null,
        subscription_tier: 'free',
        subscription_expires_at: null,
        stripe_customer_id: null,
        onboarding_completed_at: null,
        created_at: '2026-07-06T00:00:00.000Z',
        updated_at: '2026-07-06T00:00:00.000Z',
      };

      mockSupabaseQuery.mockResolvedValue({ data: mockProfile, error: null });
      mockSupabaseUpdate.mockResolvedValue({ error: null });
      const queryClient = createQueryClient();

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(queryClient),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const completedAt = await result.current.completeOnboarding([]);

      expect(completedAt).toEqual(expect.any(String));
      expect(
        queryClient.getQueryData<{ onboarding_completed_at: string | null }>([
          'exhibitorProfile',
          'user-123',
        ])?.onboarding_completed_at
      ).toBe(completedAt);
      expect(mockSupabaseUpdate).toHaveBeenCalledWith(
        'exhibitor_profiles',
        { onboarding_completed_at: completedAt, onboarded_roles: [] },
        { column: 'id', value: 'profile-123' }
      );
    });

    // MYK9-970: a role gained after onboarding reruns only that role's step.
    // Finishing it must merge the role into onboarded_roles and keep the
    // original completion stamp, never restamp it.
    it('merges finished role steps and keeps an existing completion stamp', async () => {
      const mockProfile = {
        id: 'profile-123',
        person_id: 'person-456',
        auth_user_id: 'user-123',
        default_handler_id: null,
        subscription_tier: 'free',
        subscription_expires_at: null,
        stripe_customer_id: null,
        onboarding_completed_at: '2026-07-07T12:00:00.000Z',
        onboarded_roles: ['judge'],
        created_at: '2026-07-06T00:00:00.000Z',
        updated_at: '2026-07-06T00:00:00.000Z',
      };

      mockSupabaseQuery.mockResolvedValue({ data: mockProfile, error: null });
      mockSupabaseUpdate.mockResolvedValue({ error: null });
      const queryClient = createQueryClient();

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(queryClient),
      });

      await waitFor(() => {
        expect(result.current.profile?.onboarded_roles).toEqual(['judge']);
      });

      await result.current.completeOnboarding(['secretary', 'judge']);

      expect(mockSupabaseUpdate).toHaveBeenCalledWith(
        'exhibitor_profiles',
        {
          onboarding_completed_at: '2026-07-07T12:00:00.000Z',
          onboarded_roles: ['judge', 'secretary'],
        },
        { column: 'id', value: 'profile-123' }
      );
      expect(
        queryClient.getQueryData<{ onboarded_roles: string[] }>(['exhibitorProfile', 'user-123'])
          ?.onboarded_roles
      ).toEqual(['judge', 'secretary']);
    });
  });

  // MYK9-1010: the onboarding address must reach `people`, whichever path saves it.
  describe('mailing address writes', () => {
    const address = {
      streetAddress: '1 Main St',
      city: 'Tulsa',
      state: 'OK',
      zipCode: '74101',
    };
    const addressColumns = {
      street_address: '1 Main St',
      city: 'Tulsa',
      state: 'OK',
      zip_code: '74101',
    };
    const existingProfile = {
      id: 'profile-123',
      person_id: 'person-456',
      auth_user_id: 'user-123',
      onboarding_completed_at: null,
      person: { id: 'person-456', first_name: 'Casey', last_name: 'Morgan' },
    };

    it('saves name, phone and address onto the existing person', async () => {
      mockSupabaseQuery.mockResolvedValue({ data: existingProfile, error: null });
      mockSupabaseUpdate.mockResolvedValue({ data: { id: 'person-456' }, error: null });

      const { result } = renderHook(() => useExhibitorProfile(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.profile?.person_id).toBe('person-456'));

      await result.current.savePersonDetailsAsync({
        firstName: 'Casey',
        lastName: 'Morgan',
        email: 'test@example.com',
        address,
      });

      expect(mockSupabaseUpdate).toHaveBeenCalledWith(
        'people',
        { first_name: 'Casey', last_name: 'Morgan', phone: null, ...addressColumns },
        { column: 'id', value: 'person-456' }
      );
    });

    it('fails when the update matched no row instead of reporting a save', async () => {
      mockSupabaseQuery.mockResolvedValue({ data: existingProfile, error: null });
      const noRow = { code: 'PGRST116', message: 'no rows' };
      mockSupabaseUpdate.mockResolvedValue({ data: null, error: noRow });

      const { result } = renderHook(() => useExhibitorProfile(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.profile?.person_id).toBe('person-456'));

      await expect(
        result.current.savePersonDetailsAsync({
          firstName: 'Casey',
          lastName: 'Morgan',
          email: 'test@example.com',
          address,
        })
      ).rejects.toEqual(noRow);
    });

    it('writes the address when signup already created the person (create path)', async () => {
      mockSupabaseQuery.mockImplementation((table: string) => {
        if (table === 'people') return Promise.resolve({ data: { id: 'person-456' }, error: null });
        return Promise.resolve({ data: null, error: null });
      });
      mockSupabaseInsert.mockImplementation((table: string) =>
        Promise.resolve(
          table === 'people'
            ? { data: null, error: { code: '23505', message: 'duplicate' } }
            : { data: { id: 'profile-new', person_id: 'person-456' }, error: null }
        )
      );
      mockSupabaseUpdate.mockResolvedValue({ data: { id: 'person-456' }, error: null });

      const { result } = renderHook(() => useExhibitorProfile(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      await result.current.createProfileAsync({
        firstName: 'Casey',
        lastName: 'Morgan',
        email: 'test@example.com',
        address,
      });

      expect(mockSupabaseUpdate).toHaveBeenCalledWith('people', addressColumns, {
        column: 'id',
        value: 'person-456',
      });
    });
  });

  describe('initial state', () => {
    it('should return loading state initially when user is logged in', async () => {
      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      expect(result.current.isLoading).toBe(true);
      expect(result.current.profile).toBeUndefined();
    });

    it('should not fetch when user is not logged in', async () => {
      currentUser = null;

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(mockSupabaseQuery).not.toHaveBeenCalled();
    });
  });

  describe('profile fetching', () => {
    it('should fetch profile for logged in user', async () => {
      const mockProfile = {
        id: 'profile-123',
        person_id: 'person-456',
        auth_user_id: 'user-123',
        subscription_tier: 'free',
        person: {
          id: 'person-456',
          first_name: 'John',
          last_name: 'Doe',
          email: 'john@example.com',
          phone: null,
        },
      };

      mockSupabaseQuery.mockResolvedValue({ data: mockProfile, error: null });

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // Check key properties (mapping function adds defaults for missing fields)
      expect(result.current.profile?.id).toBe('profile-123');
      expect(result.current.profile?.person_id).toBe('person-456');
      expect(result.current.profile?.auth_user_id).toBe('user-123');
      expect(result.current.profile?.subscription_tier).toBe('free');
      expect(result.current.profile?.person?.first_name).toBe('John');
      expect(result.current.hasProfile).toBe(true);
      expect(result.current.needsOnboarding).toBe(false);
    });

    it('should handle fetch error', async () => {
      const mockError = new Error('Database error');
      mockSupabaseQuery.mockResolvedValue({ data: null, error: mockError });

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBeTruthy();
    });
  });

  // The `early_adopter_until` column, and the retry-without-column fallback
  // that guarded a DB missing its migration, were removed in task 8.2 when the
  // legacy entitlement storage was dropped. Founding status now comes from its
  // grant via useEntitlement, so there is no optional column to probe for.
  //
  // The one case worth keeping from that suite: a real fetch error must still
  // surface rather than being swallowed by a retry that no longer exists.
  describe('fetch error propagation', () => {
    it('surfaces a non-column error and does not retry', async () => {
      mockSupabaseQuery.mockResolvedValue({
        data: null,
        error: { code: '08006', message: 'connection failure', details: null },
      });

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBeTruthy();
      expect(mockSupabaseQuery).toHaveBeenCalledTimes(1);
    });
  });

  describe('derived state', () => {
    it('does not treat a paused cold query as a missing profile', () => {
      onlineManager.setOnline(false);
      try {
        const { result } = renderHook(() => useExhibitorProfile(), {
          wrapper: createWrapper(),
        });

        expect(result.current.profile).toBeUndefined();
        expect(result.current.needsOnboarding).toBe(false);
        // MYK9-347: `onboardingCompleted` cannot carry this on its own — with no
        // row it is false whether the exhibitor is onboarded or not, and that is
        // exactly the operand that kept redirecting them. `profileSettled` is
        // what tells a consumer the answer is unknown rather than "not done".
        expect(result.current.onboardingCompleted).toBe(false);
        expect(result.current.profileSettled).toBe(false);
      } finally {
        onlineManager.setOnline(true);
      }
    });

    it('should return needsOnboarding=true when user exists but profile does not', async () => {
      mockSupabaseQuery.mockResolvedValue({ data: null, error: null });

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.needsOnboarding).toBe(true);
      expect(result.current.hasProfile).toBe(false);
    });

    it('should return hasProfile=true when profile exists', async () => {
      const mockProfile = {
        id: 'profile-123',
        person_id: 'person-456',
        auth_user_id: 'user-123',
        subscription_tier: 'free',
      };

      mockSupabaseQuery.mockResolvedValue({ data: mockProfile, error: null });

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.hasProfile).toBe(true);
      expect(result.current.needsOnboarding).toBe(false);
    });

    it('should return needsOnboarding=false when loading', () => {
      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      // While loading
      expect(result.current.needsOnboarding).toBe(false);
    });

    it('should return needsOnboarding as falsy when no user', async () => {
      currentUser = null;

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // When user is null, the expression `!isLoading && user && !profile` returns null/falsy
      expect(result.current.needsOnboarding).toBeFalsy();
    });
  });

  describe('hook interface', () => {
    it('should return expected interface shape', async () => {
      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      // Check all expected properties exist
      expect(result.current).toHaveProperty('profile');
      expect(result.current).toHaveProperty('isLoading');
      expect(result.current).toHaveProperty('error');
      expect(result.current).toHaveProperty('refetch');
      expect(result.current).toHaveProperty('needsOnboarding');
      expect(result.current).toHaveProperty('hasProfile');
      expect(result.current).toHaveProperty('createProfile');
      expect(result.current).toHaveProperty('createProfileAsync');
      expect(result.current).toHaveProperty('isCreatingProfile');
      expect(result.current).toHaveProperty('createProfileError');
    });

    it('should have correct types for return values', async () => {
      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      expect(typeof result.current.isLoading).toBe('boolean');
      expect(typeof result.current.needsOnboarding).toBe('boolean');
      expect(typeof result.current.hasProfile).toBe('boolean');
      expect(typeof result.current.isCreatingProfile).toBe('boolean');
      expect(typeof result.current.refetch).toBe('function');
      expect(typeof result.current.createProfile).toBe('function');
      expect(typeof result.current.createProfileAsync).toBe('function');
    });
  });

  describe('mutation state', () => {
    it('should start with isCreatingProfile=false', async () => {
      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      expect(result.current.isCreatingProfile).toBe(false);
    });

    it('should start with createProfileError=null', async () => {
      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      expect(result.current.createProfileError).toBeNull();
    });
  });

  describe('refetch functionality', () => {
    it('should provide a refetch function', async () => {
      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      expect(typeof result.current.refetch).toBe('function');
    });
  });

  describe('ExhibitorProfile interface', () => {
    it('should return profile with expected structure', async () => {
      const mockProfile = {
        id: 'profile-123',
        person_id: 'person-456',
        auth_user_id: 'user-123',
        default_handler_id: null,
        subscription_tier: 'premium',
        subscription_expires_at: '2025-01-01',
        stripe_customer_id: 'cus_123',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-02T00:00:00Z',
        person: {
          id: 'person-456',
          first_name: 'Jane',
          last_name: 'Smith',
          email: 'jane@example.com',
          phone: '+1234567890',
        },
      };

      mockSupabaseQuery.mockResolvedValue({ data: mockProfile, error: null });

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const profile = result.current.profile;
      expect(profile).toBeDefined();
      expect(profile?.id).toBe('profile-123');
      expect(profile?.subscription_tier).toBe('premium');
      expect(profile?.person?.first_name).toBe('Jane');
      expect(profile?.person?.last_name).toBe('Smith');
    });
  });

  describe('saving the address from an entry (MYK9-3676)', () => {
    it('keeps it out of the error log and fills the account form copy too', async () => {
      mockSupabaseQuery.mockResolvedValue({
        data: { id: 'profile-123', person_id: 'person-456', auth_user_id: 'user-123' },
        error: null,
      });
      mockSupabaseUpdate.mockResolvedValue({ error: null });
      const queryClient = new QueryClient();
      const accountKey = ['users', 'currentProfile', 'user-123'];
      queryClient.setQueryData(accountKey, { id: 'person-456', city: '', phone: '555' });

      const { result } = renderHook(() => useExhibitorProfile(), {
        wrapper: createWrapper(queryClient),
      });
      await waitFor(() => expect(result.current.hasProfile).toBe(true));
      await result.current.saveOwnAddressAsync({ city: 'Salem' });

      expect(mockSupabaseUpdate).toHaveBeenCalledWith(
        'people',
        { city: 'Salem' },
        { column: 'id', value: 'person-456' }
      );
      expect(queryClient.getQueryData(accountKey)).toEqual({
        id: 'person-456',
        city: 'Salem',
        phone: '555',
      });
      expect(queryClient.getMutationCache().getAll()[0]?.meta).toEqual({
        sensitiveVariables: true,
      });
    });
  });
});
