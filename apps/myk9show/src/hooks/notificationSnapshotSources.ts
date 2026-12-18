import { supabase } from '@/lib/supabase';

// MYK9-1306: the snapshot is read over PostgREST only. The local replica is not
// read because nothing tells the monitor that a show's replica is whole and fresh
// without syncing it, and the monitor must never sync: it also mounts on account
// surfaces, which deliberately never seed show replicas. Classes would stay on
// PostgREST regardless, since the replica spells status `in_progress` where the
// processor compares `'In Progress'`.

const CLASS_SNAPSHOT_COLUMNS = `id, name, status, is_scoring_finalized, results_released_at, scores_on_paper,
         trial:trials!inner(show_id, date, timezone, show:shows(uses_device_scoring))`;

/** Every class of the shows, with the id of each class's trial's show. */
export async function fetchClassRows(showIds: string[]): Promise<unknown[]> {
  const { data, error } = await supabase
    .from('classes')
    .select(CLASS_SNAPSHOT_COLUMNS)
    .in('trial.show_id', showIds);
  if (error) throw error;
  return data ?? [];
}

/** MYK9-3205: just these classes, for a live signal that names them. */
export async function fetchClassRowsById(classIds: string[]): Promise<unknown[]> {
  const { data, error } = await supabase
    .from('classes')
    .select(CLASS_SNAPSHOT_COLUMNS)
    .in('id', classIds);
  if (error) throw error;
  return data ?? [];
}

const ENTRY_SNAPSHOT_COLUMNS = `id, dog_id, class_id, show_id, check_in_status, armband, is_scored, result_status,
         dog_call_name, run_order, entry_status, is_in_ring, deleted_at,
         awaiting_registration_number`;

/** Postgres "undefined column": the view predates a column this read names. */
const UNDEFINED_COLUMN = '42703';

/**
 * Every entry in the given classes, from the authenticated entry-results view.
 *
 * MYK9-2786: `is_finished` says a dog is done while its result is withheld, so another
 * exhibitor's absent dog is not counted ahead. A database the migration has not reached answers
 * 42703 for it; the read then repeats without the column (today's snapshot), never failing the
 * monitor.
 */
export async function fetchEntryRowsByClass(classIds: string[]): Promise<unknown[]> {
  const withFinished = await supabase
    .from('view_authenticated_entry_results')
    .select(`${ENTRY_SNAPSHOT_COLUMNS}, is_finished`)
    .in('class_id', classIds);
  if (!withFinished.error) return withFinished.data ?? [];
  if (withFinished.error.code !== UNDEFINED_COLUMN) throw withFinished.error;
  const { data, error } = await supabase
    .from('view_authenticated_entry_results')
    .select(ENTRY_SNAPSHOT_COLUMNS)
    .in('class_id', classIds);
  if (error) throw error;
  return data ?? [];
}

export async function fetchNotificationSnapshot(
  showIds: string[]
): Promise<{ entries: unknown[]; classes: unknown[] }> {
  const classes = await fetchClassRows(showIds);
  if (classes.length === 0) return { entries: [], classes };
  const classIds = classes.map(row => (row as { id: string }).id);
  return { entries: await fetchEntryRowsByClass(classIds), classes };
}

/** MYK9-3205: the snapshot of only the named classes (their rows and every entry in them). */
export async function fetchClassSnapshot(
  classIds: string[]
): Promise<{ entries: unknown[]; classes: unknown[] }> {
  const classes = await fetchClassRowsById(classIds);
  if (classes.length === 0) return { entries: [], classes };
  const found = classes.map(row => (row as { id: string }).id);
  return { entries: await fetchEntryRowsByClass(found), classes };
}
