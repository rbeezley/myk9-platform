import { beforeEach, describe, expect, it } from 'vitest';
import { planDeltaReadFrom, resetChangeProbeReads } from '@myk9/replication';
import { notifyAccountBoundary } from '@/lib/accountBoundary';
import { CHANGE_PROBE_READS_STORAGE_KEY } from './changeProbe';

const BUFFER = 60_000;
const W = 10_000_000;
const plan = () =>
  planDeltaReadFrom({
    readKey: 'dogs|scope',
    probe: { watermark: W, changed: false, serverNow: W + BUFFER, account: 'user-a' },
    watermark: W,
    forceFullSync: false,
    bufferMs: BUFFER,
  });

describe('change probe read record in localStorage (MYK9-3198)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetChangeProbeReads();
  });

  it('saves a completed read under the versioned key, in server time only', async () => {
    (await plan()).recordCompleted();
    expect(JSON.parse(localStorage.getItem(CHANGE_PROBE_READS_STORAGE_KEY) ?? 'null')).toEqual({
      'dogs|scope|user-a': { watermark: W, serverReadAt: W + BUFFER },
    });
  });

  it('forgets every saved read when the signed-in account changes', async () => {
    (await plan()).recordCompleted();
    notifyAccountBoundary();
    expect(JSON.parse(localStorage.getItem(CHANGE_PROBE_READS_STORAGE_KEY) ?? 'null')).toEqual({});
    expect((await plan()).skip).toBe(false);
  });

  it('treats a saved record from an earlier page load as a settled read', async () => {
    localStorage.setItem(
      CHANGE_PROBE_READS_STORAGE_KEY,
      JSON.stringify({ 'dogs|scope|user-a': { watermark: W, serverReadAt: W + BUFFER } })
    );
    // A new page load: the engine's memory is empty and hydrates from storage on first use.
    resetChangeProbeReads();
    localStorage.setItem(
      CHANGE_PROBE_READS_STORAGE_KEY,
      JSON.stringify({ 'dogs|scope|user-a': { watermark: W, serverReadAt: W + BUFFER } })
    );
    expect((await plan()).skip).toBe(true);
  });
});
