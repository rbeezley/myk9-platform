import { createDatabaseError } from '@/services/database/databaseError';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { createElement } from 'react';
import { useJudgeAssignments } from '../useJudgeAssignments';

vi.mock('@/hooks/useAuthContext', () => ({
  // A cold offline boot: the `people` lookup behind databaseUserId has not answered,
  // and only the pairing cached on the device (personId) is known.
  useAuthContext: () => ({ userWithRoles: { databaseUserId: undefined }, personId: 'person-123' }),
}));

const mockAssignments = vi.fn();
vi.mock('@/services/replication', () => ({
  replicatedJudgeAssignmentsTable: { getAllOrThrow: () => mockAssignments() },
  replicatedClassesTable: { getAllOrThrow: async () => [] },
  replicatedEntriesTable: {
    sync: async () => {
      throw new TypeError('Failed to fetch');
    },
    getEntriesByShow: async () => [],
    getSyncMetadata: async () => null,
    getCurrentAuthUserId: async () => 'user-test',
  },
  replicatedShowsTable: { getShowById: async () => null },
  replicatedTrialsTable: { getTrialById: async () => null },
}));

const offlineResult = { data: null, error: new TypeError('Failed to fetch') };
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ in: async () => offlineResult }) }) }),
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

const savedAssignment = {
  id: 'assignment-1',
  personId: 'person-123',
  showId: 'show-1',
  trialId: 'trial-1',
  classId: 'class-1',
  status: 'confirmed',
  className: 'Interior Novice A',
  classStatus: 'upcoming',
  trialDate: '2026-06-10',
  trialTimezone: 'America/Chicago',
  classStartTime: '09:00:00',
};

/** The app's default network mode, so the hook has to opt out of it itself (MYK9-3512). */
function renderWithRetry(retry: number) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { networkMode: 'online', retry, retryDelay: 0 } },
  });
  return renderHook(() => useJudgeAssignments(), {
    wrapper: ({ children }: { children: React.ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children),
  });
}

describe('useJudgeAssignments with no connection (MYK9-3512)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(false);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    focusManager.setFocused(undefined);
  });

  it('lists the assignments saved on the device', async () => {
    mockAssignments.mockResolvedValue([savedAssignment]);

    const { result } = renderWithRetry(0);

    await waitFor(() =>
      expect(result.current.assignments.map(a => a.id)).toEqual(['assignment-1'])
    );
    expect(result.current.isError).toBe(false);
  });

  it('reports a failed read, not an empty list, when nothing is saved', async () => {
    mockAssignments.mockResolvedValue([]);

    const { result } = renderWithRetry(0);

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('stays loading while a retry is held back, never an empty list', async () => {
    // React Query holds a retry while the tab is hidden: no data, no error, not fetching.
    focusManager.setFocused(false);
    mockAssignments.mockResolvedValue([]);

    const { result } = renderWithRetry(1);
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });

    expect(mockAssignments).toHaveBeenCalledTimes(1);
    expect(result.current.isError).toBe(false);
    expect(result.current.isLoading).toBe(true);
  });
});
