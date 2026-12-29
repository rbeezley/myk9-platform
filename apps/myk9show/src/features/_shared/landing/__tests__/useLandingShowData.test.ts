import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Show } from '@/types/show-types';
import { useLandingShowData } from '../useLandingShowData';

vi.mock('@/services/database/_shared/judgeNamesByClass', () => ({
  fetchShowConfirmedJudgeAssignments: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/services/database/_shared/entryCounts', () => ({
  fetchPublicEntryCountsByShow: vi.fn(),
}));

const queryState = vi.hoisted(() => ({
  current: { data: [] as Record<string, unknown>[], isError: false },
}));

vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntriesByShowQuery: () => queryState.current,
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'test-user' }, loading: false }),
}));

const show = {
  id: 'show-1',
  name: 'Truthful Counts Trial',
  organization: 'Prairie Dog Club',
} as Show;

vi.mock('@/services/replication/ReplicatedClubsTable', () => ({
  replicatedClubsTable: {
    getClubById: vi.fn(async (id: string) =>
      id === 'club-1' ? { id, name: 'Prairie Dog Club' } : null
    ),
    subscribe: vi.fn(() => () => undefined),
  },
}));

describe('useLandingShowData club name', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: new QueryClient() }, children);

  it('reads the club name from the clubs replica when the show carries none', async () => {
    queryState.current = { data: [], isError: false };
    const held = { ...show, clubId: 'club-1', clubName: '' } as Show;
    const { result } = renderHook(() => useLandingShowData(held, null, []), { wrapper });
    await waitFor(() => expect(result.current.clubName).toBe('Prairie Dog Club'));
  });

  it('keeps the show own club name and says "the host club" for one the replica lacks', async () => {
    queryState.current = { data: [], isError: false };
    const named = { ...show, clubId: 'club-1', clubName: 'Joined Club' } as Show;
    const { result: namedResult } = renderHook(() => useLandingShowData(named, null, []), {
      wrapper,
    });
    expect(namedResult.current.clubName).toBe('Joined Club');

    const unknown = { ...show, clubId: 'club-9', clubName: '' } as Show;
    const { result: unknownResult } = renderHook(() => useLandingShowData(unknown, null, []), {
      wrapper,
    });
    await waitFor(() => expect(unknownResult.current.clubName).toBe('the host club'));
  });
});

describe('useLandingShowData entry-read state', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: new QueryClient() }, children);

  it('distinguishes empty, failed, and recovered entry reads', () => {
    queryState.current = { data: [], isError: false };
    const { result, rerender } = renderHook(() => useLandingShowData(show, null, []), { wrapper });
    expect(result.current.entryCount).toBe(0);

    queryState.current = { data: [], isError: true };
    rerender();
    expect(result.current.entryCount).toBeNull();

    queryState.current = { data: [{ id: 'entry-1' }], isError: false };
    rerender();
    expect(result.current.entryCount).toBe(1);
  });
});

describe('useLandingShowData entry link', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: new QueryClient() }, children);

  it('keeps the dog the visitor came to enter (MYK9-3730)', () => {
    window.history.pushState({}, '', '/shows/show-1?dogId=dog-1');
    onTestFinished(() => window.history.pushState({}, '', '/'));
    const { result } = renderHook(() => useLandingShowData(show, null, []), { wrapper });
    expect(result.current.entryWizardUrl).toBe('/shows/show-1/register?dogId=dog-1');
  });
});
