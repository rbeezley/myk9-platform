import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Show } from '@/types/show-types';

const blockers = { state: 'ready', blockers: [] as unknown[] } as {
  state: string;
  blockers: unknown[];
  retry?: () => void;
};

vi.mock('@/features/publishing/usePublishBlockers', () => ({
  usePublishBlockers: () => blockers,
}));

import { usePublishSteps } from './usePublishSteps';

const draft = { id: 's1', status: 'draft' } as unknown as Show;
const run = (show: Show = draft) => renderHook(() => usePublishSteps(show));

describe('usePublishSteps', () => {
  it("counts only the server's publish blockers; registry warnings never block (MYK9-3285)", () => {
    Object.assign(blockers, { state: 'ready', blockers: [{}, {}] });
    expect(run().result.current.steps).toEqual({ state: 'ready', count: 2 });
    Object.assign(blockers, { state: 'ready', blockers: [] });
    expect(run().result.current.steps).toEqual({ state: 'ready', count: 0 });
  });

  it('is still checking while the server check runs, never a short count', () => {
    Object.assign(blockers, { state: 'checking', blockers: [] });
    expect(run().result.current.steps).toEqual({ state: 'checking' });
  });

  it('maps offline and failed to unavailable, and a public show to nothing left', () => {
    Object.assign(blockers, { state: 'offline', blockers: [] });
    expect(run().result.current.steps).toEqual({ state: 'unavailable', offline: true });
    const retry = vi.fn();
    Object.assign(blockers, { state: 'failed', retry });
    const failed = run().result.current;
    expect(failed.steps).toEqual({ state: 'unavailable', offline: false });
    failed.retry();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(run({ id: 's1', status: 'published' } as unknown as Show).result.current.steps).toEqual({
      state: 'ready',
      count: 0,
    });
  });
});
