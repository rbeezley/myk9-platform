/** MYK9-3430 — a later failed read must not replace a good answer with older device names. */

import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { mockFetchJudges, mockReadClasses } = vi.hoisted(() => ({
  mockFetchJudges: vi.fn(),
  mockReadClasses: vi.fn(),
}));
vi.mock('@/services/database/_shared/judgeNamesByClass', () => ({
  fetchShowJudgeNameParts: mockFetchJudges,
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { getAllWithStatus: mockReadClasses },
}));

import { useShowClassJudges } from '../useShowClassJudges';

const LEE = { personId: 'lee', firstName: 'Lee', lastName: 'Ortiz' };

describe('useShowClassJudges', () => {
  it('keeps the server answer when a later read fails', async () => {
    mockFetchJudges.mockResolvedValueOnce(new Map([['class-1', LEE]])).mockResolvedValue(null);
    mockReadClasses.mockResolvedValue({
      ok: true,
      rows: [{ id: 'class-1', judgeId: 'pat', judgeName: 'Pat Donovan' }],
    });
    const client = new QueryClient();
    const { result } = renderHook(() => useShowClassJudges('show-1'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.judgeOf('class-1')).toMatchObject({ key: 'lee' }));

    await act(async () => result.current.retry());

    await waitFor(() => expect(mockFetchJudges).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(result.current.judgeOf('class-1')).toEqual({ key: 'lee', name: 'Lee Ortiz' });
  });
});
