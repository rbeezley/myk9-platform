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

  it('reads the device again when a retry fails too', async () => {
    mockFetchJudges.mockReset().mockResolvedValue(null);
    let rows: unknown[] = [];
    mockReadClasses.mockReset().mockImplementation(async () => ({ ok: true, rows }));
    const client = new QueryClient();
    const { result } = renderHook(() => useShowClassJudges('show-1'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.failed).toBe(true));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    // Class sync lands after the step has already looked.
    rows = [{ id: 'class-1', judgeId: 'pat', judgeName: 'Pat Donovan' }];

    await act(async () => result.current.retry());

    await waitFor(() =>
      expect(result.current.judgeOf('class-1')).toEqual({ key: 'pat', name: 'Pat Donovan' })
    );
  });

  it('never blanks the saved names while a retry is failing', async () => {
    mockFetchJudges.mockReset().mockResolvedValue(null);
    mockReadClasses.mockReset().mockResolvedValue({
      ok: true,
      rows: [{ id: 'class-1', judgeId: 'pat', judgeName: 'Pat Donovan' }],
    });
    const client = new QueryClient();
    const seen: unknown[] = [];
    const { result } = renderHook(
      () => {
        const judges = useShowClassJudges('show-1');
        seen.push(judges.judgeOf('class-1'));
        return judges;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      }
    );
    await waitFor(() => expect(result.current.judgeOf('class-1')).toBeTruthy());
    await waitFor(() => expect(client.isFetching()).toBe(0));
    seen.length = 0;

    await act(async () => result.current.retry());
    await waitFor(() => expect(mockFetchJudges).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(client.isFetching()).toBe(0));

    expect(seen).not.toContain(undefined);
  });

  it('shows the saved names while the server is still answering', async () => {
    mockFetchJudges.mockReset().mockReturnValue(new Promise(() => {}));
    mockReadClasses.mockReset().mockResolvedValue({
      ok: true,
      rows: [{ id: 'class-1', judgeId: 'pat', judgeName: 'Pat Donovan' }],
    });
    const client = new QueryClient();
    const { result } = renderHook(() => useShowClassJudges('show-1'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    await waitFor(() =>
      expect(result.current.judgeOf('class-1')).toEqual({ key: 'pat', name: 'Pat Donovan' })
    );
  });
});
