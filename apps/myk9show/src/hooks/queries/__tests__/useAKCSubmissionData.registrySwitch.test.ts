// MYK9-2735: switching registry on the Results Submission page re-keys this query (the page
// passes '' while another registry is selected). The app's global placeholder would keep the
// earlier file on screen until the fresh read landed; the read must show loading, or its error.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createAppQueryClient } from '@/lib/queryClient';
import { useAKCSubmissionData } from '../useAKCSubmissionData';

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'auth-user-1' } }),
}));

const SHOW_ID = '3f2b8c1e-9d4a-4e7b-8a61-5c0d2e9f7a14';

const mockSupabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: mockSupabase }));

const chain = (terminal: Record<string, unknown>) => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  ...terminal,
});

/** A show with no Scent Work trials: the smallest read that still succeeds. */
function mockEmptyShowRead(opts: { gate?: Promise<void>; failShowRead?: boolean } = {}) {
  mockSupabase.from.mockImplementation((table: string) => {
    switch (table) {
      case 'shows':
        return chain({
          single: vi.fn(async () => {
            if (opts.gate) await opts.gate;
            if (opts.failShowRead) return { data: null, error: { message: 'boom', status: 400 } };
            return {
              data: { id: SHOW_ID, name: 'Spring Trial', club_id: null, clubs: null },
              error: null,
            };
          }),
        });
      case 'people':
        return chain({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) });
      case 'trials':
        return chain({ order: vi.fn().mockResolvedValue({ data: [], error: null }) });
      default:
        return chain({
          order: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: [], error: null }),
        });
    }
  });
}

function setup() {
  const client = createAppQueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
  return renderHook(({ id }: { id: string }) => useAKCSubmissionData(id), {
    wrapper,
    initialProps: { id: SHOW_ID },
  });
}

describe('useAKCSubmissionData: registry switch (MYK9-2735)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading, not the earlier file, when the registry is switched back', async () => {
    mockEmptyShowRead();
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.show.name).toBe('Spring Trial');

    // Switch to another registry: the page disables the read.
    rerender({ id: '' });
    // gcTime 0 drops the earlier key's cache entry on the next tick.
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(result.current.data).toBeUndefined();

    // Switch back while the fresh read is held open.
    let release!: () => void;
    mockEmptyShowRead({ gate: new Promise<void>(resolve => (release = resolve)) });
    rerender({ id: SHOW_ID });
    await waitFor(() => expect(result.current.isLoading).toBe(true));
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPlaceholderData).toBe(false);

    release();
    await waitFor(() => expect(result.current.data?.show.name).toBe('Spring Trial'));
  });

  it('shows the error, never the earlier file, when the fresh read fails', async () => {
    mockEmptyShowRead();
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender({ id: '' });
    await new Promise(resolve => setTimeout(resolve, 10));
    mockEmptyShowRead({ failShowRead: true });
    rerender({ id: SHOW_ID });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});
