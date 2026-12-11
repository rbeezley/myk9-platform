import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Show } from '@/types/show-types';

const world = vi.hoisted(() => ({
  loadState: 'ready' as string,
  getShow: { data: null as unknown, error: null as unknown },
  begin: vi.fn(() => 7),
  fail: vi.fn(),
  complete: vi.fn(),
  snapshotShow: undefined as unknown,
}));

vi.mock('@/store/wizardStore', () => ({
  useWizardStore: () => ({
    beginCloneHydration: world.begin,
    failCloneHydration: world.fail,
    completeCloneHydration: world.complete,
  }),
}));
vi.mock('@/store/userStore', () => ({ useUserStore: () => ({ people: [] }) }));
vi.mock('@/hooks/useTemplates', () => ({ useTemplates: () => ({ templates: [] }) }));
vi.mock('@/services/replication/pastShowLoader', () => ({
  ensureShowLoaded: async () => world.loadState,
}));
vi.mock('@/services/database/shows', () => ({ getShowById: async () => world.getShow }));
vi.mock('@/services/mappers/showMappers', () => ({
  mapDatabaseToShow: () => ({ id: 's1', name: 'Mapped', trials: [] }),
}));
vi.mock('./cloneFromShow', () => ({
  getCloneSourceTrials: async (show: Show) => {
    world.snapshotShow = show;
    return [];
  },
  buildCloneSnapshot: ({ show }: { show: Show }) => ({ from: show.name }),
}));

import { useCloneFromShow } from './useCloneFromShow';

const listShow = { id: 's1', name: 'Listed', trials: [] } as unknown as Show;

describe('useCloneFromShow with completed shows (MYK9-2933)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    world.loadState = 'ready';
    world.getShow = { data: { id: 's1' }, error: null };
  });

  it('fails the clone, rather than cloning an empty show, when the source is not on the device', async () => {
    for (const state of ['not-downloaded', 'failed', 'pending']) {
      world.loadState = state;
      const { result } = renderHook(() => useCloneFromShow());
      await result.current(listShow);
      expect(world.fail).toHaveBeenCalledWith(7);
    }
    expect(world.complete).not.toHaveBeenCalled();
  });

  it('always re-reads the show, so a stale list copy with no trials never clones empty', async () => {
    for (const state of ['loaded', 'ready']) {
      world.loadState = state;
      world.complete.mockClear();
      const { result } = renderHook(() => useCloneFromShow());
      await result.current(listShow);
      expect(world.complete).toHaveBeenCalledWith(7, { from: 'Mapped' });
    }
  });

  it('fails the clone when the fresh read fails', async () => {
    world.getShow = { data: null, error: new Error('x') };
    const { result } = renderHook(() => useCloneFromShow());
    await result.current(listShow);
    expect(world.fail).toHaveBeenCalledWith(7);
    expect(world.complete).not.toHaveBeenCalled();
  });
});
