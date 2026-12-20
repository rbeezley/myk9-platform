import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, flags } = vi.hoisted(() => ({
  rpc: vi.fn(),
  flags: { classBundle: true },
}));

vi.mock('./supabaseBackground', () => ({ supabase: { rpc } }));
vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'user-1',
}));

import { bundledColdCount, bundledFullRows, usableLookups } from './classBundle';
import { invalidateClassEnrichment } from './classEnrichmentCache';

const cold = { getSyncMetadata: vi.fn(async () => null) };
const unscoped = { scope: { value: undefined } };
const full = { ...unscoped, forceFullSync: true, since: 0 };

const lookups = { show_ids: ['s1'], trials: [] };

beforeEach(() => {
  vi.useFakeTimers();
  rpc.mockReset();
  flags.classBundle = true;
  cold.getSyncMetadata.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('bundledColdCount', () => {
  it('answers both counts with one call when both passes meet', async () => {
    rpc.mockResolvedValue({
      data: { bundle_version: 1, counts: { trials: 3, classes: 7 } },
      error: null,
    });
    const trials = bundledColdCount('trials', cold, unscoped, new Set(['show-b', 'show-a']));
    await vi.advanceTimersByTimeAsync(0);
    const classes = bundledColdCount('classes', cold, unscoped, new Set(['trial-x']));

    await expect(trials).resolves.toBe(3);
    await expect(classes).resolves.toBe(7);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('replication_class_bundle', {
      p_mode: 'counts',
      p_excluded_show_ids: ['show-a', 'show-b'],
      p_excluded_trial_ids: ['trial-x'],
    });
  });

  it('answers null without a call when the partner does not come in time', async () => {
    const trials = bundledColdCount('trials', cold, unscoped, undefined);
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(trials).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['an error', { data: null, error: { message: 'boom' } }],
    ['an unknown version', { data: { bundle_version: 2, counts: { trials: 1, classes: 1 } } }],
    ['a malformed answer', { data: { bundle_version: 1, counts: { trials: 1 } }, error: null }],
  ])('answers null to both on %s', async (_label, answer) => {
    rpc.mockResolvedValue(answer);
    const trials = bundledColdCount('trials', cold, unscoped, undefined);
    await vi.advanceTimersByTimeAsync(0);
    const classes = bundledColdCount('classes', cold, unscoped, undefined);
    await expect(trials).resolves.toBeNull();
    await expect(classes).resolves.toBeNull();
  });

  it('answers null to both when the call rejects', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    const trials = bundledColdCount('trials', cold, unscoped, undefined);
    await vi.advanceTimersByTimeAsync(0);
    const classes = bundledColdCount('classes', cold, unscoped, undefined);
    await expect(trials).resolves.toBeNull();
    await expect(classes).resolves.toBeNull();
  });

  it('stays out of the way when the flag is off, the pass is scoped, or the replica is warm', async () => {
    flags.classBundle = false;
    await expect(bundledColdCount('trials', cold, unscoped, undefined)).resolves.toBeNull();
    flags.classBundle = true;
    await expect(
      bundledColdCount('trials', cold, { scope: { value: 'show-1' } }, undefined)
    ).resolves.toBeNull();
    cold.getSyncMetadata.mockResolvedValue({ lastFullSyncAt: 123 } as never);
    await expect(bundledColdCount('trials', cold, unscoped, undefined)).resolves.toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('releases the waiting pass when its signal aborts', async () => {
    const abort = new AbortController();
    const trials = bundledColdCount(
      'trials',
      cold,
      { ...unscoped, signal: abort.signal },
      undefined
    );
    await vi.advanceTimersByTimeAsync(0);
    abort.abort();
    await expect(trials).resolves.toBeNull();
    // A later classes pass starts a new meeting instead of joining the aborted one.
    const classes = bundledColdCount('classes', cold, unscoped, undefined);
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(classes).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('does not pair a side with itself', async () => {
    const first = bundledColdCount('trials', cold, unscoped, undefined);
    await vi.advanceTimersByTimeAsync(0);
    const second = bundledColdCount('trials', cold, unscoped, undefined);
    await expect(first).resolves.toBeNull();
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(second).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('bundledFullRows', () => {
  it('returns trials rows to trials and class rows plus lookups to classes', async () => {
    rpc.mockResolvedValue({
      data: { bundle_version: 1, trials: [{ id: 't1' }], classes: [{ id: 'c1' }], lookups },
      error: null,
    });
    const trials = bundledFullRows('trials', cold, full, undefined);
    const classes = bundledFullRows('classes', cold, full, undefined);

    await expect(trials).resolves.toMatchObject({ rows: [{ id: 't1' }], lookups: undefined });
    await expect(classes).resolves.toMatchObject({ rows: [{ id: 'c1' }], lookups });
    expect(rpc).toHaveBeenCalledWith('replication_class_bundle', {
      p_mode: 'rows',
      p_excluded_show_ids: [],
      p_excluded_trial_ids: [],
    });
  });

  it('answers null to both when the server says the bundle is too large', async () => {
    rpc.mockResolvedValue({ data: { bundle_version: 1, too_large: true }, error: null });
    const trials = bundledFullRows('trials', cold, full, undefined);
    const classes = bundledFullRows('classes', cold, full, undefined);
    await expect(trials).resolves.toBeNull();
    await expect(classes).resolves.toBeNull();
  });

  it.each([
    ['a scoped pass', { ...full, scope: { value: 'trial-1' } }],
    ['a delta pass', { ...full, forceFullSync: false }],
    ['a pass with a since', { ...full, since: 5 }],
  ])('stays out of the way for %s', async (_label, fetch) => {
    await expect(bundledFullRows('trials', cold, fetch, undefined)).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('keeps a warm replica out of the barrier (self-healing, refresh, backfill)', async () => {
    const warm = { getSyncMetadata: vi.fn(async () => ({ lastFullSyncAt: 1 })) };
    await expect(bundledFullRows('trials', warm, full, undefined)).resolves.toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a pass cancelled after pairing answers null and its partner still gets the bundle', async () => {
    let answer!: (value: unknown) => void;
    rpc.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const abort = new AbortController();
    const trials = bundledFullRows('trials', cold, full, undefined);
    const classes = bundledFullRows('classes', cold, { ...full, signal: abort.signal }, undefined);
    await vi.advanceTimersByTimeAsync(0);
    abort.abort();
    await expect(classes).resolves.toBeNull();
    answer({
      data: { bundle_version: 1, trials: [{ id: 't1' }], classes: [], lookups },
      error: null,
    });
    await expect(trials).resolves.toMatchObject({ rows: [{ id: 't1' }] });
  });

  it('the first pass cancelled after pairing does not release its partner', async () => {
    let answer!: (value: unknown) => void;
    rpc.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const abort = new AbortController();
    const trials = bundledFullRows('trials', cold, { ...full, signal: abort.signal }, undefined);
    await vi.advanceTimersByTimeAsync(0);
    const classes = bundledFullRows('classes', cold, full, undefined);
    await vi.advanceTimersByTimeAsync(0);
    abort.abort();
    await expect(trials).resolves.toBeNull();
    answer({
      data: { bundle_version: 1, trials: [], classes: [{ id: 'c1' }], lookups },
      error: null,
    });
    await expect(classes).resolves.toMatchObject({ rows: [{ id: 'c1' }], lookups });
  });
});

describe('usableLookups', () => {
  async function bundledClasses() {
    rpc.mockResolvedValue({
      data: { bundle_version: 1, trials: [], classes: [{ id: 'c1' }], lookups },
      error: null,
    });
    void bundledFullRows('trials', cold, full, undefined);
    return bundledFullRows('classes', cold, full, undefined);
  }

  it('hands back the lookups when nothing changed since they were read', async () => {
    const bundled = await bundledClasses();
    expect(usableLookups(bundled, true)).toBe(lookups);
    expect(usableLookups(bundled, false)).toBeUndefined();
    expect(usableLookups(null, true)).toBeUndefined();
  });

  it('drops them after an invalidation (a role or account boundary) while they were in flight', async () => {
    const bundled = await bundledClasses();
    invalidateClassEnrichment();
    expect(usableLookups(bundled, true)).toBeUndefined();
  });
});
