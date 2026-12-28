import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { useReportData } from '../useReportData';
import type { Show } from '@/types/show-types';
import {
  mapReportEntries,
  buildTrialReportProps,
} from '@/pages/secretary/ReportsPage/reportDataMapping';
import { buildUKCNoseworkTrialReportValues } from '@/features/organization-forms/ukcNoseworkTrialReport';
import { UKC_NOSEWORK_TRIAL_REPORT_FIELDS } from '@/features/organization-forms/ukcNoseworkTrialReportFields';
import type { DbTrial, DbClass } from '@/types/database-mappings';

const hydrationMocks = vi.hoisted(() => ({
  revision: 0,
  listeners: new Set<(event: { ids: readonly string[]; revision: number }) => void>(),
}));

vi.mock('@/services/database/entries/handlerHydration', () => ({
  getHandlerPeopleHydrationRevision: () => hydrationMocks.revision,
  subscribeHandlerPeopleHydration: (
    listener: (event: { ids: readonly string[]; revision: number }) => void
  ) => {
    hydrationMocks.listeners.add(listener);
    return () => hydrationMocks.listeners.delete(listener);
  },
}));

vi.mock('@/services/database/entries/refreshShowEntriesForRead', () => ({
  refreshShowEntriesForRead: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: vi.fn(),
}));

vi.mock('@/services/database/classes', () => ({
  getClassesByTrialId: vi.fn(),
}));

vi.mock('@/services/database/entries', () => ({
  getEntriesByClass: vi.fn(),
  getEntriesByShowFromReplication: vi.fn(),
  getEntriesByTrial: vi.fn(),
}));

vi.mock('@/services/database/dogs/reads', () => ({
  loadDogRegistrations: vi.fn(),
}));

import { getTrialsByShow } from '@/services/database/trials';
import { getClassesByTrialId } from '@/services/database/classes';
import {
  getEntriesByClass,
  getEntriesByShowFromReplication,
  getEntriesByTrial,
} from '@/services/database/entries';
import { loadDogRegistrations } from '@/services/database/dogs/reads';

const mockGetTrialsByShow = vi.mocked(getTrialsByShow);
const mockGetClassesByTrialId = vi.mocked(getClassesByTrialId);
const mockGetEntriesByClass = vi.mocked(getEntriesByClass);
const mockGetEntriesByShowFromReplication = vi.mocked(getEntriesByShowFromReplication);
const mockGetEntriesByTrial = vi.mocked(getEntriesByTrial);
const mockLoadDogRegistrations = vi.mocked(loadDogRegistrations);

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
      },
    },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
};

const mockShow = { id: 'show-1', name: 'Spring Trial 2026' } as unknown as Show;

const defaultOptions = {
  show: mockShow,
  trialId: 'all' as const,
  classId: 'all' as const,
  catalogNumbers: false,
  needsSavedCopy: true,
};

