import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Show } from '@/types/show-types';

const premium = {
  items: [] as unknown[],
  registry: 'AKC',
  loading: false,
  incomplete: false,
};
const blockers = { state: 'ready', blockers: [] as unknown[] } as {
  state: string;
  blockers: unknown[];
  retry?: () => void;
};

vi.mock('@/features/premium/usePremiumRequirements', () => ({
  usePremiumRequirements: () => premium,
}));
vi.mock('@/features/publishing/usePublishBlockers', () => ({
  usePublishBlockers: () => blockers,
}));
vi.mock('@/features/show-workbench/useShowWithLiveUses', () => ({
  useShowWithLiveUses: (show: Show) => show,
}));
vi.mock('@/features/show-workbench/showUses', () => ({
  resolveShowUses: () => ({ publishesOwnPremium: false }),
}));

import { usePublishSteps } from './usePublishSteps';

const draft = { id: 's1', status: 'draft' } as unknown as Show;
const run = (show: Show = draft) => renderHook(() => usePublishSteps(show, [], [], undefined));

describe('usePublishSteps', () => {
  it('adds server blockers and premium items', () => {
    Object.assign(blockers, { state: 'ready', blockers: [{}] });
    Object.assign(premium, { items: [{}, {}], loading: false });
    expect(run().result.current.steps).toEqual({ state: 'ready', count: 3, partial: false });
  });

  it('is still checking while the premium sources load, never a short count', () => {
    Object.assign(blockers, { state: 'ready', blockers: [] });
    Object.assign(premium, { items: [], loading: true });
    expect(run().result.current.steps).toEqual({ state: 'checking' });
  });

  it('makes the count a floor when a registry source did not read (MYK9-3285)', () => {
    Object.assign(blockers, { state: 'ready', blockers: [] });
    Object.assign(premium, { items: [{}], loading: false, incomplete: true });
    expect(run().result.current.steps).toEqual({ state: 'ready', count: 1, partial: true });
    Object.assign(premium, { incomplete: false });
  });

  it('maps offline and failed to unavailable, and a public show to nothing left', () => {
    Object.assign(premium, { items: [], loading: false });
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
