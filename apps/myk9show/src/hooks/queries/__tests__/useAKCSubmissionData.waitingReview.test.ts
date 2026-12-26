// MYK9-2703: an entry still waiting for review is not in the class, so it is neither a
// readiness warning nor a row in the AKC file.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { useAKCSubmissionData } from '../useAKCSubmissionData';
import {
  AKCScentWorkFormatter,
  countMissingArmbandAKCEntries,
  countUnscoredAKCEntries,
} from '@myk9/secretary';

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'auth-user-1' } }),
}));

const mockSupabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: mockSupabase }));

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return React.createElement(QueryClientProvider, { client }, children);
}

const chain = (terminal: Record<string, unknown>) => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  ...terminal,
});

function entryRow(
  id: string,
  armband: string | null,
  status = 'qualified',
  entryStatus = 'confirmed'
) {
  return {
    id,
    dog_id: 'dog-1',
    class_id: 'class-1',
    trial_id: 'trial-1',
    armband,
    search_time_seconds: 14.5,
    final_placement: null,
    result_status: status,
    entry_status: entryStatus,
    check_in_status: 'no-status',
    run_order: 1,
  };
}

function mockTables(
  entries: (ReturnType<typeof entryRow> & { left_before_acceptance?: boolean })[]
) {
  mockSupabase.from.mockImplementation((table: string) => {
    switch (table) {
      case 'shows':
        return chain({
          single: vi.fn().mockResolvedValue({
            data: { id: 'show-1', name: 'T', club_id: null, clubs: null },
            error: null,
          }),
        });
      case 'people':
        return chain({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) });
      case 'trials':
        return chain({
          order: vi.fn().mockResolvedValue({
            data: [
              {
                id: 'trial-1',
                event_number: null,
                date: '2026-05-10',
                trial_number: '1',
                name: 'T1',
              },
            ],
            error: null,
          }),
        });
      case 'classes':
        return chain({
          is: vi.fn().mockResolvedValue({
            data: [
              {
                id: 'class-1',
                element: 'Buried',
                level: 'Novice',
                section: 'A',
                time_limit_seconds: 90,
                trial_id: 'trial-1',
                name: 'Novice A Buried',
              },
            ],
            error: null,
          }),
        });
      case 'view_authenticated_entry_results':
        return chain({
          is: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: entries, error: null }),
        });
      case 'dog_registrations':
        return chain({ eq: vi.fn().mockResolvedValue({ data: [], error: null }) });
      default:
        // dogs, owners
        return chain({
          in: vi.fn().mockResolvedValue({
            data: [{ id: 'dog-1', sex: 'Male', owner_id: null, name: 'Fluffy' }],
            error: null,
          }),
        });
    }
  });
}

describe('useAKCSubmissionData: entries waiting for review (MYK9-2703)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('leaves a pending-review entry out of the warnings and the XML', async () => {
    mockTables([
      entryRow('e-101', '101'),
      entryRow('e-pending', '999', 'pending', 'paid'),
      entryRow('e-unreviewed', null, 'pending', 'paid'),
      entryRow('e-default', '998', 'pending', 'no-status'),
    ]);

    const { result } = renderHook(() => useAKCSubmissionData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const data = result.current.data!;
    expect(data.waitingReviewCount).toBe(3);
    expect(data.entries.map(e => e.armbandNumber)).toEqual([101]);
    expect(countUnscoredAKCEntries(data.entries)).toBe(0);
    expect(countMissingArmbandAKCEntries(data.entries)).toBe(0);
    const xml = AKCScentWorkFormatter.formatXml(data);
    expect(xml).toContain('catalogNumber="101"');
    expect(xml).not.toContain('catalogNumber="999"');
    expect(xml).not.toContain('catalogNumber="998"');
  });

  it('leaves out an entry withdrawn before it was accepted, and keeps an accepted one (MYK9-3567)', async () => {
    mockTables([
      { ...entryRow('e-early', '997', 'pending', 'withdrawn'), left_before_acceptance: true },
      { ...entryRow('e-late', '105', 'pending', 'withdrawn'), left_before_acceptance: false },
    ]);

    const { result } = renderHook(() => useAKCSubmissionData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const xml = AKCScentWorkFormatter.formatXml(result.current.data!);
    expect(xml).toContain('catalogNumber="105"');
    expect(xml).not.toContain('catalogNumber="997"');
    expect(xml).toContain('numWithdrawals="1"');
  });

  it('keeps a scored entry even when its status still reads paid', async () => {
    mockTables([entryRow('e-scored', '102', 'qualified', 'paid')]);

    const { result } = renderHook(() => useAKCSubmissionData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data!.waitingReviewCount).toBe(0);
    expect(result.current.data!.entries).toHaveLength(1);
  });

  it.each([
    ['absent', { entryStatus: 'absent', checkIn: 'no-status', result: 'pending' }],
    [
      'checked in and unscored',
      { entryStatus: 'checked-in', checkIn: 'checked-in', result: 'pending' },
    ],
    ['pulled at the gate', { entryStatus: 'paid', checkIn: 'pulled', result: 'pending' }],
  ])('keeps a %s entry in the file and the counts', async (_label, row) => {
    mockTables([
      {
        ...entryRow('e-day-of', '103', row.result, row.entryStatus),
        check_in_status: row.checkIn,
      },
    ]);

    const { result } = renderHook(() => useAKCSubmissionData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const data = result.current.data!;
    expect(data.waitingReviewCount).toBe(0);
    expect(data.entries).toHaveLength(1);
    expect(AKCScentWorkFormatter.formatXml(data)).toContain('catalogNumber="103"');
  });

  it('still counts a checked-in unscored dog as unscored so Send stays blocked', async () => {
    mockTables([
      { ...entryRow('e-ran', '104', 'pending', 'checked-in'), check_in_status: 'checked-in' },
    ]);

    const { result } = renderHook(() => useAKCSubmissionData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(countUnscoredAKCEntries(result.current.data!.entries)).toBe(1);
  });
});

describe('useAKCSubmissionData on a return to the page (MYK9-2703)', () => {
  it('never offers the earlier file while the fresh read runs or after it fails', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const shared = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);
    mockTables([entryRow('e-101', '101')]);

    const first = renderHook(() => useAKCSubmissionData('show-1'), { wrapper: shared });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();
    await waitFor(() =>
      expect(client.getQueryCache().find({ queryKey: ['akc-submission-data', 'show-1'] })).toBe(
        undefined
      )
    );

    mockSupabase.from.mockImplementation(() => {
      throw new Error('offline');
    });
    const second = renderHook(() => useAKCSubmissionData('show-1'), { wrapper: shared });
    expect(second.result.current.data).toBeUndefined();
    expect(second.result.current.isLoading).toBe(true);
    await waitFor(() => expect(second.result.current.isError).toBe(true));
    expect(second.result.current.data).toBeUndefined();
  });
});
