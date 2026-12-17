import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useGlobalSyncStatus } from './useGlobalSyncStatus';
import { useUnsentWorkState } from './useUnsentWork';
import { EMPTY_UNSENT_WORK } from '@/services/replication/unsentWork';

vi.mock('./useUnsentWork', () => ({ useUnsentWorkState: vi.fn() }));
vi.mock('./useReplicationSync', () => ({
  useReplicationSync: () => ({ status: { isSyncing: false, tablesStatus: {} } }),
}));

it('does not confirm an empty queue until the device read succeeds', () => {
  const read = vi.mocked(useUnsentWorkState);
  read.mockReturnValue({ work: EMPTY_UNSENT_WORK, status: 'loading' });
  const { result, rerender } = renderHook(() => useGlobalSyncStatus());
  expect(result.current.status).toBe('pending');
  read.mockReturnValue({ work: EMPTY_UNSENT_WORK, status: 'failed' });
  rerender();
  expect(result.current.status).toBe('error');
  read.mockReturnValue({ work: EMPTY_UNSENT_WORK, status: 'known' });
  rerender();
  expect(result.current.status).toBe('synced');
});
