/** MYK9-3403: the offline premium draft's color comes from the replicas, with no network. */
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReplicatedAccentColor } from '../useReplicatedAccentColor';

const getShowById = vi.hoisted(() => vi.fn());
const getClubById = vi.hoisted(() => vi.fn());
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { getShowById },
}));
vi.mock('@/services/replication/ReplicatedClubsTable', () => ({
  replicatedClubsTable: { getClubById },
}));

const read = () => {
  const client = new QueryClient();
  return renderHook(() => useReplicatedAccentColor('show-1', 'club-1'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
};

describe('useReplicatedAccentColor, offline with a cold cache', () => {
  beforeEach(() => {
    onlineManager.setOnline(false);
    getShowById.mockReset();
    getClubById.mockReset().mockResolvedValue({ accentColor: '#1a5fb4' });
  });
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it("reads the show's own color", async () => {
    getShowById.mockResolvedValue({ accentColor: '#7a1f1f' });
    const { result } = read();
    await waitFor(() => expect(result.current.accentColor).toBe('#7a1f1f'));
  });

  it("falls back to the club's color", async () => {
    getShowById.mockResolvedValue({});
    const { result } = read();
    await waitFor(() => expect(result.current.accentColor).toBe('#1a5fb4'));
  });
});
