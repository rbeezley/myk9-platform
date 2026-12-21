/**
 * MYK9-3252: show settings rows read in the same tick share one `.in('show_id', …)` request.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const mockFrom = vi.fn();
const mockIn = vi.fn();

vi.mock('../supabaseClient', () => ({
  supabase: { from: (...args: unknown[]) => mockFrom(...args) },
}));

import { readShowSettingsRow } from './showSettingsRows';
import { useResultsPromptableShowIds } from '@/hooks/queries/useShowSettingsDatabase';
import { useVisibilitySettings } from '@/hooks/queries/useVisibilitySettings';

const row = (showId: string, resultsPrivate = false) => ({
  show_id: showId,
  preset: 'review',
  placement_timing: 'manual_release',
  qualification_timing: 'manual_release',
  time_timing: 'manual_release',
  faults_timing: 'manual_release',
  self_checkin_enabled: true,
  results_private: resultsPrivate,
  updated_at: null,
  updated_by: null,
});

function answerRows(rows: ReturnType<typeof row>[], error: unknown = null) {
  mockIn.mockImplementation((_key: string, ids: string[]) =>
    Promise.resolve({
      data: error ? null : rows.filter(r => ids.includes(r.show_id)),
      error,
      status: error ? 0 : 200,
    })
  );
  mockFrom.mockImplementation((table: string) => {
    if (table === 'trials') {
      return { select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) };
    }
    return { select: () => ({ in: mockIn }) };
  });
}

function wrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

describe('readShowSettingsRow (MYK9-3252)', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('answers shows asked in the same tick from one request', async () => {
    answerRows([row('show-1'), row('show-2')]);
    const [one, two, missing, again] = await Promise.all([
      readShowSettingsRow('show-1'),
      readShowSettingsRow('show-2'),
      readShowSettingsRow('show-3'),
      readShowSettingsRow('show-1'),
    ]);
    expect(mockIn).toHaveBeenCalledTimes(1);
    expect(mockIn).toHaveBeenCalledWith('show_id', ['show-1', 'show-2', 'show-3']);
    expect(one.data?.show_id).toBe('show-1');
    expect(two.data?.show_id).toBe('show-2');
    expect(again.data?.show_id).toBe('show-1');
    // No row is the same answer a single maybeSingle() read gave: the defaults apply.
    expect(missing).toEqual({ data: null, error: null, status: 200 });
  });

  it('gives every show in a failed request that error and status', async () => {
    const error = { message: 'Failed to fetch' };
    answerRows([], error);
    const answers = await Promise.all([readShowSettingsRow('a'), readShowSettingsRow('b')]);
    expect(answers).toEqual([
      { data: null, error, status: 0 },
      { data: null, error, status: 0 },
    ]);
  });

  it('splits more than one hundred shows into bounded requests', async () => {
    answerRows([]);
    const ids = Array.from({ length: 150 }, (_, i) => `show-${i}`);
    await Promise.all(ids.map(readShowSettingsRow));
    expect(mockIn).toHaveBeenCalledTimes(2);
    expect(mockIn.mock.calls[0]![1]).toHaveLength(100);
    expect(mockIn.mock.calls[1]![1]).toHaveLength(50);
  });

  it('My Shows reads every show it lists with one request', async () => {
    answerRows([row('show-1'), row('show-2', true), row('show-3')]);
    const showIds = ['show-1', 'show-2', 'show-3', 'show-4'];
    const { result } = renderHook(() => useResultsPromptableShowIds(showIds), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.size).toBe(3));
    expect([...result.current]).toEqual(['show-1', 'show-3', 'show-4']);
    expect(mockIn).toHaveBeenCalledTimes(1);
  });

  it('the visibility hook shares the request with the settings hooks mounted beside it', async () => {
    answerRows([row('show-1'), row('show-2')]);
    const { result } = renderHook(
      () => ({
        visibility: useVisibilitySettings('show-1'),
        promptable: useResultsPromptableShowIds(['show-1', 'show-2']),
      }),
      { wrapper: wrapper() }
    );
    await waitFor(() => expect(result.current.visibility.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.promptable.size).toBe(2));
    expect(result.current.visibility.data?.showDefaults?.show_id).toBe('show-1');
    expect(mockIn).toHaveBeenCalledTimes(1);
  });
});
