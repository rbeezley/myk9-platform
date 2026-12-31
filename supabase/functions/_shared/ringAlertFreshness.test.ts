// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import {
  fetchClassStartSavedAt,
  fetchRingMarkSavedAt,
  isStaleRingAlert,
  RING_ALERT_MAX_AGE_MS,
} from './ringAlertFreshness.ts';

const NOW = Date.parse('2027-03-13T15:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

/** Records each query chain; `classRow` answers the `classes` read, `data` any other. */
function fakeSupabase(
  data: unknown,
  error: { message: string } | null = null,
  classRow: unknown = null
) {
  const calls: unknown[][] = [];
  const client = {
    from: (table: string) => {
      calls.push(['from', table]);
      const query: Record<string, unknown> = {};
      for (const name of ['select', 'eq', 'is', 'not', 'order', 'limit']) {
        query[name] = (...args: unknown[]) => {
          calls.push([name, ...args]);
          return query;
        };
      }
      const row = table === 'classes' ? classRow : data;
      query.maybeSingle = () => Promise.resolve({ data: row, error });
      return query;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isStaleRingAlert', () => {
  it('lets a live save through, up to the cut-off', () => {
    expect(isStaleRingAlert(ago(0), NOW)).toBe(false);
    expect(isStaleRingAlert(ago(RING_ALERT_MAX_AGE_MS), NOW)).toBe(false);
  });

  it('holds back a save made longer ago than the cut-off', () => {
    expect(isStaleRingAlert(ago(RING_ALERT_MAX_AGE_MS + 1), NOW)).toBe(true);
    expect(isStaleRingAlert(ago(2 * 60 * 60_000), NOW)).toBe(true);
  });

  it('sends when there is no readable save time, or the device clock runs ahead', () => {
    expect(isStaleRingAlert(null, NOW)).toBe(false);
    expect(isStaleRingAlert('not a date', NOW)).toBe(false);
    expect(isStaleRingAlert(ago(-60 * 60_000), NOW)).toBe(false);
  });
});

describe('fetchRingMarkSavedAt', () => {
  it('reads when the device saved the newest in-ring mark of the entry', async () => {
    const { client, calls } = fakeSupabase({ client_saved_at: ago(1000) });

    await expect(fetchRingMarkSavedAt(client, 'entry-1')).resolves.toBe(ago(1000));
    expect(calls).toEqual([
      ['from', 'entry_score_audit'],
      ['select', 'client_saved_at'],
      ['eq', 'entry_id', 'entry-1'],
      ['eq', 'changes->check_in_status->>new', 'in-ring'],
      ['order', 'changed_at', { ascending: false }],
      ['limit', 1],
    ]);
  });

  it('answers null, so the alert still goes, when there is no row or the read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(fetchRingMarkSavedAt(fakeSupabase(null).client, 'e')).resolves.toBeNull();
    await expect(
      fetchRingMarkSavedAt(fakeSupabase(null, { message: 'down' }).client, 'e')
    ).resolves.toBeNull();
  });
});

describe('fetchClassStartSavedAt', () => {
  // The newest score, with no filter on the dog: a live start always has one saved just now.
  it('reads the newest score saved in the class', async () => {
    const { client, calls } = fakeSupabase({ scoring_completed_at: ago(5000) });

    await expect(fetchClassStartSavedAt(client, 'class-1')).resolves.toBe(ago(5000));
    expect(calls).toEqual([
      ['from', 'entries'],
      ['select', 'scoring_completed_at'],
      ['eq', 'class_id', 'class-1'],
      ['is', 'deleted_at', null],
      ['not', 'scoring_completed_at', 'is', null],
      ['order', 'scoring_completed_at', { ascending: false }],
      ['limit', 1],
    ]);
  });

  // A secretary who starts a class by hand records the device's time on the class.
  it('falls back to the start recorded on the class when nothing is scored', async () => {
    const { client, calls } = fakeSupabase(null, null, { actual_start_time: ago(9000) });

    await expect(fetchClassStartSavedAt(client, 'class-1')).resolves.toBe(ago(9000));
    expect(calls.slice(-3)).toEqual([
      ['from', 'classes'],
      ['select', 'actual_start_time'],
      ['eq', 'id', 'class-1'],
    ]);
  });

  it('answers null, so the alert still goes, when there is no time or the reads fail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(fetchClassStartSavedAt(fakeSupabase(null).client, 'c')).resolves.toBeNull();
    await expect(
      fetchClassStartSavedAt(fakeSupabase(null, { message: 'down' }).client, 'c')
    ).resolves.toBeNull();
  });
});
