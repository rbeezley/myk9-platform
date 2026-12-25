/** MYK9-3511: signing out removes the unfinished show draft from this device. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const auth = vi.hoisted(() => ({
  signOut: vi.fn(),
  listener: undefined as ((event: string, session: unknown) => void) | undefined,
}));
const draft = vi.hoisted(() => ({ clearWizardDraft: vi.fn() }));

const marks = vi.hoisted(() => ({
  markShowDraftSignedOut: vi.fn(),
  signedInAccountId: vi.fn(),
}));

vi.mock('@/store/wizardStore.owner', () => draft);
vi.mock('@/store/showDraftCleanup', () => marks);
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-a' } } } }),
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        auth.listener = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      signOut: auth.signOut,
    },
  },
  default: undefined,
}));
vi.mock('@/services/notifications/releaseDevicePush', () => ({
  deleteDevicePushRow: vi.fn().mockResolvedValue(undefined),
  dropSignedOutDevicePush: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { clearCachedHideCounts: vi.fn().mockResolvedValue(undefined) },
}));

import { useAuth } from '@/hooks/useAuth';

async function signedIn() {
  const { result } = renderHook(() => useAuth());
  await waitFor(() => expect(result.current.loading).toBe(false));
  return result;
}

describe('useAuth sign-out and the unfinished show draft', () => {
  beforeEach(() => {
    auth.signOut.mockReset().mockResolvedValue({ error: null });
    draft.clearWizardDraft.mockReset().mockResolvedValue(undefined);
  });

  it('clears the draft', async () => {
    const result = await signedIn();
    await act(() => result.current.signOut());

    expect(draft.clearWizardDraft).toHaveBeenCalledTimes(1);
  });

  it('clears the draft on a sign-out this tab did not ask for', async () => {
    await signedIn();
    act(() => auth.listener?.('SIGNED_OUT', null));

    await waitFor(() => expect(draft.clearWizardDraft).toHaveBeenCalledTimes(1));
  });

  // MYK9-3556: noted before the cleanup code is loaded, which can fail.
  it('notes which account signed out, even when the cleanup cannot run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    draft.clearWizardDraft.mockRejectedValue(new Error('chunk not cached'));
    await signedIn();
    act(() => auth.listener?.('INITIAL_SESSION', { user: { id: 'user-a' } }));
    act(() => auth.listener?.('SIGNED_OUT', null));

    expect(marks.markShowDraftSignedOut).toHaveBeenCalledWith('user-a');
  });

  it('keeps the draft when the sign-out fails', async () => {
    auth.signOut.mockResolvedValue({ error: new Error('storage blocked') });
    const result = await signedIn();

    await expect(result.current.signOut()).rejects.toThrow('storage blocked');
    expect(draft.clearWizardDraft).not.toHaveBeenCalled();
  });

  it('still signs out when the draft cannot be cleared', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    draft.clearWizardDraft.mockRejectedValue(new Error('no database'));
    const result = await signedIn();

    await expect(result.current.signOut()).resolves.toBeUndefined();
  });
});
