/** MYK9-3430 — the class step's judge names come from the show's saved class rows only. */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { mockRead, mockSubscribe, mockSync } = vi.hoisted(() => ({
  mockRead: vi.fn(),
  mockSubscribe: vi.fn(),
  mockSync: vi.fn(),
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    getClassesByTrial: mockRead,
    subscribe: mockSubscribe,
    sync: mockSync,
  },
}));

import { useShowClassJudges } from '../useShowClassJudges';

const row = (judgeName: string, judgeId: string) => ({
  id: 'class-1',
  judgeId,
  judgeName,
  judgeResolved: true,
});
const PAT = { key: 'pat', name: 'Pat Donovan' };
const LEE = { key: 'lee', name: 'Lee Ortiz' };

let changed: () => void;
let client: QueryClient;

function read() {
  return renderHook(() => useShowClassJudges('show-1', ['trial-1']), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

describe('useShowClassJudges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client = new QueryClient();
    mockSubscribe.mockImplementation((listener: () => void) => {
      changed = listener;
      return () => {};
    });
    mockRead.mockResolvedValue([row('Pat Donovan', 'pat')]);
  });

  it("reads only the show's trials", async () => {
    const { result } = read();

    await waitFor(() => expect(result.current.judgeOf('class-1')).toEqual(PAT));
    expect(mockRead).toHaveBeenCalledWith('trial-1');
  });

  it('follows a judge changed on this device', async () => {
    const { result } = read();
    await waitFor(() => expect(result.current.judgeOf('class-1')).toEqual(PAT));

    mockRead.mockResolvedValue([row('Lee Ortiz', 'lee')]);
    act(() => changed());

    await waitFor(() => expect(result.current.judgeOf('class-1')).toEqual(LEE));
  });

  it('keeps the names on screen when a later read fails', async () => {
    const { result } = read();
    await waitFor(() => expect(result.current.judgeOf('class-1')).toEqual(PAT));

    mockRead.mockRejectedValue(new Error('IndexedDB'));
    act(() => changed());

    await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(result.current.judgeOf('class-1')).toEqual(PAT);
  });

  it('reads a judge whose name has not arrived as unread, not as none', async () => {
    mockRead.mockResolvedValue([{ id: 'class-1', judgeId: 'pat', judgeResolved: true }]);
    const { result } = read();

    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.judgeOf('class-1')).toBeUndefined();
  });

  it('stays settled while a retry reads again after a failed first read', async () => {
    mockRead.mockRejectedValue(new Error('IndexedDB'));
    mockSync.mockResolvedValue({ success: false });
    const seen: boolean[] = [];
    const { result } = renderHook(
      () => {
        const judges = useShowClassJudges('show-1', ['trial-1']);
        seen.push(judges.settled);
        return judges;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      }
    );
    await waitFor(() => expect(result.current.settled).toBe(true));
    seen.length = 0;

    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.retrying).toBe(false));

    expect(mockRead).toHaveBeenCalledTimes(2);
    expect(seen).not.toContain(false);
  });
});
