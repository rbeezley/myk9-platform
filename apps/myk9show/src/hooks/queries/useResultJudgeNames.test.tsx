import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { useResultJudgeNames } from './useResultJudgeNames';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/_shared/judgeNamesByClass', () => ({
  fetchShowsJudgeNameParts: read,
}));

const judged = new Map([['c1', { personId: 'p1', firstName: 'Pat', lastName: 'Donovan' }]]);

const hook = () => {
  const client = createTestQueryClient();
  return renderHook(() => useResultJudgeNames(['s1', 's2']), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
};

describe('useResultJudgeNames (MYK9-3910)', () => {
  it('names each class judge by id once every show answered', async () => {
    read.mockResolvedValue(
      new Map([
        ['s1', judged],
        ['s2', new Map()],
      ])
    );
    const { result } = hook();
    await waitFor(() =>
      expect(result.current.judgeByClass?.get('c1')).toEqual({ id: 'p1', name: 'Pat Donovan' })
    );
    expect(result.current.status).toBe('ready');
  });

  it('is an error, not a partial answer, when a show could not be read', async () => {
    read.mockResolvedValue(new Map([['s1', judged]]));
    const { result } = hook();
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(result.current.judgeByClass).toBeUndefined();
  });

  it('is unavailable, not loading, while the read is paused offline', () => {
    onlineManager.setOnline(false);
    try {
      expect(hook().result.current.status).toBe('unavailable');
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
