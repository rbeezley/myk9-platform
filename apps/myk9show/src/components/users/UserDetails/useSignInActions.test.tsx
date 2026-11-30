/**
 * MYK9-2559 PR D2: "Send password reset" calls `admin-generate-reset-link` for the person
 * and reports what the function actually did. The link is emailed; nothing here ever sees it.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { useSendPasswordReset } from './useSignInActions';
import { mockSupabase } from '@/test/mocks/supabase';
import { notifications } from '@/lib/notifications';
import { queryKeys } from '@/lib/queryClient';

vi.mock('@/lib/notifications', () => ({
  notifications: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const client = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSupabase.functions.invoke.mockReset();
  mockSupabase.functions.invoke.mockResolvedValue({
    data: { ok: true, outcome: 'sent', deliveredTo: 'pat@auth.example.test' },
    error: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSendPasswordReset', () => {
  it('invokes admin-generate-reset-link with only the person id', async () => {
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() =>
      expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('admin-generate-reset-link', {
        body: { personId: 'p1' },
      })
    );
  });

  it('names the address it went to, never a link, and refreshes the sign-in status', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() =>
      expect(notifications.success).toHaveBeenCalledWith(
        'Password reset sent to pat@auth.example.test.'
      )
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.users.signInStatus('p1') });
  });

  it('says only "sent" when the function names no address', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { ok: true, outcome: 'sent' },
      error: null,
    });
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() => expect(notifications.success).toHaveBeenCalledWith('Password reset sent.'));
  });

  it('shows an already-sent answer as a notice, not an error', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { ok: true, outcome: 'already_sent', sentAt: new Date().toISOString() },
      error: null,
    });
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() =>
      expect(notifications.info).toHaveBeenCalledWith(expect.stringMatching(/^Already sent /))
    );
    expect(notifications.error).not.toHaveBeenCalled();
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it.each([
    ['not_found', 'This person no longer exists. No password reset was sent.'],
    ['no_account', 'This person has no account to reset. Use Send Invitation instead.'],
  ])('reports a %s answer as an error, never as sent', async (outcome, message) => {
    mockSupabase.functions.invoke.mockResolvedValue({ data: { ok: false, outcome }, error: null });
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() => expect(notifications.error).toHaveBeenCalledWith(message));
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown outcome', { ok: true, outcome: 'mystery' }],
    ['an empty body', null],
  ])('never announces success for %s, and refreshes the sign-in status', async (_label, data) => {
    mockSupabase.functions.invoke.mockResolvedValue({ data, error: null });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        'No password reset was sent. Please try again.'
      )
    );
    expect(notifications.success).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.users.signInStatus('p1') });
  });

  it('names the password confirmation when the step-up prompt was cancelled', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        context: new Response(JSON.stringify({ error: 'step_up_required' }), { status: 403 }),
      }),
    });
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        'No password reset was sent. Confirm your password to continue.'
      )
    );
  });

  it('shows an error when the function fails', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null,
      error: new Error('boom'),
    });
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => result.current.sendPasswordReset('p1'));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        'Could not send the password reset. Please try again.'
      )
    );
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it('does not send twice on a double click', async () => {
    const { result } = renderHook(() => useSendPasswordReset(), { wrapper });

    act(() => {
      result.current.sendPasswordReset('p1');
      result.current.sendPasswordReset('p1');
    });

    await waitFor(() => expect(notifications.success).toHaveBeenCalled());
    expect(mockSupabase.functions.invoke).toHaveBeenCalledTimes(1);
  });
});
