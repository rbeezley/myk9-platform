/**
 * MYK9-3466: with no signal, the saved rows are still the whole answer. The app's queries
 * default to networkMode 'online', which pauses them offline, so this drives the real pause
 * (`onlineManager`) through both readers of the rows.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Entry } from '@myk9/ringside';
import { useMyRingConflicts } from './useMyRingConflicts';
import { useOwnEntryClaims } from './useOwnEntryClaims';

const mocks = vi.hoisted(() => ({
  getShowById: vi.fn(),
  getTrialsByShow: vi.fn(),
  getClassesByTrial: vi.fn(),
  getEntriesByShow: vi.fn(),
  subscribe: vi.fn(() => vi.fn()),
  // No signal, so the server never answers for a claim or a place.
  places: new Map<string, never>(),
}));
vi.mock('@/services/replication', () => ({
  replicatedShowsTable: { getShowById: mocks.getShowById, subscribe: mocks.subscribe },
  replicatedTrialsTable: { getTrialsByShow: mocks.getTrialsByShow },
  replicatedClassesTable: {
    getClassesByTrial: mocks.getClassesByTrial,
    subscribe: mocks.subscribe,
  },
  replicatedEntriesTable: {
    getEntriesByShow: mocks.getEntriesByShow,
    subscribe: mocks.subscribe,
  },
}));
vi.mock('@/hooks/queries/useMyEntryQueuePlaces', () => ({
  useMyEntryQueuePlaces: () => mocks.places,
}));

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(
    QueryClientProvider,
    { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    children
  );

const rows = [
  { id: 'mine-paper', classId: 'paper', armband: '1', dogCallName: 'Juni' },
  { id: 'mine-live', classId: 'live', armband: '2', dogCallName: 'Sage' },
];

describe('useShowRingRows with no signal', () => {
  beforeEach(() => {
    onlineManager.setOnline(false);
    mocks.getShowById.mockResolvedValue({ id: 'show-1', usesDeviceScoring: true });
    mocks.getTrialsByShow.mockResolvedValue([{ id: 'trial-1' }]);
    mocks.getClassesByTrial.mockResolvedValue([
      { id: 'paper', element: 'Interior', classStatus: 'in_progress', scoresOnPaper: true },
      { id: 'live', element: 'Exterior', classStatus: 'in_progress', scoresOnPaper: null },
    ]);
    mocks.getEntriesByShow.mockResolvedValue(rows);
  });
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('reads the paper-class notice from the saved show', async () => {
    const own = new Set(['mine-paper']);
    const { result } = renderHook(
      () => useOwnEntryClaims('show-1', own, rows as unknown as Entry[]),
      { wrapper }
    );
    await waitFor(() => expect(result.current.get('mine-paper')).toBe('paper'));
  });

  it('labels a ring conflict from the saved show', async () => {
    mocks.getClassesByTrial.mockResolvedValue([
      { id: 'paper', element: 'Interior', classStatus: 'in_progress', scoresOnPaper: false },
      { id: 'live', element: 'Exterior', classStatus: 'in_progress', scoresOnPaper: false },
    ]);
    mocks.getEntriesByShow.mockResolvedValue(
      rows.map(row => ({ ...row, checkInStatus: 'in-ring' }))
    );
    const own = new Set(['mine-paper', 'mine-live']);
    const { result } = renderHook(() => useMyRingConflicts('show-1', own), { wrapper });
    await waitFor(() => expect(result.current.get('mine-paper')).toContain('Sage'));
  });
});
