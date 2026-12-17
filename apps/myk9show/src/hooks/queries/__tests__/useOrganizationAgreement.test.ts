import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useOrganizationAgreement } from '../useOrganizationAgreement';

// [EXPANDED] testUtils exports createTestQueryClient but not a wrapper component.
// Build an inline wrapper for renderHook using React.createElement to avoid JSX in .ts file.
function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

// Mock supabase
const session = vi.hoisted(() => ({ user: { id: 'u1', is_anonymous: false } as object | null }));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
    auth: { getSession: vi.fn(async () => ({ data: { session: { user: session.user } } })) },
  },
}));

import { supabase } from '@/services/database/supabaseClient';

const mockFrom = supabase.from as ReturnType<typeof vi.fn>;

function mockRead(result: { data: unknown; error: unknown; status?: number }) {
  mockFrom.mockReturnValue({
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue(result),
      }),
    }),
  });
}

describe('useOrganizationAgreement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    session.user = { id: 'u1', is_anonymous: false };
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    onlineManager.setOnline(true);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  // MYK9-3137: a late entry at the table with no internet.
  describe('with no internet', () => {
    it('serves the copy an earlier online read left on the device', async () => {
      mockRead({
        data: { organization: 'AKC', agreement_text: 'Saved agreement text' },
        error: null,
      });
      const online = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(online.result.current.isSuccess).toBe(true));
      online.unmount();

      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      onlineManager.setOnline(false);
      mockFrom.mockClear();
      const { result } = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toEqual({
        organization: 'AKC',
        agreement_text: 'Saved agreement text',
      });
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it('falls back to the copy when the read never reaches the server', async () => {
      mockRead({
        data: { organization: 'AKC', agreement_text: 'Saved agreement text' },
        error: null,
      });
      const online = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(online.result.current.isSuccess).toBe(true));
      online.unmount();

      mockRead({
        data: null,
        error: { message: 'TypeError: Failed to fetch', code: '' },
        status: 0,
      });
      const { result } = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data?.agreement_text).toBe('Saved agreement text');
    });

    it('keeps blocking when this registry was never read online (never skips the agreement)', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      onlineManager.setOnline(false);
      mockRead({
        data: null,
        error: { message: 'TypeError: Failed to fetch', code: '' },
        status: 0,
      });
      const { result } = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.isSuccess).toBe(false);
      // Fails at once without touching the network.
      expect(mockFrom).not.toHaveBeenCalled();
      // The app's retry rule never retries a 4xx, so the block shows at once.
      expect((result.current.error as { status?: number }).status).toBe(400);
    });

    it('remembers that a registry has no agreement', async () => {
      mockRead({ data: null, error: null });
      const online = renderHook(() => useOrganizationAgreement('UKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(online.result.current.isSuccess).toBe(true));
      online.unmount();

      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      onlineManager.setOnline(false);
      mockFrom.mockClear();
      const { result } = renderHook(() => useOrganizationAgreement('UKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toBeNull();
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it('never saves what a ringside passcode (anonymous) session reads', async () => {
      session.user = { id: 'anon', is_anonymous: true };
      mockRead({ data: null, error: null });
      const online = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(online.result.current.isSuccess).toBe(true));
      online.unmount();
      expect(window.localStorage.length).toBe(0);
    });

    it('does not use the copy when a gateway answers with a status', async () => {
      mockRead({
        data: { organization: 'AKC', agreement_text: 'Saved agreement text' },
        error: null,
      });
      const online = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(online.result.current.isSuccess).toBe(true));
      online.unmount();

      mockRead({ data: null, error: { message: 'Too many requests', code: '' }, status: 429 });
      const { result } = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(result.current.isError).toBe(true));
    });

    it('does not read at all when disabled', () => {
      const { result } = renderHook(() => useOrganizationAgreement('AKC', false), {
        wrapper: createWrapper(),
      });
      expect(result.current.isFetching).toBe(false);
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it('does not use the copy when the server answers with an error', async () => {
      mockRead({
        data: { organization: 'AKC', agreement_text: 'Saved agreement text' },
        error: null,
      });
      const online = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(online.result.current.isSuccess).toBe(true));
      online.unmount();

      mockRead({ data: null, error: { message: 'permission denied', code: '42501' } });
      const { result } = renderHook(() => useOrganizationAgreement('AKC'), {
        wrapper: createWrapper(),
      });
      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });

  it('returns agreement text for a valid organization', async () => {
    const mockAgreement = {
      organization: 'AKC',
      agreement_text: 'I certify that I am the actual owner...',
    };
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: mockAgreement, error: null }),
        }),
      }),
    });

    const { result } = renderHook(() => useOrganizationAgreement('AKC'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.agreement_text).toBe('I certify that I am the actual owner...');
    expect(mockFrom).toHaveBeenCalledWith('organization_agreements');
  });

  it('is disabled when organization is empty', () => {
    const { result } = renderHook(() => useOrganizationAgreement(''), {
      wrapper: createWrapper(),
    });

    expect(result.current.isFetching).toBe(false);
  });

  // An organization with no configured agreement is a CONFIGURATION FACT, not a
  // failure. Only 'AKC' is seeded (migration 122), and while this resolved as
  // PGRST116 from .single() every UKC and ASCA show blocked entry permanently
  // behind a retry that re-threw forever.
  it('resolves to null when the organization has no agreement configured', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    });

    const { result } = renderHook(() => useOrganizationAgreement('UKC'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(result.current.isError).toBe(false);
  });

  it('returns error when the query genuinely fails', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: null,
            error: { message: 'network unreachable', code: '08006' },
          }),
        }),
      }),
    });

    const { result } = renderHook(() => useOrganizationAgreement('AKC'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});
