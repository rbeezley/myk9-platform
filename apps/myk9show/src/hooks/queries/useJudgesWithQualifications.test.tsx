import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAppQueryClient } from '@/lib/queryClient';
import { refetchOnReconnectPolicy } from '@/lib/reconnectRefetch';
import { useJudgesWithQualifications, type JudgeListRefresh } from './useJudgesWithQualifications';

const mocks = vi.hoisted(() => ({
  getJudgesWithQualifications: vi.fn(),
  rememberJudgeList: vi.fn(),
  account: { key: 'key-a' as string | null },
}));

vi.mock('@/services/database/judges', () => ({
  getJudgesWithQualifications: mocks.getJudgesWithQualifications,
}));
vi.mock('@/features/judges/judgeListDeviceCopy', () => ({
  judgeListCopyKey: () => mocks.account.key,
  rememberJudgeList: mocks.rememberJudgeList,
}));

function observerOptions(refresh?: JudgeListRefresh) {
  // The app's own client, so its defaults are the real ones.
  const queryClient = createAppQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  renderHook(() => useJudgesWithQualifications(true, refresh), { wrapper });
  const query = queryClient.getQueryCache().find({ queryKey: ['judges', 'withQualifications'] });
  return query?.observers[0]?.options;
}

describe('useJudgesWithQualifications refresh mode (MYK9-1323)', () => {
  beforeEach(() => {
    mocks.getJudgesWithQualifications.mockResolvedValue({ data: [], error: null });
  });

  it("keeps Edit Show's refetch on every focus by default", async () => {
    const options = observerOptions();
    await waitFor(() => expect(options).toBeDefined());
    expect(options?.refetchOnWindowFocus).toBe('always');
    expect(options?.refetchOnReconnect).toBe(refetchOnReconnectPolicy);
  });

  it("'when-stale' refetches on focus and on reconnect only once stale", async () => {
    const options = observerOptions('when-stale');
    await waitFor(() => expect(options).toBeDefined());
    expect(options?.refetchOnWindowFocus).toBe(true);
    expect(options?.refetchOnReconnect).toBe(true);
  });
});

describe('judge list device copy (MYK9-3139)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.account.key = 'key-a';
  });

  function renderList() {
    const queryClient = createAppQueryClient();
    queryClient.setDefaultOptions({
      ...queryClient.getDefaultOptions(),
      queries: { ...queryClient.getDefaultOptions().queries, retry: false },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    return renderHook(() => useJudgesWithQualifications(), { wrapper });
  }

  it('leaves a device copy after a successful read', async () => {
    mocks.getJudgesWithQualifications.mockResolvedValue({
      data: [{ id: 'judge-1', first_name: 'Pat', last_name: 'Judge', judge_qualifications: [] }],
      error: null,
    });
    const { result } = renderList();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.rememberJudgeList).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 'judge-1' })],
      'key-a'
    );
  });

  it('files the copy under the account that asked, even if the account changes mid-read', async () => {
    let finish: (value: { data: never[]; error: null }) => void = () => undefined;
    mocks.getJudgesWithQualifications.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const { result } = renderList();
    await waitFor(() => expect(mocks.getJudgesWithQualifications).toHaveBeenCalled());

    mocks.account.key = 'key-b';
    finish({ data: [], error: null });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.rememberJudgeList).toHaveBeenCalledWith([], 'key-a');
  });

  it('leaves no copy when the read fails', async () => {
    mocks.getJudgesWithQualifications.mockResolvedValue({ data: [], error: new Error('offline') });
    const { result } = renderList();

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(mocks.rememberJudgeList).not.toHaveBeenCalled();
  });
});