describe('useReportData', () => {
  beforeEach(() => {
    // resetAllMocks, not clearAllMocks: clear wipes call history but LEAVES
    // implementations, so a mockResolvedValue set by one test leaks into
    // whichever test CI's --sequence.shuffle runs next.
    vi.resetAllMocks();
    hydrationMocks.revision = 0;
    hydrationMocks.listeners.clear();
    onlineManager.setOnline(true);
    mockLoadDogRegistrations.mockResolvedValue({
      byDog: new Map(),
      serverError: null,
      registrationsReadComplete: true,
      source: 'server',
    });
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('re-reads the report when authoritative handler people finish during its initial query', async () => {
    const staleEntry = {
      id: 'entry-1',
      class_id: 'class-1',
      handler_id: 'handler-1',
      handler: null,
      handler_identity: { name: null, person: null, source: 'unknown' as const },
      dog: { id: 'dog-1', call_name: 'Rocket', owner: { first_name: 'Owner', last_name: 'Name' } },
    };
    const hydratedEntry = {
      ...staleEntry,
      handler: 'Assigned Handler',
      handler_identity: {
        name: 'Assigned Handler',
        person: { id: 'handler-1', first_name: 'Assigned', last_name: 'Handler' },
        source: 'assigned-person' as const,
      },
    };
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1', show_id: 'show-1' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({
      data: [{ id: 'class-1', trial_id: 'trial-1', element: 'Scent Work' }],
      error: null,
    } as never);
    mockGetEntriesByShowFromReplication.mockImplementation(async () => {
      if (mockGetEntriesByShowFromReplication.mock.calls.length === 1) {
        // Simulate loadHandlerPeople returning the local cache after its fast
        // deadline, then publishing the authoritative response before React
        // Query publishes the first result.
        hydrationMocks.revision += 1;
        for (const listener of hydrationMocks.listeners) {
          listener({ ids: ['handler-1'], revision: hydrationMocks.revision });
        }
        return { data: [staleEntry], error: null } as never;
      }
      return { data: [hydratedEntry], error: null } as never;
    });

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      const printed = mapReportEntries(result.current.entries ?? []);
      expect(printed[0]?.handler).toBe('Assigned Handler');
    });
    expect(mockGetEntriesByShowFromReplication).toHaveBeenCalledTimes(2);
  });

  it('refreshes an owner-fallback print when its authoritative person arrives late', async () => {
    const staleEntry = {
      id: 'entry-1',
      class_id: 'class-1',
      handler_id: null,
      handler: null,
      handler_identity: { name: null, person: null, source: 'unknown' as const },
      dog: {
        id: 'dog-1',
        call_name: 'Rocket',
        owner: { first_name: 'Owner', last_name: 'Name' },
      },
    };
    const hydratedEntry = {
      ...staleEntry,
      handler_identity: {
        name: 'Owner Name',
        person: { id: 'owner-1', first_name: 'Owner', last_name: 'Name' },
        source: 'owner' as const,
      },
    };
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1', show_id: 'show-1' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({
      data: [{ id: 'class-1', trial_id: 'trial-1', element: 'Scent Work' }],
      error: null,
    } as never);
    mockGetEntriesByShowFromReplication.mockImplementation(async () => {
      if (mockGetEntriesByShowFromReplication.mock.calls.length === 1) {
        hydrationMocks.revision += 1;
        for (const listener of hydrationMocks.listeners) {
          listener({ ids: ['owner-1'], revision: hydrationMocks.revision });
        }
        return { data: [staleEntry], error: null } as never;
      }
      return { data: [hydratedEntry], error: null } as never;
    });

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(mapReportEntries(result.current.entries ?? [])[0]?.handler).toBe('Owner Name');
    });
    expect(mockGetEntriesByShowFromReplication).toHaveBeenCalledTimes(2);
  });

  it('keeps the cached printed handler available when an identity refresh completes offline', async () => {
    const cachedEntry = {
      id: 'entry-1',
      class_id: 'class-1',
      handler_id: 'handler-1',
      handler: null,
      handler_identity: { name: null, person: null, source: 'unknown' as const },
      dog: { id: 'dog-1', call_name: 'Rocket' },
    };
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1', show_id: 'show-1' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({
      data: [cachedEntry],
      error: null,
    } as never);

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.dataState).toBe('ready'));

    onlineManager.setOnline(false);
    act(() => {
      hydrationMocks.revision += 1;
      for (const listener of hydrationMocks.listeners) {
        listener({ ids: ['handler-1'], revision: hydrationMocks.revision });
      }
    });

    // MYK9-721: the re-read runs offline now -- it reads the replica, where the
    // hydrated people rows already live -- and the cached report stays ready.
    await waitFor(() => expect(mockGetEntriesByShowFromReplication).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.dataState).toBe('ready'));
    expect(mapReportEntries(result.current.entries ?? [])[0]?.handler).toBe('Unknown');
  });

  it('returns null show when show is null', () => {
    const { result } = renderHook(() => useReportData({ ...defaultOptions, show: null }), {
      wrapper: createWrapper(),
    });
    expect(result.current.show).toBeNull();
    expect(mockGetTrialsByShow).not.toHaveBeenCalled();
  });

  it('passes show through from props', () => {
    mockGetTrialsByShow.mockResolvedValue({ data: [], error: null } as never);
    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });
    expect(result.current.show).toEqual(mockShow);
  });

  it('is ready when cached show trials back the report while the trial read is pending', async () => {
    mockGetTrialsByShow.mockImplementation(() => new Promise(() => {}) as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({ data: [], error: null } as never);

    const cachedShow = {
      ...mockShow,
      trials: [{ id: 'trial-1', name: 'Trial 1', trialNumber: 1, date: '2026-04-12' }],
    } as never;
    const { result } = renderHook(() => useReportData({ ...defaultOptions, show: cachedShow }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.trials).toEqual([
      expect.objectContaining({ id: 'trial-1', trial_number: 1, date: '2026-04-12' }),
    ]);
  });

  it('numbers cached show trials by array position, not trial id, so a same-day fallback print ticks the right UKC trial-number box (MYK9-827)', async () => {
    mockGetTrialsByShow.mockImplementation(() => new Promise(() => {}) as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({ data: [], error: null } as never);

    const cachedShow = {
      ...mockShow,
      trials: [
        // A UUID for trial-2 that sorts BEFORE trial-1's, so a fallback that
        // tie-broke on id (instead of preserving this array's date order)
        // would report trial-2 first.
        { id: 'aaaa-trial-2', name: 'Trial 2', trialNumber: 2, date: '2026-04-12' },
        { id: 'zzzz-trial-1', name: 'Trial 1', trialNumber: 1, date: '2026-04-12' },
      ],
    } as never;
    const { result } = renderHook(() => useReportData({ ...defaultOptions, show: cachedShow }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.trials).toEqual([
      expect.objectContaining({ id: 'aaaa-trial-2', display_order: 1 }),
      expect.objectContaining({ id: 'zzzz-trial-1', display_order: 2 }),
    ]);
  });

  it('does not read or print a trial outside the current show', async () => {
    mockGetTrialsByShow.mockResolvedValue({ data: [], error: null } as never);
    const cachedShow = {
      ...mockShow,
      trials: [{ id: 'trial-1', name: 'Trial 1', trialNumber: 1, date: '2026-04-12' }],
    } as never;

    const { result } = renderHook(
      () => useReportData({ ...defaultOptions, show: cachedShow, trialId: 'other-trial' }),
      { wrapper: createWrapper() }
    );

    await waitFor(() => expect(result.current.isReady).toBe(false));
    expect(mockGetClassesByTrialId).not.toHaveBeenCalled();
    expect(mockGetEntriesByTrial).not.toHaveBeenCalled();
    expect(mockGetEntriesByShowFromReplication).not.toHaveBeenCalled();
  });

  it('fetches trials when show is provided', async () => {
    const mockTrials = [
      { id: 'trial-1', show_id: 'show-1', date: '2026-04-12' },
      { id: 'trial-2', show_id: 'show-1', date: '2026-04-13' },
    ];
    mockGetTrialsByShow.mockResolvedValue({ data: mockTrials, error: null } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByTrial.mockResolvedValue({ data: [], error: null } as never);

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.trials).toEqual(mockTrials));
    expect(mockGetTrialsByShow).toHaveBeenCalledWith('show-1');
  });

  it('fetches classes for all trials when trialId is "all"', async () => {
    const mockTrials = [
      { id: 'trial-1', show_id: 'show-1', date: '2026-04-12' },
      { id: 'trial-2', show_id: 'show-1', date: '2026-04-13' },
    ];
    const mockClasses = [{ id: 'class-1', trial_id: 'trial-1', element: 'Buried' }];
    mockGetTrialsByShow.mockResolvedValue({ data: mockTrials, error: null } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: mockClasses, error: null } as never);
    mockGetEntriesByTrial.mockResolvedValue({ data: [], error: null } as never);

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.classes).toBeDefined());
    expect(mockGetClassesByTrialId).toHaveBeenCalledWith('trial-1', expect.any(Function));
    expect(mockGetClassesByTrialId).toHaveBeenCalledWith('trial-2', expect.any(Function));
  });

  it('fails the whole-show query when any trial class fetch fails', async () => {
    const mockTrials = [
      { id: 'trial-1', show_id: 'show-1', date: '2026-04-12' },
      { id: 'trial-2', show_id: 'show-1', date: '2026-04-13' },
    ];
    mockGetTrialsByShow.mockResolvedValue({ data: mockTrials, error: null } as never);
    mockGetClassesByTrialId.mockImplementation(async trialId =>
      trialId === 'trial-1'
        ? ({ data: [{ id: 'class-1', trial_id: trialId }], error: null } as never)
        : ({ data: null, error: new Error('class replica unavailable') } as never)
    );

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.classes).toBeUndefined();
    expect(mockGetEntriesByShowFromReplication).not.toHaveBeenCalled();
    expect(mockGetEntriesByTrial).not.toHaveBeenCalled();
  });

  it('fetches entries by class when classId is specific', async () => {
    const mockTrials = [{ id: 'trial-1', show_id: 'show-1', date: '2026-04-12' }];
    const mockClasses = [{ id: 'class-1', trial_id: 'trial-1', element: 'Buried' }];
    const mockEntries = [{ id: 'entry-1', class_id: 'class-1' }];
    mockGetTrialsByShow.mockResolvedValue({ data: mockTrials, error: null } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: mockClasses, error: null } as never);
    mockGetEntriesByClass.mockResolvedValue({ data: mockEntries, error: null } as never);

    const { result } = renderHook(
      () => useReportData({ ...defaultOptions, trialId: 'trial-1', classId: 'class-1' }),
      { wrapper: createWrapper() }
    );

    await waitFor(() => expect(result.current.entries).toEqual(mockEntries));
    expect(mockGetEntriesByClass).toHaveBeenCalledWith('class-1');
    expect(mockGetEntriesByShowFromReplication).not.toHaveBeenCalled();
    expect(mockGetEntriesByTrial).not.toHaveBeenCalled();
  });

  it('fetches entries by trial when classId is "all"', async () => {
    const mockTrials = [{ id: 'trial-1', show_id: 'show-1', date: '2026-04-12' }];
    const mockEntries = [{ id: 'entry-1' }, { id: 'entry-2' }];
    mockGetTrialsByShow.mockResolvedValue({ data: mockTrials, error: null } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({
      data: mockEntries,
      error: null,
    } as never);

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.entries).toEqual(mockEntries));
    expect(mockGetEntriesByShowFromReplication).toHaveBeenCalledWith('show-1');
  });

  it('combines all trial reads for show scope', async () => {
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1' }, { id: 'trial-2' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({
      data: [{ id: 'entry-trial-1' }, { id: 'entry-trial-2' }],
      error: null,
    } as never);
    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(result.current.entries?.map(entry => entry.id)).toEqual([
      'entry-trial-1',
      'entry-trial-2',
    ]);
    expect(mockGetEntriesByShowFromReplication).toHaveBeenCalledWith('show-1');
  });

  it('reads only the selected trial', async () => {
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1' }, { id: 'trial-2' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByTrial.mockResolvedValue({ data: [], error: null } as never);
    const { result } = renderHook(() => useReportData({ ...defaultOptions, trialId: 'trial-2' }), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(mockGetEntriesByTrial).toHaveBeenCalledExactlyOnceWith('trial-2');
  });

  it('blocks printing when the selected trial read fails', async () => {
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1' }, { id: 'trial-2' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByTrial.mockImplementation(
      async id =>
        ({
          data: id === 'trial-1' ? [{ id: 'entry-1' }] : [],
          error: id === 'trial-2' ? new Error('cached trial unavailable') : null,
        }) as never
    );
    const { result } = renderHook(() => useReportData({ ...defaultOptions, trialId: 'trial-2' }), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.dataState).toBe('error'));
    expect(result.current.isReady).toBe(false);
    expect(result.current.entries).toBeUndefined();
  });

  it('hydrates report dogs with their registration rows', async () => {
    const mockTrials = [{ id: 'trial-1', show_id: 'show-1', date: '2026-04-12' }];
    const mockEntries = [
      {
        id: 'entry-1',
        dog_id: 'dog-1',
        dog: { id: 'dog-1', call_name: 'Rocket' },
      },
    ];
    const registration = {
      id: 'registration-1',
      dog_id: 'dog-1',
      organization: 'AKC',
      registration_number: 'DN12345678',
    };
    mockGetTrialsByShow.mockResolvedValue({ data: mockTrials, error: null } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({
      data: mockEntries,
      error: null,
    } as never);
    mockLoadDogRegistrations.mockResolvedValue({
      byDog: new Map([['dog-1', [registration]]]),
      serverError: null,
      registrationsReadComplete: true,
      source: 'server',
    });

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() =>
      expect(
        (result.current.entries?.[0] as unknown as { dog: { registrations: unknown[] } }).dog
          .registrations
      ).toEqual([registration])
    );
    expect(mockLoadDogRegistrations).toHaveBeenCalledWith(['dog-1']);
  });

  it('attaches verified registrations when the entry dog relation is absent', async () => {
    const registration = {
      id: 'registration-1',
      dog_id: 'dog-1',
      organization: 'AKC',
      registration_number: 'DN12345678',
    };
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1', show_id: 'show-1' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({
      data: [{ id: 'entry-1', dog_id: 'dog-1', dog: null }],
      error: null,
    } as never);
    mockLoadDogRegistrations.mockResolvedValue({
      byDog: new Map([['dog-1', [registration]]]),
      serverError: null,
      registrationsReadComplete: true,
      source: 'server',
    });

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() =>
      expect(result.current.entries?.[0]?.dog).toEqual({
        id: 'dog-1',
        registrations: [registration],
      })
    );
  });

  it('keeps cached report rows available when registration hydration is incomplete', async () => {
    mockGetTrialsByShow.mockResolvedValue({
      data: [{ id: 'trial-1', show_id: 'show-1' }],
      error: null,
    } as never);
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
    mockGetEntriesByShowFromReplication.mockResolvedValue({
      data: [{ id: 'entry-1', dog_id: 'dog-1', dog: { id: 'dog-1' } }],
      error: null,
    } as never);
    mockLoadDogRegistrations.mockResolvedValue({
      byDog: new Map(),
      serverError: new Error('offline'),
      registrationsReadComplete: false,
      source: 'device',
    });

    const { result } = renderHook(() => useReportData(defaultOptions), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.dataState).toBe('ready'));
    expect(result.current.isReady).toBe(true);
    expect(result.current.registrationsReadComplete).toBe(false);
    expect(result.current.entries?.[0]?.dog?.registrations).toEqual([]);
  });

  describe('dataState', () => {
    // Restored in afterEach: onlineManager is a module-level singleton, so
    // leaving it offline would fail unrelated suites under CI's shuffle.
    afterEach(() => {
      onlineManager.setOnline(true);
    });

    const onlineWrapper = () => {
      const queryClient = new QueryClient({
        defaultOptions: {
          queries: { retry: false, networkMode: 'online', refetchOnWindowFocus: false },
        },
      });
      return ({ children }: { children: React.ReactNode }) =>
        React.createElement(QueryClientProvider, { client: queryClient }, children);
    };

    it('reads the replica offline instead of pausing on a cold load (MYK9-721)', async () => {
      // The defect this guards: with the default networkMode 'online' a query
      // with no connectivity PAUSES without ever calling its queryFn, so a cold
      // offline load never read the replica and every report was refused
      // although the rows were on the device.
      onlineManager.setOnline(false);
      mockGetTrialsByShow.mockResolvedValue({ data: [{ id: 'trial-1' }], error: null } as never);
      mockGetClassesByTrialId.mockResolvedValue({
        data: [{ id: 'class-1', trial_id: 'trial-1' }],
        error: null,
      } as never);
      mockGetEntriesByShowFromReplication.mockResolvedValue({
        data: [{ id: 'entry-1', class_id: 'class-1' }],
        error: null,
      } as never);

      const { result } = renderHook(() => useReportData(defaultOptions), {
        wrapper: onlineWrapper(),
      });

      await waitFor(() => expect(result.current.dataState).toBe('ready'));
      expect(result.current.entries).toHaveLength(1);
    });

    it('reports "error", not an empty report, when a never-synced replica read fails offline', async () => {
      onlineManager.setOnline(false);
      mockGetTrialsByShow.mockResolvedValue({
        data: [],
        error: new Error('trial_select_by_show_online_verify'),
      } as never);

      const { result } = renderHook(() => useReportData(defaultOptions), {
        wrapper: onlineWrapper(),
      });

      await waitFor(() => expect(result.current.dataState).toBe('error'));
      expect(result.current.isReady).toBe(false);
    });

    it('is ready only once all three reads have landed', async () => {
      mockGetTrialsByShow.mockResolvedValue({ data: [{ id: 'trial-1' }], error: null } as never);
      mockGetClassesByTrialId.mockResolvedValue({
        data: [{ id: 'class-1' }],
        error: null,
      } as never);
      mockGetEntriesByShowFromReplication.mockResolvedValue({
        data: [{ id: 'entry-1' }],
        error: null,
      } as never);

      const { result } = renderHook(() => useReportData(defaultOptions), {
        wrapper: onlineWrapper(),
      });

      await waitFor(() => expect(result.current.dataState).toBe('ready'));
      expect(result.current.isReady).toBe(true);
    });

    it('stays ready when connectivity drops but every row is already cached', async () => {
      // The regression this guards, caught in review: the first version of this
      // enum tested `fetchStatus === 'paused'` unconditionally, so a background
      // refetch that paused on a query ALREADY HOLDING complete data reported
      // 'unavailable'. That took the preview, Print, and every download away
      // from a secretary whose venue wifi dropped mid-session -- the exact
      // situation this page most needs to survive, made worse by the fix for it.
      mockGetTrialsByShow.mockResolvedValue({ data: [{ id: 'trial-1' }], error: null } as never);
      mockGetClassesByTrialId.mockResolvedValue({
        data: [{ id: 'class-1' }],
        error: null,
      } as never);
      mockGetEntriesByShowFromReplication.mockResolvedValue({
        data: [{ id: 'entry-1' }],
        error: null,
      } as never);

      const { result } = renderHook(() => useReportData(defaultOptions), {
        wrapper: onlineWrapper(),
      });
      await waitFor(() => expect(result.current.dataState).toBe('ready'));

      onlineManager.setOnline(false);
      act(() => {
        result.current.refetch();
      });

      // MYK9-721: the refetches re-read the replica offline and settle on the
      // rows the device holds; the report is printable again once they have.
      await waitFor(() => expect(result.current.entries).toBeDefined());
      expect(result.current.dataState).toBe('ready');
      expect(result.current.isReady).toBe(true);
    });

    it('reads "refreshing" while an ONLINE refetch replaces settled rows (MYK9-721)', async () => {
      mockGetTrialsByShow.mockResolvedValue({ data: [{ id: 'trial-1' }], error: null } as never);
      mockGetClassesByTrialId.mockResolvedValue({
        data: [{ id: 'class-1' }],
        error: null,
      } as never);
      mockGetEntriesByShowFromReplication.mockResolvedValue({
        data: [{ id: 'entry-1' }],
        error: null,
      } as never);

      const { result } = renderHook(() => useReportData(defaultOptions), {
        wrapper: onlineWrapper(),
      });
      await waitFor(() => expect(result.current.dataState).toBe('ready'));

      let release: () => void = () => {};
      mockGetEntriesByShowFromReplication.mockImplementation(
        () =>
          new Promise(resolve => {
            release = () => resolve({ data: [{ id: 'entry-2' }], error: null } as never);
          })
      );
      act(() => {
        result.current.refetch();
      });

      await waitFor(() => expect(result.current.dataState).toBe('refreshing'));
      expect(result.current.isReady).toBe(false);
      act(() => release());
      await waitFor(() => expect(result.current.dataState).toBe('ready'));
      expect(result.current.entries?.[0]?.id).toBe('entry-2');
    });

    it('reports "error" rather than an empty report when a read fails', async () => {
      mockGetTrialsByShow.mockResolvedValue({ data: null, error: new Error('nope') } as never);

      const { result } = renderHook(() => useReportData(defaultOptions), {
        wrapper: onlineWrapper(),
      });

      await waitFor(() => expect(result.current.dataState).toBe('error'));
      expect(result.current.isReady).toBe(false);
    });

    it('keeps cached show trials printable when trial verification fails', async () => {
      const cachedShow = {
        ...mockShow,
        trials: [{ id: 'trial-1', name: 'Trial 1', trialNumber: 1, date: '2026-04-12' }],
      } as unknown as Show;
      mockGetTrialsByShow.mockResolvedValue({
        data: null,
        error: new Error('verification offline'),
      } as never);
      mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
      mockGetEntriesByShowFromReplication.mockResolvedValue({ data: [], error: null } as never);

      const { result } = renderHook(() => useReportData({ ...defaultOptions, show: cachedShow }), {
        wrapper: onlineWrapper(),
      });

      await waitFor(() => expect(result.current.dataState).toBe('ready'));
      expect(result.current.isReady).toBe(true);
      expect(result.current.trials).toHaveLength(1);
    });

    it('ticks each same-day trial its own UKC box from cached show trials, using real display_order over UUID or array order (MYK9-827)', async () => {
      // Array position AND alphabetical (UUID) order are both the OPPOSITE of
      // displayOrder: this only passes if the fallback carries the real
      // display_order field through, not a positional or id-based guess.
      const cachedShow = {
        ...mockShow,
        trials: [
          {
            id: 'aaaaaaaa-0000-0000-0000-000000000002',
            name: 'Trial 2',
            trialNumber: '2',
            date: '2026-04-12',
            displayOrder: 2,
            eventNumber: '2026193002',
          },
          {
            id: 'zzzzzzzz-0000-0000-0000-000000000001',
            name: 'Trial 1',
            trialNumber: '1',
            date: '2026-04-12',
            displayOrder: 1,
          },
        ],
      } as unknown as Show;
      mockGetTrialsByShow.mockResolvedValue({
        data: null,
        error: new Error('verification offline'),
      } as never);
      mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null } as never);
      mockGetEntriesByShowFromReplication.mockResolvedValue({ data: [], error: null } as never);

      const { result } = renderHook(() => useReportData({ ...defaultOptions, show: cachedShow }), {
        wrapper: onlineWrapper(),
      });

      await waitFor(() => expect(result.current.dataState).toBe('ready'));
      expect(result.current.trials).toHaveLength(2);
      // MYK9-3646: the results catalog's event number survives the cached path.
      expect(result.current.trials?.[0]).toMatchObject({ event_number: '2026193002' });

      // Returned in the same order as the trials array above: Trial 2 first,
      // Trial 1 second — the opposite of their real display order.
      const [propsForTrialTwo, propsForTrialOne] = buildTrialReportProps({
        show: cachedShow,
        trials: result.current.trials as DbTrial[],
        classes: (result.current.classes ?? []) as DbClass[],
        entries: [],
        scope: { kind: 'show', showId: 'show-1' },
        sortOrder: '',
      });

      expect(propsForTrialOne?.trial?.dayTrialNumber).toBe(1);
      expect(propsForTrialTwo?.trial?.dayTrialNumber).toBe(2);

      expect(buildUKCNoseworkTrialReportValues(propsForTrialOne).checkboxes).toEqual({
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberOne]: true,
      });
      expect(buildUKCNoseworkTrialReportValues(propsForTrialTwo).checkboxes).toEqual({
        [UKC_NOSEWORK_TRIAL_REPORT_FIELDS.trialNumberTwo]: true,
      });
    });
  });
});
