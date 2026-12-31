// MYK9-3856: is a ring alert still about now?
//
// A scoring device that was offline uploads its queued writes one by one when it
// reconnects, and each fires the same database trigger a live write does. Without
// this check the exhibitors are told "You're up!" for dogs that ran hours ago.
// The age comes from the time the DEVICE saved the write. Every failure to read
// one answers "fresh": a late alert is better than losing every live one.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

/** A save older than this announces nothing. About one run at the longest search times. */
export const RING_ALERT_MAX_AGE_MS = 3 * 60_000;

/** How long the push service may hold a ring alert for a phone it cannot reach. */
export const RING_ALERT_TTL_SECONDS = 5 * 60;

export function isStaleRingAlert(savedAt: string | null | undefined, now = Date.now()): boolean {
  const saved = Date.parse(savedAt ?? '');
  return Number.isFinite(saved) && now - saved > RING_ALERT_MAX_AGE_MS;
}

/**
 * When the device saved this entry's newest in-ring mark. Every ringside write is
 * audited with that time (`ringside_update_entry`), in the write's own
 * transaction, so the row is there when the trigger's request arrives.
 */
export async function fetchRingMarkSavedAt(
  supabase: SupabaseClient,
  entryId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('entry_score_audit')
    .select('client_saved_at')
    .eq('entry_id', entryId)
    .eq('changes->check_in_status->>new', 'in-ring')
    .order('changed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error('ringAlertFreshness: in-ring save time read failed', error.message);
    return null;
  }
  return (data as { client_saved_at: string | null } | null)?.client_saved_at ?? null;
}

/**
 * When the device saved what put the class in progress: its newest score, or, for
 * a class started by hand before any score, the start recorded on the class. The
 * newest score needs no filter on the dog: a live start has one saved just now.
 */
export async function fetchClassStartSavedAt(
  supabase: SupabaseClient,
  classId: string
): Promise<string | null> {
  const score = await supabase
    .from('entries')
    .select('scoring_completed_at')
    .eq('class_id', classId)
    .is('deleted_at', null)
    .not('scoring_completed_at', 'is', null)
    .order('scoring_completed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (score.error) {
    console.error('ringAlertFreshness: newest score read failed', score.error.message);
    return null;
  }
  const scored = score.data as { scoring_completed_at: string | null } | null;
  if (scored?.scoring_completed_at) return scored.scoring_completed_at;

  const started = await supabase
    .from('classes')
    .select('actual_start_time')
    .eq('id', classId)
    .maybeSingle();
  if (started.error) {
    console.error('ringAlertFreshness: class start read failed', started.error.message);
    return null;
  }
  return (started.data as { actual_start_time: string | null } | null)?.actual_start_time ?? null;
}
