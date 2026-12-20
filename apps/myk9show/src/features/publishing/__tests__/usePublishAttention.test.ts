import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Show } from '@/types/show-types';

import { usePublishAttention } from '../usePublishAttention';

const harness = vi.hoisted(() => ({
  premium: { items: [] as unknown[], registry: 'AKC', loading: false, incomplete: false },
}));

vi.mock('@/features/premium/usePremiumRequirements', () => ({
  usePremiumRequirements: () => harness.premium,
}));
vi.mock('../usePublishBlockers', () => ({
  usePublishBlockers: () => ({ state: 'ready', blockers: [] }),
}));
vi.mock('@/features/show-workbench/useShowWithLiveUses', () => ({
  useShowWithLiveUses: (show: Show) => show,
}));

const show = { id: 's1', status: 'draft', clubId: 'c1' } as Show;
const item = (id: string) => ({ id, key: id, message: `${id} is missing.`, href: null });

function run(scheduleUnread = false) {
  return renderHook(() =>
    usePublishAttention({
      show,
      trials: [],
      classes: [],
      judges: [],
      enabled: true,
      scheduleUnread,
    })
  ).result.current;
}

describe('usePublishAttention (MYK9-3285)', () => {
  beforeEach(() => {
    harness.premium = {
      items: [item('classes'), item('venue')],
      registry: 'AKC',
      loading: false,
      incomplete: false,
    };
  });

  it('counts every registry item once everything was read', () => {
    const result = run();
    expect(result.registryItems.map(i => i.id)).toEqual(['classes', 'venue']);
    expect(result).toMatchObject({ count: 2, unread: false });
  });

  it('holds back schedule items until the schedule is confirmed, keeping the rest, as a floor', () => {
    const result = run(true);
    expect(result.registryItems.map(i => i.id)).toEqual(['venue']);
    expect(result).toMatchObject({ count: 1, unread: true });
  });

  it('never reads as a calm exact count when a required source could not be read', () => {
    harness.premium = { items: [], registry: 'AKC', loading: false, incomplete: true };
    expect(run()).toMatchObject({ count: 0, unread: true });
  });
});
