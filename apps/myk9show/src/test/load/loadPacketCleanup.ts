import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_RETRY_POLICY,
  type RetryPolicy,
  withTransientRetry,
} from './loadPacketCleanupRetry';

const TRIAL_PACKET_BUCKET = 'trial-packets';

interface TrialPacketSnapshotPath {
  id: string;
  show_id: string;
  storage_path: string;
}

// One pass over the canonical show and any half-open uuid ranges (the load shows
// live in a1090000-...-0010 up to, not including, -0011; MYK9-3192), so the
// worst case stays at four API calls however many scopes there are.
export interface PacketCleanupScope {
  showIds: string[];
  ranges: { from: string; to: string }[];
}

function scopeFilter(scope: PacketCleanupScope): string {
  return [
    ...scope.showIds.map(id => `show_id.eq.${id}`),
    ...scope.ranges.map(range => `and(show_id.gte.${range.from},show_id.lt.${range.to})`),
  ].join(',');
}

function inScope(showId: string, scope: PacketCleanupScope): boolean {
  return (
    scope.showIds.includes(showId) ||
    scope.ranges.some(range => showId >= range.from && showId < range.to)
  );
}

export async function clearLoadTrialPacketSnapshots(
  client: SupabaseClient,
  scope: PacketCleanupScope,
  retry: RetryPolicy = DEFAULT_RETRY_POLICY
): Promise<{ objectsRemoved: number; rowsRemoved: number }> {
  const data = await withTransientRetry(
    'Could not read trial packet snapshots',
    () =>
      client
        .from('trial_packet_snapshots')
        .select('id, show_id, storage_path')
        .or(scopeFilter(scope)),
    retry
  );

  const rows = (data ?? []) as TrialPacketSnapshotPath[];
  const paths = [...new Set(rows.map(row => row.storage_path))];
  // Never delete a row the filter should not have returned, and every object
  // must sit under its own show's prefix.
  if (
    rows.some(
      row => !inScope(row.show_id, scope) || !row.storage_path.startsWith(`${row.show_id}/`)
    )
  ) {
    throw new Error('Trial packet cleanup refused a row outside the cleanup scope.');
  }

  // Both writes are idempotent, so a retry after a response lost in transit
  // cannot remove anything the first attempt did not already target.
  if (paths.length > 0) {
    await withTransientRetry(
      'Could not remove trial packet objects',
      () => client.storage.from(TRIAL_PACKET_BUCKET).remove(paths),
      retry
    );
  }

  if (rows.length > 0) {
    await withTransientRetry(
      'Could not remove trial packet snapshot rows',
      () =>
        client
          .from('trial_packet_snapshots')
          .delete()
          .in(
            'id',
            rows.map(row => row.id)
          ),
      retry
    );
  }

  const remaining = await withTransientRetry(
    'Could not verify trial packet cleanup',
    () => client.from('trial_packet_snapshots').select('id').or(scopeFilter(scope)),
    retry
  );
  if ((remaining ?? []).length > 0) {
    throw new Error('A trial packet snapshot appeared during cleanup.');
  }

  return { objectsRemoved: paths.length, rowsRemoved: rows.length };
}
