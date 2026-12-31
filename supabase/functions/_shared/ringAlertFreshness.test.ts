// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import {
  fetchFirstScoreSavedAt,
  fetchRingMarkSavedAt,
  isStaleRingAlert,
  RING_ALERT_MAX_AGE_MS,
} from './ringAlertFreshness.ts';

const NOW = Date.parse('2027-03-13T15:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

/** Records the query chain and answers it with one row. */
function fakeSupabase(data: unknown, error: { message: string } | null = null) {
  const calls: unknown[][] = [];
  const query: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'is', 'not', 'or', 'order', 'limit']) {
    query[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return query;
    };
  }
  query.maybeSingle = () => Promise.resolve({ data, error });
  const client = {
    from: (table: string) => {
      calls.push(['from', table]);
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

describe('fetchFirstScoreSavedAt', () => {
  // A pulled or withdrawn dog's old score did not start the class, so it must not age it.
  it('reads the earliest score among the dogs that count toward the class start', async () => {
    const { client, calls } = fakeSupabase({ scoring_completed_at: ago(5000) });

    await expect(fetchFirstScoreSavedAt(client, 'class-1')).resolves.toBe(ago(5000));
    expect(calls).toEqual([
      ['from', 'entries'],
      ['select', 'scoring_completed_at'],
      ['eq', 'class_id', 'class-1'],
      ['is', 'deleted_at', null],
      ['not', 'scoring_completed_at', 'is', null],
      [
        'not',
        'entry_status',
        'in',
        '("scratched","withdrawn","moved","not_accepted","absent","pending-payment","promotion-expired","waitlisted")',
      ],
      ['or', 'check_in_status.is.null,check_in_status.neq.pulled'],
      ['order', 'scoring_completed_at', { ascending: true }],
      ['limit', 1],
    ]);
  });

  it('answers null, so the alert still goes, when nothing is scored or the read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(fetchFirstScoreSavedAt(fakeSupabase(null).client, 'c')).resolves.toBeNull();
    await expect(
      fetchFirstScoreSavedAt(fakeSupabase(null, { message: 'down' }).client, 'c')
    ).resolves.toBeNull();
  });
});
