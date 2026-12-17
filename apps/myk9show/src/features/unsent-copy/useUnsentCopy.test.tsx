import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';

const { auth, saved, requestUpload } = vi.hoisted(() => ({
  auth: { user: { id: 'me', is_anonymous: false } as { id: string; is_anonymous: boolean } | null },
  saved: { copies: [] as unknown[] },
  requestUpload: vi.fn(),
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: auth.user }) }));
vi.mock('./saveCopyFile', () => ({
  saveCopyFile: async (copy: unknown) => {
    saved.copies.push(copy);
    return 'saved';
  },
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: {
    requestUpload,
    sequencer: { next: (p: number | undefined) => (p ?? 0) + 1 },
  },
}));

import { useUnsentCopy } from './useUnsentCopy';

const change: PendingMutation = {
  id: 'c1',
  authUserId: 'me',
  tableName: 'entries',
  operation: 'UPDATE',
  rowId: 'e1',
  data: { x: 1 },
  timestamp: 1,
  retries: 0,
  status: 'pending',
  sequenceNumber: 1,
};

async function stores() {
  return databaseManager.getDatabase('useUnsentCopy.test');
}

beforeEach(async () => {
  const d = await stores();
  for (const s of [
    REPLICATION_STORES.PENDING_MUTATIONS,
    REPLICATION_STORES.FAILED_MUTATIONS,
    REPLICATION_STORES.SYNC_METADATA,
    REPLICATION_STORES.REPLICATED_TABLES,
  ]) {
    await d.clear(s);
  }
  saved.copies = [];
  auth.user = { id: 'me', is_anonymous: false };
  vi.clearAllMocks();
});

describe('useUnsentCopy', () => {
  it('saves a copy of the queue, then loads it after the laptop was wiped', async () => {
    const d = await stores();
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change);
    const { result } = renderHook(() => useUnsentCopy());
    await act(() => result.current.save());
    expect(saved.copies).toHaveLength(1);
    expect(result.current.message?.text).toContain('Saved a copy of 1 change');

    await d.clear(REPLICATION_STORES.PENDING_MUTATIONS); // browser data wiped
    await d.put(REPLICATION_STORES.REPLICATED_TABLES, { tableName: 'entries', id: 'e1', data: {} });
    const file = new File([JSON.stringify(saved.copies[0])], 'copy.json');
    file.text = async () => JSON.stringify(saved.copies[0]);
    await act(() => result.current.load(file));
    await waitFor(() => expect(result.current.message?.text).toContain('Loaded 1 change'));
    expect(await d.get(REPLICATION_STORES.PENDING_MUTATIONS, 'c1')).toMatchObject({
      data: { x: 1 },
      status: 'pending',
    });
    expect(requestUpload).toHaveBeenCalledTimes(1);
  });

  it('tells a secretary with nothing waiting that there is nothing to save', async () => {
    const { result } = renderHook(() => useUnsentCopy());
    await act(() => result.current.save());
    expect(saved.copies).toHaveLength(0);
    expect(result.current.message?.text).toContain('nothing to save');
  });

  it('says so, and changes nothing, when the file is not a saved copy', async () => {
    const { result } = renderHook(() => useUnsentCopy());
    const bad = new File(['hello'], 'x.json');
    bad.text = async () => 'hello';
    await act(() => result.current.load(bad));
    expect(result.current.message?.tone).toBe('problem');
    expect(requestUpload).not.toHaveBeenCalled();
  });

  it('is not usable from a passcode session', () => {
    auth.user = { id: 'judge', is_anonymous: true };
    const { result } = renderHook(() => useUnsentCopy());
    expect(result.current.canUse).toBe(false);
  });
});
