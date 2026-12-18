import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushWritesOnOpen } from './flushWritesOnOpen';

const mocks = vi.hoisted(() => ({ hasPending: vi.fn<() => Promise<boolean>>() }));
vi.mock('@/services/database/_shared/pendingWrites', () => ({
  hasPendingLocalWritesOrUnknown: mocks.hasPending,
}));

function actions(warm: boolean | undefined) {
  return {
    triggerSync: vi.fn().mockResolvedValue(undefined),
    ...(warm === undefined ? {} : { isReplicaWarm: () => warm }),
  };
}

describe('flushWritesOnOpen (MYK9-3207)', () => {
  beforeEach(() => {
    mocks.hasPending.mockReset();
    mocks.hasPending.mockResolvedValue(false);
  });

  it('skips the broad pass on a warm device with nothing queued', async () => {
    const a = actions(true);
    await expect(flushWritesOnOpen(a)).resolves.toBe('skipped');
    expect(a.triggerSync).not.toHaveBeenCalled();
  });

  it('syncs a warm device that holds a queued write', async () => {
    mocks.hasPending.mockResolvedValue(true);
    const a = actions(true);
    await expect(flushWritesOnOpen(a)).resolves.toBe('synced');
    expect(a.triggerSync).toHaveBeenCalledTimes(1);
    expect(a.triggerSync).toHaveBeenCalledWith();
  });

  it('syncs a cold device without reading the queue first', async () => {
    const a = actions(false);
    await expect(flushWritesOnOpen(a)).resolves.toBe('synced');
    expect(a.triggerSync).toHaveBeenCalledTimes(1);
    expect(mocks.hasPending).not.toHaveBeenCalled();
  });

  it('syncs when the provider reports no warmth at all (older context, test doubles)', async () => {
    const a = actions(undefined);
    await expect(flushWritesOnOpen(a)).resolves.toBe('synced');
    expect(a.triggerSync).toHaveBeenCalledTimes(1);
  });
});
