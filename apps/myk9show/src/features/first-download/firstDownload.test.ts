import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const metadata = vi.hoisted(() => vi.fn());

vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { getSyncMetadataOrThrow: metadata },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { getSyncMetadataOrThrow: metadata },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { getSyncMetadataOrThrow: metadata },
}));
vi.mock('@/services/replication/ReplicatedClubsTable', () => ({
  replicatedClubsTable: { getSyncMetadataOrThrow: metadata },
}));

import {
  BATCH_GAP_MS,
  FIRST_DOWNLOAD_OFF_KEY,
  expediteFirstDownload,
  finishFirstDownload,
  isFirstDownload,
  resetFirstDownload,
  runInBatches,
  waitBeforeFirstDownload,
  START_JITTER_MS,
} from './firstDownload';

const items = ['shows', 'trials', 'entries', 'armbands', 'a_new_table'].map(name => ({ name }));

describe('first download (MYK9-3354)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetFirstDownload();
    metadata.mockReset().mockResolvedValue(null);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is a first download only when nothing was ever saved', async () => {
    await expect(isFirstDownload()).resolves.toBe(true);

    resetFirstDownload();
    metadata.mockResolvedValue({ lastIncrementalSyncAt: 5 });
    await expect(isFirstDownload()).resolves.toBe(false);
  });

  it('never covers or paces a device whose saved copy cannot be read', async () => {
    metadata.mockRejectedValue(new Error('IndexedDB timeout'));
    await expect(isFirstDownload()).resolves.toBe(false);
  });

  it('is off for a browser test run', async () => {
    window.localStorage.setItem(FIRST_DOWNLOAD_OFF_KEY, '1');
    await expect(isFirstDownload()).resolves.toBe(false);
  });

  it('answers once, then stops pacing after the first pass', async () => {
    await isFirstDownload();
    metadata.mockResolvedValue({ lastIncrementalSyncAt: 5 });
    await expect(isFirstDownload()).resolves.toBe(true);
    finishFirstDownload();
    await expect(isFirstDownload()).resolves.toBe(false);
  });

  it('starts each batch a gap after the one before, unknown tables last', async () => {
    vi.useFakeTimers();
    const started: string[] = [];
    const run = runInBatches(
      items,
      async item => {
        started.push(item.name);
        return item.name;
      },
      new AbortController().signal
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(['shows', 'trials']);
    await vi.advanceTimersByTimeAsync(BATCH_GAP_MS - 1);
    expect(started).toEqual(['shows', 'trials']);
    await vi.advanceTimersByTimeAsync(1);
    expect(started).toEqual(['shows', 'trials', 'entries']);
    await vi.advanceTimersByTimeAsync(BATCH_GAP_MS);

    await expect(run).resolves.toEqual(items.map(item => item.name));
  });

  it('waits for nothing once the person asks to open', async () => {
    vi.useFakeTimers();
    const started: string[] = [];
    // The first batch never finishes.
    void runInBatches(
      items,
      item => {
        started.push(item.name);
        return new Promise<void>(() => {});
      },
      new AbortController().signal
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toHaveLength(2);

    expediteFirstDownload();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toHaveLength(items.length);
  });

  it('holds the start for this device share, and lets an abort go at once', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const controller = new AbortController();
    let released = false;
    void waitBeforeFirstDownload(controller.signal).then(() => (released = true));
    await vi.advanceTimersByTimeAsync(START_JITTER_MS / 2 - 1);
    expect(released).toBe(false);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(released).toBe(true);
    vi.mocked(Math.random).mockRestore();
  });
});
