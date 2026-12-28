/**
 * MYK9-3266: a score (an entries notice) re-reads the show's entries but not the people and dog
 * data hydrated onto them; a dog change, a new entry, a remount or going offline asks again.
 */
import { act, screen, waitFor } from '@testing-library/react';
import { fromAny } from '@total-typescript/shoehorn';
import { describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';

import { replicatedDogsTable, replicatedEntriesTable } from '@/services/replication';
import { createTestQueryClient, render } from '@/test/utils/testUtils';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import { usePrintedSheetEntries } from './usePrintedSheetEntries';

const mocks = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  registrationsComplete: true,
  readEntries: vi.fn(),
  loadRegistrations: vi.fn(),
  loadHandlers: vi.fn(),
  loadCatalog: vi.fn(),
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
      registrationsReadComplete: mocks.registrationsComplete,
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
  it('refuses rows from the online fallback read (MYK9-3693)', async () => {
    mocks.rows = [{ ...entryRow, online_read: true }];

    function FailureProbe() {
      const { data, isError } = usePrintedSheetEntries('show-1');
      return <div>{isError && !data ? 'refused' : 'busy'}</div>;
    }
    render(<FailureProbe />, { queryClient: createTestQueryClient() });

    await waitFor(() => expect(screen.getByText('refused')).toBeInTheDocument(), {
      timeout: 3000,
    });
  });

  it('re-reads entries on a score without re-asking for people and dogs; a dog change or new entry asks again', async () => {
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

    // A dog changed: the people and dog reads are asked again.
    act(() => dogListeners.forEach(listener => listener()));
    await waitFor(() => expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    expect(mocks.loadCatalog).toHaveBeenCalledTimes(2);

    await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
    const handlerReads = mocks.loadHandlers.mock.calls.length;

    // A new entry: the reads are asked again for the new set of entries.
    mocks.rows = [...mocks.rows, { ...mocks.rows[0], id: 'e2', handler_id: 'h2' }];
    act(() => entryListeners.forEach(listener => listener()));
    await waitFor(() => expect(mocks.loadHandlers).toHaveBeenCalledTimes(handlerReads + 1), {
      timeout: 3000,
    });
    await waitFor(() => expect(screen.getByText('settled 2')).toBeInTheDocument());
  });

  it('asks again on every mount, so a change made while Show Desk was closed is never reused', async () => {
    resetLoaders();
    mocks.rows = [entryRow];
    const queryClient = createTestQueryClient();
    const first = render(<Probe />, { queryClient });
    await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
    first.unmount();
    render(<Probe />, { queryClient });
    await waitFor(() => expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2));
    expect(mocks.loadHandlers).toHaveBeenCalledTimes(2);
  });

  it('asks again when the device goes offline, so the device copy is what the card reads', async () => {
    resetLoaders();
    mocks.rows = [entryRow];
    render(<Probe />);
    await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
    act(() => onlineManager.setOnline(false));
    try {
      await waitFor(() => expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2));
    } finally {
      act(() => onlineManager.setOnline(true));
    }
  });

  it('asks again for an incomplete answer at the next re-read, and stops once it is complete', async () => {
    resetLoaders();
    mocks.rows = [entryRow];
    mocks.registrationsComplete = false;
    const entryListeners = captureListeners(replicatedEntriesTable);
    try {
      render(<Probe />);
      await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
      expect(mocks.loadRegistrations).toHaveBeenCalledTimes(1);

      // The server recovers; the next score retries the failed read.
      mocks.registrationsComplete = true;
      act(() => entryListeners.forEach(listener => listener()));
      await waitFor(() => expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2), {
        timeout: 3000,
      });
      await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());

      // Complete now: a further score does not ask again.
      const reads = mocks.readEntries.mock.calls.length;
      act(() => entryListeners.forEach(listener => listener()));
      await waitFor(() => expect(mocks.readEntries.mock.calls.length).toBeGreaterThan(reads), {
        timeout: 3000,
      });
      await waitFor(() => expect(screen.getByText('settled 1')).toBeInTheDocument());
      expect(mocks.loadRegistrations).toHaveBeenCalledTimes(2);
    } finally {
      mocks.registrationsComplete = true;
    }
  });
});
