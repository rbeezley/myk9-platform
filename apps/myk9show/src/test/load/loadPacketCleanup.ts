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

// The canonical show, or every show in a half-open uuid range (the load shows
// live in a1090000-...-0010 up to, not including, -0011; MYK9-3192).
export type PacketCleanupScope = string | { from: string; to: string };

// Structural, not Supabase's builder type: the same two call shapes for both.
interface ScopedFilter<T> {
  eq(column: string, value: string): T;
  gte(column: string, value: string): T;
  lt(column: string, value: string): T;
}

function applyScope<T extends ScopedFilter<T>>(query: T, scope: PacketCleanupScope): T {
  return typeof scope === 'string'
    ? query.eq('show_id', scope)
    : query.gte('show_id', scope.from).lt('show_id', scope.to);
}

export async function clearLoadTrialPacketSnapshots(
  client: SupabaseClient,
  scope: PacketCleanupScope,
  retry: RetryPolicy = DEFAULT_RETRY_POLICY
): Promise<{ objectsRemoved: number; rowsRemoved: number }> {
  const data = await withTransientRetry(
    'Could not read trial packet snapshots',
    () =>
      applyScope(client.from('trial_packet_snapshots').select('id, show_id, storage_path'), scope),
    retry
  );

  const rows = (data ?? []) as TrialPacketSnapshotPath[];
  const paths = [...new Set(rows.map(row => row.storage_path))];
  // Each object must sit under its own show's prefix, whatever the scope.
  if (rows.some(row => !row.storage_path.startsWith(`${row.show_id}/`))) {
    throw new Error('Trial packet cleanup refused a path outside its own show prefix.');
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
    () => applyScope(client.from('trial_packet_snapshots').select('id'), scope),
    retry
  );
  if ((remaining ?? []).length > 0) {
    throw new Error('A trial packet snapshot appeared during cleanup.');
  }

  return { objectsRemoved: paths.length, rowsRemoved: rows.length };
}
