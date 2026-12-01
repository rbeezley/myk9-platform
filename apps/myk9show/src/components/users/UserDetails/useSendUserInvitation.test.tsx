/**
 * MYK9-134 — the invitation must report what actually happened.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { useSendUserInvitation } from './useSendUserInvitation';
import { mockSupabase } from '@/test/mocks/supabase';
import { notifications } from '@/lib/notifications';

vi.mock('@/lib/notifications', () => ({
  notifications: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const ARGS = {
  personId: 'p1',
  email: 'pat@example.test',
  firstName: 'Pat',
  roleNames: ['secretary'],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockSupabase.functions.invoke.mockReset();
  mockSupabase.functions.invoke.mockResolvedValue({ data: { ok: true }, error: null });
});

describe('useSendUserInvitation', () => {
  it('calls admin-invite-user with the saved identity details', async () => {
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() =>
      expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('admin-invite-user', {
        body: {
          email: 'pat@example.test',
          firstName: 'Pat',
          roleLabels: ['secretary'],
          // Without this the backend cannot resolve an account whose contact
          // email drifted from its auth email.
          personId: 'p1',
        },
      })
    );
  });

  it('says "invitation" for a first-time invite', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { outcome: 'invited', deliveredTo: 'pat@example.test' },
      error: null,
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() =>
      expect(notifications.success).toHaveBeenCalledWith(
        expect.stringMatching(/invitation sent to pat@example\.test/i)
      )
    );
  });

  it('says "sign-in link" when the address already had an account', async () => {
    // The outcome the edge function reports back; claiming "invitation sent"
    // here would be the MYK9-131 failure all over again.
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { outcome: 'reinvited', deliveredTo: 'pat@example.test' },
      error: null,
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() =>
      expect(notifications.success).toHaveBeenCalledWith(
        expect.stringMatching(/sign-in link sent/i)
      )
    );
  });

  it('names the address the backend actually delivered to', async () => {
    // Drifted contact email: the toast must not claim the new address.
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { outcome: 'reinvited', deliveredTo: 'old.address@example.test' },
      error: null,
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() =>
      expect(notifications.success).toHaveBeenCalledWith(
        expect.stringContaining('old.address@example.test')
      )
    );
    expect(notifications.success).not.toHaveBeenCalledWith(
      expect.stringContaining('pat@example.test')
    );
  });

  it('names no address at all when the backend does not report one', async () => {
    // The app and the edge function deploy independently — Vercel ships on
    // merge, `supabase functions deploy` is manual — so a newer UI can meet an
    // older function. Falling back to the contact email here would recreate the
    // misleading toast for a drifted address.
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { outcome: 'reinvited' },
      error: null,
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() => expect(notifications.success).toHaveBeenCalledWith('Sign-in link sent.'));
    expect(notifications.success).not.toHaveBeenCalledWith(
      expect.stringContaining('pat@example.test')
    );
  });

  it('shows an already-sent result as a notice with the time, never as "sent" (MYK9-2559)', async () => {
    const sentAt = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { ok: true, outcome: 'already_sent', sentAt },
      error: null,
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() =>
      expect(notifications.info).toHaveBeenCalledWith(
        'Already sent 2 minutes ago. Sending again replaces that link.',
        { action: { label: 'Send again', onClick: expect.any(Function) } }
      )
    );
    expect(notifications.success).not.toHaveBeenCalled();
    expect(notifications.error).not.toHaveBeenCalled();
    // The first call did not force.
    expect(mockSupabase.functions.invoke.mock.calls[0][1].body).not.toHaveProperty('force');
  });

  it('"Send again" repeats the call with force: true', async () => {
    mockSupabase.functions.invoke.mockResolvedValueOnce({
      data: { ok: true, outcome: 'already_sent', sentAt: new Date().toISOString() },
      error: null,
    });
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { outcome: 'reinvited', deliveredTo: 'pat@example.test' },
      error: null,
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));
    await waitFor(() => expect(notifications.info).toHaveBeenCalled());
    const options = vi.mocked(notifications.info).mock.calls[0][1] as {
      action: { onClick: () => void };
    };

    act(() => options.action.onClick());

    await waitFor(() =>
      expect(mockSupabase.functions.invoke).toHaveBeenLastCalledWith('admin-invite-user', {
        body: expect.objectContaining({ personId: 'p1', force: true }),
      })
    );
    await waitFor(() => expect(notifications.success).toHaveBeenCalled());
  });

  it.each([
    ['not_found', 'This person no longer exists. No invitation was sent.'],
    ['skipped', 'This person has already signed in. No invitation was sent.'],
    [
      'use_password_reset',
      'This person has not confirmed their email, so no invitation was sent. Use Send password reset in the Actions menu: it confirms their email and lets them set a password.',
    ],
  ])('reports a %s outcome as an error, never as "sent"', async (outcome, message) => {
    // The function answers 200 for these, so `error` is null; only the outcome
    // says nothing was sent.
    mockSupabase.functions.invoke.mockResolvedValue({ data: { ok: true, outcome }, error: null });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() => expect(notifications.error).toHaveBeenCalledWith(message));
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it('refuses to call the function when there is no email on file', async () => {
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation({ ...ARGS, email: null }));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        expect.stringMatching(/add an email address/i)
      )
    );
    expect(mockSupabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('reports a failure as a failure', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null,
      error: new Error('boom'),
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(expect.stringMatching(/could not send/i))
    );
    expect(notifications.success).not.toHaveBeenCalled();
  });

  it('names the password confirmation when the step-up prompt was cancelled (MYK9-1461)', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null,
      error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        context: new Response(JSON.stringify({ error: 'step_up_required' }), { status: 403 }),
      }),
    });
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => result.current.sendInvitation(ARGS));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        'No invitation was sent. Confirm your password to continue.'
      )
    );
  });

  it('does not send twice on a double click', async () => {
    // isPending lags a render behind, so the component-level guard is a ref.
    const { result } = renderHook(() => useSendUserInvitation(), { wrapper });

    act(() => {
      result.current.sendInvitation(ARGS);
      result.current.sendInvitation(ARGS);
    });

    await waitFor(() => expect(notifications.success).toHaveBeenCalled());
    expect(mockSupabase.functions.invoke).toHaveBeenCalledTimes(1);
  });
});
