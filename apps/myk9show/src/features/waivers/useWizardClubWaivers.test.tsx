import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor, createTestQueryClient } from '@/test/utils/testUtils';

const mockRpc = vi.fn();
const abortSignals: AbortSignal[] = [];
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    // A thenable like the real builder, so `.abortSignal()` chains (the Submit re-read uses it).
    rpc: (...args: unknown[]) => {
      const answer = Promise.resolve(mockRpc(...args));
      return Object.assign(answer, {
        abortSignal: (signal: AbortSignal) => {
          abortSignals.push(signal);
          return answer;
        },
      });
    },
  },
}));

// The offline copy is kept per signed-in account.
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'secretary-1',
}));

const unsentDog = vi.hoisted(() => vi.fn(async () => false));
vi.mock('@/features/registration/entrySaveTarget', () => ({ hasUnsentDog: unsentDog }));

import {
  clubWaiverSigner,
  PAPER_WAIVERS_OWNER_UNKNOWN_REASON,
  PAPER_WAIVERS_UNTICKED_REASON,
  useWizardClubWaivers,
  WAIVERS_UNACCEPTED_REASON,
  WAIVERS_UNAVAILABLE_REASON,
  WAIVER_REREAD_DEADLINE_MS,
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
    abortSignals.length = 0;
    window.localStorage.clear();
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

  describe('paper waivers keyed by staff (part 3b)', () => {
    function setupPaper(props: { dogIds: string[]; signer?: string | undefined }) {
      const client = createTestQueryClient();
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      return renderHook(
        ({ dogIds, signer }: { dogIds: string[]; signer: string | undefined }) =>
          useWizardClubWaivers({
            showId: 'show-1',
            dogIds,
            enabled: true,
            mode: 'paper',
            signerPersonId: signer,
          }),
        { wrapper, initialProps: { dogIds: props.dogIds, signer: props.signer } }
      );
    }
    const second = { ...row, waiver_id: 'w-2', version_id: 'v-9', version: 1, title: 'Parking' };

    // MYK9-3109: the late-entry desk saves the entry on the device, and its ticks with it.
    describe('offline desk', () => {
      function setupDesk(client = createTestQueryClient()) {
        const wrapper = ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        );
        return renderHook(
          () =>
            useWizardClubWaivers({
              showId: 'show-1',
              dogIds: ['dog-a'],
              enabled: true,
              mode: 'paper',
              signerPersonId: 'owner-1',
              canFileOffline: true,
            }),
          { wrapper }
        );
      }

      /** Reads the list online once, as the desk did before losing signal. */
      async function readOnlineThenGoOffline(list: unknown[]) {
        mockRpc.mockResolvedValue({ data: list, error: null });
        const first = setupDesk();
        await waitFor(() => expect(first.result.current.status).toBe('ready'));
        first.unmount();
        mockRpc.mockClear();
        onlineManager.setOnline(false);
      }

      it('shows the saved waivers and hands the ticks to the entry', async () => {
        await readOnlineThenGoOffline([row, second]);
        try {
          const { result } = setupDesk();
          expect(result.current.status).toBe('ready');
          expect(result.current.blockedReason).toBe(PAPER_WAIVERS_UNTICKED_REASON);
          act(() => {
            result.current.setTicked('v-3', true);
            result.current.setTicked('v-9', true);
          });
          let filing;
          await act(async () => {
            filing = await result.current.record();
          });
          expect(filing).toEqual({ waiverVersionIds: ['v-3', 'v-9'], signerPersonId: 'owner-1' });
          expect(mockRpc).not.toHaveBeenCalled();
        } finally {
          onlineManager.setOnline(true);
        }
      });

      it('files the version the desk saw when the club changed it while offline', async () => {
        await readOnlineThenGoOffline([row]);
        // The club has since published version 4; this device cannot know.
        mockRpc.mockResolvedValue({ data: [{ ...row, version_id: 'v-4', version: 4 }] });
        try {
          const { result } = setupDesk();
          act(() => result.current.setTicked('v-3', true));
          let filing;
          await act(async () => {
            filing = await result.current.record();
          });
          expect(filing).toEqual({ waiverVersionIds: ['v-3'], signerPersonId: 'owner-1' });
        } finally {
          onlineManager.setOnline(true);
        }
      });

      it('a removed waiver seen on reconnect stops the submit and drops it from the desk', async () => {
        await readOnlineThenGoOffline([row, second]);
        onlineManager.setOnline(true);
        mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'Load failed' } });
        const { result } = setupDesk();
        await waitFor(() => expect(mockRpc).toHaveBeenCalled());
        expect(result.current.status).toBe('ready');
        act(() => {
          result.current.setTicked('v-3', true);
          result.current.setTicked('v-9', true);
        });
        mockRpc.mockResolvedValue({ data: [row], error: null });
        await act(async () => {
          await expect(result.current.record()).rejects.toThrow(/changed the waivers/);
        });
        await waitFor(() => expect(result.current.waivers).toHaveLength(1));
        expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
      });

      it('queues the ticks when the connection drops between the re-read and the record', async () => {
        mockRpc.mockImplementation((name: string) =>
          name === 'record_waiver_acceptances'
            ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
            : { data: [row], error: null }
        );
        const { result } = setupDesk();
        await waitFor(() => expect(result.current.status).toBe('ready'));
        act(() => result.current.setTicked('v-3', true));
        let filing;
        await act(async () => {
          filing = await result.current.record();
        });
        expect(filing).toEqual({ waiverVersionIds: ['v-3'], signerPersonId: 'owner-1' });
      });

      it('online, queues the ticks when a dog has not reached the server yet (MYK9-3666)', async () => {
        mockRpc.mockResolvedValue({ data: [row], error: null });
        unsentDog.mockResolvedValueOnce(true);
        const { result } = setupDesk();
        await waitFor(() => expect(result.current.status).toBe('ready'));
        act(() => result.current.setTicked('v-3', true));
        let filing;
        await act(async () => {
          filing = await result.current.record();
        });
        expect(filing).toEqual({ waiverVersionIds: ['v-3'], signerPersonId: 'owner-1' });
        expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
      });

      it('with no saved copy of a known waiver show, asks the desk to reconnect', async () => {
        window.localStorage.setItem('myk9.showWaiversRequired.v1.show-1', '1');
        onlineManager.setOnline(false);
        try {
          const { result } = setupDesk();
          expect(result.current.status).toBe('unread');
          await act(async () => {
            await expect(result.current.record()).rejects.toThrow(/cannot record them offline/);
          });
        } finally {
          onlineManager.setOnline(true);
        }
      });
    });

    it('blocks until every waiver is ticked, and a new owner starts unticked', async () => {
      mockRpc.mockResolvedValue({ data: [row, second], error: null });
      const { result, rerender } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.tickedVersionIds).toEqual([]);
      expect(result.current.blockedReason).toBe(PAPER_WAIVERS_UNTICKED_REASON);

      act(() => result.current.setTicked('v-3', true));
      expect(result.current.blockedReason).toBe(PAPER_WAIVERS_UNTICKED_REASON);
      act(() => result.current.setTicked('v-9', true));
      expect(result.current.blockedReason).toBeNull();

      rerender({ dogIds: ['dog-a'], signer: 'owner-2' });
      expect(result.current.tickedVersionIds).toEqual([]);
      expect(result.current.blockedReason).toBe(PAPER_WAIVERS_UNTICKED_REASON);
    });

    it("records the ticked versions as paper, signed by the dogs' owner", async () => {
      mockRpc.mockImplementation(async (fn: string) =>
        fn === 'get_show_waivers' ? { data: [row], error: null } : { data: [], error: null }
      );
      const { result } = setupPaper({ dogIds: ['dog-b', 'dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('ready'));
      act(() => result.current.setTicked('v-3', true));

      await act(async () => {
        await result.current.record();
      });
      expect(mockRpc).toHaveBeenCalledWith('record_waiver_acceptances', {
        p_show_id: 'show-1',
        p_dog_ids: ['dog-a', 'dog-b'],
        p_waiver_version_ids: ['v-3'],
        p_method: 'paper',
        p_signer_person_id: 'owner-1',
      });
    });

    it('an unticked waiver is never recorded, even if Submit is reached', async () => {
      mockRpc.mockResolvedValue({ data: [row], error: null });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('ready'));
      await act(async () => {
        await expect(result.current.record()).rejects.toThrow(/signed paper copy/);
      });
      expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
    });

    it('offline at a known waiver show asks the desk to reconnect', async () => {
      mockRpc.mockResolvedValue({ data: [row], error: null });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('ready'));
      act(() => result.current.setTicked('v-3', true));
      mockRpc.mockClear();
      onlineManager.setOnline(false);
      try {
        await act(async () => {
          await expect(result.current.record()).rejects.toThrow(/cannot record them offline/);
        });
        expect(mockRpc).not.toHaveBeenCalled();
      } finally {
        onlineManager.setOnline(true);
      }
    });

    it('offline at a show without waivers keeps the desk working', async () => {
      mockRpc.mockResolvedValue({ data: [], error: null });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('none'));
      mockRpc.mockClear();
      onlineManager.setOnline(false);
      try {
        await act(async () => {
          await result.current.record();
        });
        expect(mockRpc).not.toHaveBeenCalled();
      } finally {
        onlineManager.setOnline(true);
      }
    });

    it('a list never read because the desk was offline does not block keying', async () => {
      onlineManager.setOnline(false);
      try {
        const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
        await waitFor(() => expect(result.current.status).toBe('unread'));
        expect(result.current.blockedReason).toBeNull();
        expect(mockRpc).not.toHaveBeenCalled();
      } finally {
        onlineManager.setOnline(true);
      }
    });

    // Codex PR 5309 r1: the query cache is gone after a while; this device still remembers.
    it('a waiver show seen online earlier asks an offline desk to reconnect, even after the cache is gone', async () => {
      mockRpc.mockResolvedValue({ data: [row], error: null });
      const first = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(first.result.current.status).toBe('ready'));
      first.unmount();
      mockRpc.mockClear();

      onlineManager.setOnline(false);
      try {
        const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
        await waitFor(() => expect(result.current.status).toBe('unread'));
        // Keying is never blocked by an unread list; Submit refuses.
        expect(result.current.blockedReason).toBeNull();
        await act(async () => {
          await expect(result.current.record()).rejects.toThrow(/cannot record them offline/);
        });
        expect(mockRpc).not.toHaveBeenCalled();
      } finally {
        onlineManager.setOnline(true);
      }
    });

    // Codex PR 5309 r1: on a cold offline boot TanStack still thinks it is online.
    it('a cold offline boot (browser offline, TanStack online) does not block a show without known waivers', async () => {
      const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      mockRpc.mockRejectedValue(new TypeError('Failed to fetch'));
      try {
        const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
        expect(result.current.status).toBe('unread');
        expect(result.current.blockedReason).toBeNull();
      } finally {
        onLine.mockRestore();
      }
    });

    // Codex PR 5309 r3: venue Wi-Fi without an uplink leaves both online flags true.
    it('an unreachable server at submit lets the desk key a show without known waivers', async () => {
      mockRpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('unread'));
      expect(result.current.blockedReason).toBeNull();
      await act(async () => {
        await result.current.record();
      });
      expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
    });

    it('an unreachable server at a show known to need waivers asks the desk to reconnect', async () => {
      window.localStorage.setItem('myk9.showWaiversRequired.v1.show-1', '1');
      mockRpc.mockResolvedValue({ data: null, error: { message: 'Load failed' } });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('unread'));
      await waitFor(() => expect(mockRpc).toHaveBeenCalled());
      await act(async () => {
        await expect(result.current.record()).rejects.toThrow(/cannot record them offline/);
      });
    });

    // Codex PR 5309 r6: Wi-Fi with no uplink can stall the request instead of failing it.
    it('a stalled re-read at submit gives up after the deadline and keys a show without known waivers', async () => {
      mockRpc.mockResolvedValue({ data: null, error: { message: 'Load failed' } });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('unread'));
      mockRpc.mockReturnValue(new Promise(() => {}));
      vi.useFakeTimers();
      try {
        let settled = false;
        const submit = result.current.record().then(() => {
          settled = true;
        });
        await vi.advanceTimersByTimeAsync(WAIVER_REREAD_DEADLINE_MS - 1);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await submit;
        expect(settled).toBe(true);
        expect(abortSignals.at(-1)?.aborted).toBe(true);
      } finally {
        vi.useRealTimers();
      }
      expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
    });

    it('a stalled re-read at a show known to need waivers asks the desk to reconnect', async () => {
      window.localStorage.setItem('myk9.showWaiversRequired.v1.show-1', '1');
      mockRpc.mockResolvedValue({ data: null, error: { message: 'Load failed' } });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('unread'));
      mockRpc.mockReturnValue(new Promise(() => {}));
      vi.useFakeTimers();
      try {
        const submit = expect(result.current.record()).rejects.toThrow(
          /cannot record them offline/
        );
        await vi.advanceTimersByTimeAsync(WAIVER_REREAD_DEADLINE_MS);
        await submit;
      } finally {
        vi.useRealTimers();
      }
    });

    // Codex PR 5309 r9: a dog found only by a system-wide search is not in the roster here.
    it('signs only when every entered dog is on file with one owner', () => {
      const dogs = [
        { id: 'dog-a', ownerId: 'owner-1' },
        { id: 'dog-b', ownerId: 'owner-1' },
        { id: 'dog-c', ownerId: 'owner-2' },
        { id: 'dog-d', ownerId: null },
      ];
      expect(clubWaiverSigner('secretary_new', dogs, ['dog-a', 'dog-b'])).toEqual({
        mode: 'paper',
        signerPersonId: 'owner-1',
      });
      for (const entered of [['dog-a', 'dog-x'], ['dog-a', 'dog-c'], ['dog-d'], []]) {
        expect(clubWaiverSigner('secretary_new', dogs, entered).signerPersonId).toBeUndefined();
      }
      expect(clubWaiverSigner('exhibitor', dogs, ['dog-a'])).toEqual({
        mode: 'online',
        signerPersonId: undefined,
      });
    });

    it('with no single owner on file, says so and records nothing', async () => {
      mockRpc.mockResolvedValue({ data: [row], error: null });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: undefined });
      await waitFor(() => expect(result.current.status).toBe('ready'));
      act(() => result.current.setTicked('v-3', true));
      expect(result.current.blockedReason).toBe(PAPER_WAIVERS_OWNER_UNKNOWN_REASON);
      await act(async () => {
        await expect(result.current.record()).rejects.toThrow(/same owner on file/);
      });
      expect(mockRpc).not.toHaveBeenCalledWith('record_waiver_acceptances', expect.anything());
    });

    it('a genuine server error at submit stops the entry with a worded error', async () => {
      mockRpc.mockResolvedValue({ data: null, error: { code: '500', message: 'internal error' } });
      const { result } = setupPaper({ dogIds: ['dog-a'], signer: 'owner-1' });
      await waitFor(() => expect(result.current.status).toBe('unread'));
      await act(async () => {
        await expect(result.current.record()).rejects.toThrow(/could not record the paper waivers/);
      });
    });
  });
});
