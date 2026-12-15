import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor, createTestQueryClient } from '@/test/utils/testUtils';

const mockRpc = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
}));

import {
  useWizardClubWaivers,
  WAIVERS_UNACCEPTED_REASON,
  WAIVERS_UNAVAILABLE_REASON,
} from './useWizardClubWaivers';

const row = {
  waiver_id: 'w-1',
  version_id: 'v-3',
  version: 3,
  title: 'Grounds rules',
  body: 'Text',
};

function setup(props: { dogIds: string[]; enabled?: boolean }) {
  const client = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    ({ dogIds, enabled }: { dogIds: string[]; enabled: boolean }) =>
      useWizardClubWaivers({ showId: 'show-1', dogIds, enabled }),
    { wrapper, initialProps: { dogIds: props.dogIds, enabled: props.enabled ?? true } }
  );
}

describe('useWizardClubWaivers (MYK9-3064)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it('asks nothing of a staff entry', () => {
    const { result } = setup({ dogIds: ['dog-a'], enabled: false });
    expect(result.current.status).toBe('none');
    expect(result.current.blockedReason).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('a show with no waivers blocks nothing', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('none'));
    expect(result.current.blockedReason).toBeNull();
  });

  it('blocks until signed, and a dog added afterwards needs a new signature', async () => {
    mockRpc.mockResolvedValue({ data: [row], error: null });
    const { result, rerender } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.blockedReason).toBe(WAIVERS_UNACCEPTED_REASON);

    act(() => result.current.setSignedName('Pat Owner'));
    expect(result.current.signedName).toBe('Pat Owner');
    expect(result.current.blockedReason).toBeNull();

    rerender({ dogIds: ['dog-a', 'dog-b'], enabled: true });
    expect(result.current.signedName).toBe('');
    expect(result.current.blockedReason).toBe(WAIVERS_UNACCEPTED_REASON);
  });

  it('a failed read blocks the entry; it never waives the waiver', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(result.current.blockedReason).toBe(WAIVERS_UNAVAILABLE_REASON);
  });

  it('records the signed versions for every dog with the typed name; a changed waiver clears it', async () => {
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'get_show_waivers'
        ? { data: [row], error: null }
        : { data: null, error: { code: '55000', hint: 'waiver_changed', message: 'stale' } }
    );
    const { result } = setup({ dogIds: ['dog-b', 'dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setSignedName('Pat Owner'));

    await act(async () => {
      await expect(result.current.record()).rejects.toThrow(/changed Grounds rules/);
    });
    expect(mockRpc).toHaveBeenCalledWith('record_waiver_acceptances', {
      p_show_id: 'show-1',
      p_dog_ids: ['dog-a', 'dog-b'],
      p_waiver_version_ids: ['v-3'],
      p_method: 'online',
      p_signed_name: 'Pat Owner',
    });
    expect(result.current.signedName).toBe('');
  });

  // Codex PR 5286: the page may show an old list. Submit reads it fresh and records nothing
  // unless she saw exactly what the show requires now.
  it('a waiver the club added since the page loaded stops the record and asks again', async () => {
    const added = { ...row, waiver_id: 'w-2', version_id: 'v-9', version: 1, title: 'Rules 2' };
    let reads = 0;
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_show_waivers') {
        reads += 1;
        return { data: reads === 1 ? [row] : [row, added], error: null };
      }
      return { data: [], error: null };
    });
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setSignedName('Pat Owner'));

    await act(async () => {
      await expect(result.current.record()).rejects.toThrow(/changed the waivers for this show/);
    });
    expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
    await waitFor(() => expect(result.current.waivers).toHaveLength(2));
    expect(result.current.signedName).toBe('');
    expect(result.current.blockedReason).toBe(WAIVERS_UNACCEPTED_REASON);
  });

  it('a show that gained a waiver after a no-waiver load stops the record', async () => {
    let reads = 0;
    mockRpc.mockImplementation(async () => {
      reads += 1;
      return { data: reads === 1 ? [] : [row], error: null };
    });
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('none'));

    await act(async () => {
      await expect(result.current.record()).rejects.toThrow(/changed the waivers for this show/);
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('a removed waiver (waiver_not_required) clears the signature and asks again', async () => {
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'get_show_waivers'
        ? { data: [row], error: null }
        : { data: null, error: { code: '22023', hint: 'waiver_not_required', message: 'gone' } }
    );
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setSignedName('Pat Owner'));

    await act(async () => {
      await expect(result.current.record()).rejects.toThrow(/changed the waivers for this show/);
    });
    expect(result.current.signedName).toBe('');
  });

  it('a show with no waivers, still none at submit, records nothing', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('none'));
    await act(async () => {
      await result.current.record();
    });
    expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
  });

  // Codex PR 5286 round 2: offline, Submit is refused at once instead of waiting to reconnect.
  it('refuses at once when offline, even at a show with no waivers', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('none'));
    mockRpc.mockClear();
    onlineManager.setOnline(false);
    try {
      await act(async () => {
        await expect(result.current.record()).rejects.toThrow(/You are offline/);
      });
      expect(mockRpc).not.toHaveBeenCalled();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  // Codex PR 5286 round 4: emptying the entry and building it again asks again.
  it('an emptied entry rebuilt for the same dog is not pre-signed', async () => {
    mockRpc.mockResolvedValue({ data: [row], error: null });
    const { result, rerender } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setSignedName('Pat Owner'));
    expect(result.current.signedName).toBe('Pat Owner');

    rerender({ dogIds: [], enabled: true });
    rerender({ dogIds: ['dog-a'], enabled: true });
    expect(result.current.signedName).toBe('');
    expect(result.current.blockedReason).toBe(WAIVERS_UNACCEPTED_REASON);
  });

  it('a one-letter name does not unblock the entry', async () => {
    mockRpc.mockResolvedValue({ data: [row], error: null });
    const { result } = setup({ dogIds: ['dog-a'] });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setSignedName(' P '));
    expect(result.current.blockedReason).toBe(WAIVERS_UNACCEPTED_REASON);
    act(() => result.current.setSignedName('Pat Owner'));
    expect(result.current.blockedReason).toBeNull();
  });
});
