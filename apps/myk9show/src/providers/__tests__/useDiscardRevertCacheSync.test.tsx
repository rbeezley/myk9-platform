import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { useDiscardRevertCacheSync } from '../useDiscardRevertCacheSync';

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const keys = [
    ['dogs', 'person-1', 'all'],
    ['dogs', 'dog-1'],
    // A discarded transfer from owner A to owner B touched both lists.
    ['users', 'owner-a', 'dogs'],
    ['users', 'owner-b', 'dogs'],
    ['users', 'owner-a'],
    ['entries', 'show-1'],
    ['shows', 'show-1', 'entries'],
    ['classes', 'show-1'],
    ['check-in-report', 'show-1'],
    ['trials', 'trial-1', 'entries'],
    ['trials', 'trial-1', 'checklist'],
  ];
  for (const key of keys) queryClient.setQueryData(key, []);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  renderHook(() => useDiscardRevertCacheSync(), { wrapper });
  const stale = () =>
    queryClient
      .getQueryCache()
      .getAll()
      .filter(query => query.state.isInvalidated)
      .map(query => query.queryKey);
  return { stale };
}

function replaced(tableName: string) {
  act(() => {
    window.dispatchEvent(
      new CustomEvent('replication:discard-row-replaced', { detail: { tableName, rowId: 'x' } })
    );
  });
}

describe('useDiscardRevertCacheSync (MYK9-1076)', () => {
  it("refetches the dog roster, detail and every owner's dogs", () => {
    const { stale } = setup();

    replaced('dogs');

    expect(stale()).toEqual(
      expect.arrayContaining([
        ['dogs', 'person-1', 'all'],
        ['dogs', 'dog-1'],
        ['users', 'owner-a', 'dogs'],
        ['users', 'owner-b', 'dogs'],
      ])
    );
    expect(stale()).not.toContainEqual(['users', 'owner-a']);
    expect(stale()).not.toContainEqual(['entries', 'show-1']);
  });

  it("refetches an entry's show reads and the class counts after an entry Discard (MYK9-1922)", () => {
    const { stale } = setup();

    replaced('entries');

    expect(stale()).toEqual(
      expect.arrayContaining([
        ['entries', 'show-1'],
        ['shows', 'show-1', 'entries'],
        ['classes', 'show-1'],
        // The Show Desk check-in report: a discarded check-in must not linger there.
        ['check-in-report', 'show-1'],
        // The trial entries tab (round 3): covered by the 'entries' segment.
        ['trials', 'trial-1', 'entries'],
      ])
    );
    expect(stale()).not.toContainEqual(['trials', 'trial-1', 'checklist']);
    expect(stale()).not.toContainEqual(['dogs', 'dog-1']);
  });

  it('ignores rows of other tables', () => {
    const { stale } = setup();

    replaced('clubs');

    expect(stale()).toEqual([]);
  });

  it('drops the unsent preview of a refused class change after an entry Discard (MYK9-3139)', async () => {
    const { stale } = setup();
    const remove = vi.spyOn(replicatedEntriesTable, 'removeUnsentMoveUpDestinations');
    remove.mockResolvedValue(1);

    replaced('entries');

    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith('x'));
    expect(stale()).toContainEqual(['entries', 'show-1']);
    remove.mockRestore();
  });
});
