/**
 * MYK9-3266: a score (an entries notice) re-reads the show's entries but not the people and dog
 * data hydrated onto them; a dog change re-asks the dog reads only.
 */
import { act, screen, waitFor } from '@testing-library/react';
import { fromAny } from '@total-typescript/shoehorn';
import { describe, expect, it, vi } from 'vitest';

import { replicatedDogsTable, replicatedEntriesTable } from '@/services/replication';
import { render } from '@/test/utils/testUtils';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import { usePrintedSheetEntries } from './usePrintedSheetEntries';
import { readReportEntries } from './readReportEntries';
import { getReportHydrationCache, holdReportHydrationCache } from './reportHydrationCache';

const mocks = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  readEntries: vi.fn(),
  loadRegistrations: vi.fn(),
  loadHandlers: vi.fn(),
  loadCatalog: vi.fn(),
}));

// The test AuthProvider is signed out, and a signed-out first load raises the account boundary,
// which (correctly) drops the answers of the read in flight. That is covered in
// reportHydrationCache.test.ts; here it would only make the first read's answer vanish.
vi.mock('@/hooks/useNotifyAccountBoundary', () => ({
  useNotifyAccountBoundary: () => undefined,
  default: () => undefined,
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: { getByShow: async () => [], subscribe: () => () => undefined },
}));
vi.mock('@/services/database/entries', () => ({
  getEntriesByShowFromReplication: async () => {
    mocks.readEntries();
    return { data: mocks.rows, error: null };
  },
  getEntriesByClass: async () => ({ data: [], error: null }),
}));
vi.mock('@/services/database/entries/refreshShowEntriesForRead', () => ({
  refreshShowEntriesForRead: async () => undefined,
}));
vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: async () => ({
    data: [fromAny<DbTrial, unknown>({ id: 'trial-1', date: '2026-12-05', trial_number: '1' })],
    error: null,
  }),
}));
vi.mock('@/services/database/classes', () => ({
  getClassesByTrialId: async () => ({
    data: [fromAny<DbClass, unknown>({ id: 'class-1', trial_id: 'trial-1', class_number: 1 })],
    error: null,
  }),
}));
vi.mock('@/services/database/dogs/reads', () => ({
  loadDogRegistrations: async () => {
    mocks.loadRegistrations();
    return {
      byDog: new Map([['dog-1', [{ organization: 'AKC', registration_number: 'AKC-1' }]]]),
      registrationsReadComplete: true,
      serverError: null,
      source: 'server',
    };
  },
}));
vi.mock('@/services/database/users/juniorHandlerProfiles', () => ({
  loadEntryHandlerJuniorFlags: async () => {
    mocks.loadHandlers();
    return { byEntryId: new Map(), readComplete: true };
  },
}));
vi.mock('@/services/database/dogs/catalogProfiles', () => ({
  loadCatalogDogProfiles: async () => {
    mocks.loadCatalog();
    return { byDogId: new Map(), readComplete: true };
  },
}));

function captureListeners(table: { subscribe: (...args: never[]) => unknown }) {
  const listeners: Array<() => void> = [];
  vi.spyOn(table as typeof replicatedEntriesTable, 'subscribe').mockImplementation(listener => {
    listeners.push(listener as () => void);
    return () => undefined;
  });
  return listeners;
}

function Probe() {
  const { data, isFetching, noticePending } = usePrintedSheetEntries('show-1');
  const settled = data && !isFetching && !noticePending;
  return <div>{settled ? `settled ${data.entries.length}` : 'busy'}</div>;
}

const entryRow = {
  id: 'e1',
  class_id: 'class-1',
  show_id: 'show-1',
  dog_id: 'dog-1',
  handler_id: 'h1',
  armband: '101',
  entry_status: 'confirmed',
  dog: { id: 'dog-1', call_name: 'Buddy' },
};

function resetLoaders() {
  for (const fn of [
    mocks.readEntries,
    mocks.loadRegistrations,
    mocks.loadHandlers,
    mocks.loadCatalog,
  ])
    fn.mockClear();
}

describe('usePrintedSheetEntries keeps people and dog data between changes (MYK9-3266)', () => {
  it('re-reads entries on a score without re-asking for people and dogs; a dog change re-asks dogs', async () => {
    resetLoaders();
    mocks.rows = [entryRow];
    const entryListeners = captureListeners(replicatedEntriesTable);
    const dogListeners = captureListeners(replicatedDogsTable);

    render(<Probe />);
    await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
    const entryReads = mocks.readEntries.mock.calls.length;
    expect(mocks.loadHandlers).toHaveBeenCalledTimes(1);
    expect(mocks.loadCatalog).toHaveBeenCalledTimes(1);
    expect(mocks.loadRegistrations).toHaveBeenCalledTimes(1);

    // A score: the entries replica changes.
    act(() => entryListeners.forEach(listener => listener()));
    await waitFor(() => expect(mocks.readEntries.mock.calls.length).toBeGreaterThan(entryReads), {
      timeout: 3000,
    });
    await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
    expect(mocks.loadHandlers).toHaveBeenCalledTimes(1);
    expect(mocks.loadCatalog).toHaveBeenCalledTimes(1);
    expect(mocks.loadRegistrations).toHaveBeenCalledTimes(1);

    // A dog changed: the dog reads are asked again, the handler read is not.
    act(() => dogListeners.forEach(listener => listener()));
    await waitFor(() => expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    expect(mocks.loadCatalog).toHaveBeenCalledTimes(2);
    expect(mocks.loadHandlers).toHaveBeenCalledTimes(1);

    // A new entry: its handler is not covered, so the handler read is asked again.
    mocks.rows = [...mocks.rows, { ...mocks.rows[0], id: 'e2', handler_id: 'h2' }];
    act(() => entryListeners.forEach(listener => listener()));
    await waitFor(() => expect(mocks.loadHandlers).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await waitFor(() => expect(screen.getByText('settled 2')).toBeInTheDocument());
    expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2);
  });

  it('drops the answers when the last reader unmounts, so a remount asks again', async () => {
    resetLoaders();
    mocks.rows = [entryRow];
    const first = render(<Probe />);
    await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
    first.unmount();
    // Some time passes away from the page (the drop runs after the commit that let go).
    await act(async () => undefined);
    render(<Probe />);
    await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
    expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2);
    expect(mocks.loadHandlers).toHaveBeenCalledTimes(2);
  });
});

describe('readReportEntries and the hydration cache (MYK9-3266)', () => {
  it('reuses answers only for a re-read a replica notice asked for; a first read or retry asks again', async () => {
    resetLoaders();
    mocks.rows = [entryRow];
    const release = holdReportHydrationCache('show-retry');
    const hydrationCache = getReportHydrationCache('show-retry');
    const scope = { showId: 'show-retry', trialId: 'all', classId: 'all', hydrationCache } as const;
    await readReportEntries({ ...scope, replicaNoticed: false });
    await readReportEntries({ ...scope, replicaNoticed: true });
    expect(mocks.loadRegistrations).toHaveBeenCalledTimes(1);
    await readReportEntries({ ...scope, replicaNoticed: false });
    expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2);
    expect(mocks.loadCatalog).toHaveBeenCalledTimes(2);
    expect(mocks.loadHandlers).toHaveBeenCalledTimes(2);
    release();
  });
});
