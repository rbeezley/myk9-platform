/**
 * MYK9-3017: the probe reads every table's watermark at once, and a cancelled pass stops waiting
 * on a stalled device store instead of holding the pass until each read times out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: { user: { id: 'u1' } } } })),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: mocks.rpc, auth: { getSession: mocks.getSession } },
}));

import { getChangeProbeEpoch, resetChangeProbeReads } from '@myk9/replication';
import { probeTableChanges, resetChangeProbeWarning } from './changeProbe';

const WATERMARK = 1_765_700_000_000;

function deferredMetadata() {
  let resolve!: (value: { lastIncrementalSyncAt: number }) => void;
  const promise = new Promise<{ lastIncrementalSyncAt: number }>(r => {
    resolve = r;
  });
  return { getSyncMetadata: vi.fn(() => promise), resolve };
}

describe('probeTableChanges metadata reads (MYK9-3017)', () => {
  beforeEach(() => {
    resetChangeProbeWarning();
    mocks.rpc.mockReset();
    mocks.rpc.mockReturnValue({
      abortSignal: () =>
        Promise.resolve({
          data: { server_now: '2026-12-14T15:00:00.000Z', changed: { dogs: false, clubs: true } },
          error: null,
        }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts every watermark read before any of them answers', async () => {
    const dogs = deferredMetadata();
    const clubs = deferredMetadata();
    const pending = probeTableChanges(
      [
        { name: 'dogs', table: dogs },
        { name: 'clubs', table: clubs },
      ],
      'scope-1',
      new AbortController().signal
    );
    await Promise.resolve();
    expect(dogs.getSyncMetadata).toHaveBeenCalledWith('scope-1');
    expect(clubs.getSyncMetadata).toHaveBeenCalledWith(undefined);
    clubs.resolve({ lastIncrementalSyncAt: WATERMARK });
    dogs.resolve({ lastIncrementalSyncAt: WATERMARK });

    const answers = await pending;
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect([...answers.keys()].sort()).toEqual(['clubs', 'dogs']);
    expect(answers.get('dogs')).toMatchObject({ watermark: WATERMARK, changed: false });
  });

  it('returns no answers as soon as the pass is cancelled, without waiting on a stalled read', async () => {
    const stalled = deferredMetadata();
    const controller = new AbortController();
    const pending = probeTableChanges(
      [{ name: 'dogs', table: stalled }],
      'scope-1',
      controller.signal
    );
    controller.abort();

    await expect(pending).resolves.toEqual(new Map());
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe('probeTableChanges reset epoch (MYK9-3198)', () => {
  beforeEach(() => {
    resetChangeProbeWarning();
    mocks.rpc.mockReset();
  });

  it('stamps the epoch from before the probe binds the account, whatever resets during it', async () => {
    let answer!: () => void;
    mocks.rpc.mockReturnValue({
      abortSignal: () =>
        new Promise(resolve => {
          answer = () =>
            resolve({
              data: { server_now: '2026-12-14T15:00:00.000Z', changed: { dogs: false } },
              error: null,
            });
        }),
    });
    const before = getChangeProbeEpoch();
    const pending = probeTableChanges(
      [
        {
          name: 'dogs',
          table: { getSyncMetadata: vi.fn(async () => ({ lastIncrementalSyncAt: WATERMARK })) },
        },
      ],
      'scope-1',
      new AbortController().signal
    );
    await vi.waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    // The user signs out while the probe is in flight.
    resetChangeProbeReads();
    answer();
    const answers = await pending;
    expect(answers.get('dogs')?.epoch).toBe(before);
    expect(answers.get('dogs')?.epoch).not.toBe(getChangeProbeEpoch());
  });
});
