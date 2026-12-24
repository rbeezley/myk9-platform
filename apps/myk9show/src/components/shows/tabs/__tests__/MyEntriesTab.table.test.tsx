import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { MyEntriesTab } from '../MyEntriesTab';
import { fromAny } from '@total-typescript/shoehorn';

vi.mock('@/hooks/useShowEntriesForUser', () => ({ useShowEntriesForUser: vi.fn() }));
vi.mock('@/store/entryStore', () => ({ useEntryStore: vi.fn() }));
vi.mock('@/components/shows/tabs/WhereToBe', () => ({
  WhereToBe: () => <div data-testid="where-to-be" />,
}));
vi.mock('@/components/shows/tabs/showEntries/ShowDogEntries', () => ({
  ShowDogEntries: ({
    byDay,
    notice,
  }: {
    byDay: (renderActions: () => null) => React.ReactNode;
    notice: React.ReactNode;
  }) => (
    <>
      {notice}
      {byDay(() => null)}
    </>
  ),
}));

import { useShowEntriesForUser } from '@/hooks/useShowEntriesForUser';
import { useEntryStore } from '@/store/entryStore';

function setupEntryStore() {
  vi.mocked(useEntryStore).mockImplementation(
    fromAny((sel: (s: unknown) => unknown) => sel({ loadEntries: vi.fn() }))
  );
}

describe('MyEntriesTab copy variants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupEntryStore();
  });

  it('passes the route canonical entry source through to the tab hook', () => {
    vi.mocked(useShowEntriesForUser).mockReturnValue({
      dogGroups: [],
      allEntries: [],
      scheduleEntries: [],
      totalClasses: 0,
      scheduleDogCount: 0,
      isLoading: true,
      isError: false,
    });
    const canonicalEntries = [
      { id: 'entry-1', show_id: 'show-1', dog_id: 'dog-1', class_id: 'class-1' },
    ];

    render(
      <MyEntriesTab showId="show-1" canonicalEntries={canonicalEntries} entryDataState="loading" />
    );

    expect(useShowEntriesForUser).toHaveBeenCalledWith('show-1', {
      rows: canonicalEntries,
      state: 'loading',
    });
  });
});
