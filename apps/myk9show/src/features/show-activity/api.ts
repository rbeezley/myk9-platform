import { createDatabaseError, supabase } from '@/services/database/supabaseClient';
import {
  ACTIVITY_KINDS,
  SHOW_ACTIVITY_LIMIT,
  type ShowActivityKind,
  type ShowActivityRow,
} from './types';

const KNOWN_KINDS = new Set<string>(ACTIVITY_KINDS);

function detailObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Online-only read of a show's activity (MYK9-1948). The server refuses anyone who cannot manage
 * the show, and a kind this build does not know is dropped rather than printed as a blank line.
 */
export async function getShowActivity(showId: string): Promise<ShowActivityRow[]> {
  const { data, error } = await supabase.rpc('show_activity_timeline', {
    p_show_id: showId,
    p_limit: SHOW_ACTIVITY_LIMIT,
  });
  if (error) throw createDatabaseError(error, 'show_activity_timeline', 'get_show_activity');
  return (data ?? [])
    .filter(row => KNOWN_KINDS.has(row.kind))
    .map(row => ({
      occurredAt: row.occurred_at,
      kind: row.kind as ShowActivityKind,
      actorName: row.actor_name,
      dogName: row.dog_name,
      className: row.class_name,
      entryId: row.entry_id,
      classId: row.class_id,
      trialId: row.trial_id,
      detail: detailObject(row.detail),
    }));
}
