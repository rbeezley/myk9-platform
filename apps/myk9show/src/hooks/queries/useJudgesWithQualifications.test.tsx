import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useJudgesWithQualifications } from './useJudgesWithQualifications';

const mocks = vi.hoisted(() => ({
  getJudgesWithQualifications: vi.fn(),
  rememberJudgeList: vi.fn(),
}));

vi.mock('@/services/database/judges', () => ({
  getJudgesWithQualifications: mocks.getJudgesWithQualifications,
}));
vi.mock('@/features/judges/judgeListDeviceCopy', () => ({
  judgeListCopyKey: () => 'key-a',
  rememberJudgeList: mocks.rememberJudgeList,
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('judge list read (MYK9-3139)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('leaves a device copy after a successful read, under the account that asked', async () => {
    mocks.getJudgesWithQualifications.mockResolvedValue({
      data: [{ id: 'judge-1', first_name: 'Pat', last_name: 'Judge', judge_qualifications: [] }],
      error: null,
    });
    const { result } = renderHook(() => useJudgesWithQualifications(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.rememberJudgeList).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 'judge-1' })],
      'key-a'
    );
  });

  it('leaves no copy when the read fails', async () => {
    mocks.getJudgesWithQualifications.mockResolvedValue({ data: [], error: new Error('offline') });
    const { result } = renderHook(() => useJudgesWithQualifications(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(mocks.rememberJudgeList).not.toHaveBeenCalled();
  });
});
