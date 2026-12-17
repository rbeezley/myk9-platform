import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';

const { auth, saved, persistedAnonymous } = vi.hoisted(() => ({
  auth: { user: { id: 'me', is_anonymous: false } as { id: string; is_anonymous: boolean } | null },
  saved: { copies: [] as { changes: { id: string }[] }[] },
  persistedAnonymous: { value: false },
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: auth.user }) }));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'persisted-user',
  readPersistedAuthIsAnonymous: () => persistedAnonymous.value,
}));
vi.mock('./saveCopyFile', () => ({
  saveCopyFile: async (copy: { changes: { id: string }[] }) => {
    saved.copies.push(copy);
    return 'saved';
  },
}));

import { useOwnUnsentCount, useUnsentCopy } from './useUnsentCopy';

const change = (id: string, authUserId = 'me', extra: Partial<PendingMutation> = {}) =>
  ({
    id,
    authUserId,
    tableName: 'entries',
    operation: 'UPDATE',
    rowId: 'e1',
    data: { x: 1 },
    timestamp: 1,
    retries: 0,
    status: 'pending',
    sequenceNumber: 1,
    ...extra,
  }) as PendingMutation;

async function stores() {
  return databaseManager.getDatabase('useUnsentCopy.test');
}

beforeEach(async () => {
  const d = await stores();
  await d.clear(REPLICATION_STORES.PENDING_MUTATIONS);
  await d.clear(REPLICATION_STORES.FAILED_MUTATIONS);
  saved.copies = [];
  auth.user = { id: 'me', is_anonymous: false };
  persistedAnonymous.value = false;
});

describe('useUnsentCopy', () => {
  it("saves this account's waiting and refused changes, and nobody else's", async () => {
    const d = await stores();
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('a'));
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('other', 'someone'));
    await d.put(
      REPLICATION_STORES.FAILED_MUTATIONS,
      change('refused', 'me', { status: 'failed', sequenceNumber: 2 })
    );
    const { result } = renderHook(() => useUnsentCopy());
    await act(() => result.current.save());
    expect(saved.copies[0]?.changes.map(c => c.id)).toEqual(['a', 'refused']);
    expect(result.current.message?.text).toContain('Saved a copy of 2 changes');
  });

  it('tells a secretary with nothing waiting that there is nothing to save', async () => {
    const { result } = renderHook(() => useUnsentCopy());
    await act(() => result.current.save());
    expect(saved.copies).toHaveLength(0);
    expect(result.current.message?.text).toContain('nothing to save');
  });

  it('is not usable from a passcode session, signed in or read from storage', () => {
    auth.user = { id: 'judge', is_anonymous: true };
    expect(renderHook(() => useUnsentCopy()).result.current.canUse).toBe(false);
    auth.user = null;
    persistedAnonymous.value = true;
    expect(renderHook(() => useUnsentCopy()).result.current.canUse).toBe(false);
  });
});

describe('useOwnUnsentCount', () => {
  it('counts this account only, and reads again when the unsent work is read again', async () => {
    const d = await stores();
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('a'));
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('other', 'someone'));
    const { result, rerender } = renderHook(({ read }) => useOwnUnsentCount('me', read), {
      initialProps: { read: {} },
    });
    await vi.waitFor(() => expect(result.current).toBe(1));
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('b'));
    rerender({ read: {} });
    await vi.waitFor(() => expect(result.current).toBe(2));
  });
});
