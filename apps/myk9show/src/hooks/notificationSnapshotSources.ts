import { supabase } from '@/lib/supabase';
import type { NotificationWatchSet } from '@/hooks/notificationWatchSet';
import { fetchServerMark, type ReadMarks } from '@/hooks/notificationChangesRead';

// MYK9-1306: the snapshot is read over PostgREST only. The local replica is not
// read because nothing tells the monitor that a show's replica is whole and fresh
// without syncing it, and the monitor must never sync: it also mounts on account
// surfaces, which deliberately never seed show replicas.

const CLASS_SNAPSHOT_COLUMNS = `id, name, status, is_scoring_finalized, results_released_at, scores_on_paper,
         trial:trials!inner(show_id, date, timezone, show:shows(uses_device_scoring))`;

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
         awaiting_registration_number, updated_at`;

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

/**
 * MYK9-3267: the classes holding a watched entry (a dog the user owns, or a favorited armband) in
 * these shows. The monitor alerts only on classes with a watched dog, so it reads only those, not
 * every class of the show.
 */
export async function fetchWatchedClassIds(
  showIds: string[],
  watch: NotificationWatchSet,
  /** Only look inside these classes: asks whether a class the monitor lacks now holds a watched dog. */
  withinClassIds?: string[]
): Promise<string[]> {
  const classIds = new Set<string>();
  const collect = (rows: unknown[] | null) => {
    for (const row of rows ?? []) {
      const classId = (row as { class_id: string | null }).class_id;
      if (classId) classIds.add(classId);
    }
  };
  const reads: Array<PromiseLike<void>> = [];
  if (watch.ownedDogIds.size > 0) {
    let query = supabase
      .from('view_authenticated_entry_results')
      .select('class_id')
      .in('show_id', showIds)
      .in('dog_id', [...watch.ownedDogIds]);
    if (withinClassIds) query = query.in('class_id', withinClassIds);
    reads.push(
      query.then(({ data, error }) => {
        if (error) throw error;
        collect(data);
      })
    );
  }
  for (const showId of showIds) {
    const armbands = watch.favoriteArmbandsByShow.get(showId);
    if (!armbands || armbands.size === 0) continue;
    let query = supabase
      .from('view_authenticated_entry_results')
      .select('class_id')
      .eq('show_id', showId)
      .in('armband', [...armbands]);
    if (withinClassIds) query = query.in('class_id', withinClassIds);
    reads.push(
      query.then(({ data, error }) => {
        if (error) throw error;
        collect(data);
      })
    );
  }
  await Promise.all(reads);
  return [...classIds];
}

/** The snapshot of the classes the user watches in these shows: their rows and every entry in them. */
export async function fetchNotificationSnapshot(
  showIds: string[],
  watch: NotificationWatchSet
): Promise<{ entries: unknown[]; classes: unknown[] } & ReadMarks> {
  // MYK9-3862: the marks are asked before the rows, so nothing that moves during the read is
  // skipped later.
  const [marks, classIds] = await Promise.all([
    Promise.all(showIds.map(async showId => [showId, await fetchServerMark(showId)] as const)),
    fetchWatchedClassIds(showIds, watch),
  ]);
  const since = Object.fromEntries(marks.filter(([, mark]) => mark)) as Record<string, string>;
  if (classIds.length === 0) return { entries: [], classes: [], since };
  return { ...(await fetchClassSnapshot(classIds)), since };
}

/** MYK9-3205: the snapshot of only the named classes (their rows and every entry in them). */
export async function fetchClassSnapshot(
  classIds: string[]
): Promise<{ entries: unknown[]; classes: unknown[] } & ReadMarks> {
  const classes = await fetchClassRowsById(classIds);
  if (classes.length === 0) return { entries: [], classes };
  const found = classes.map(row => (row as { id: string }).id);
  const entries = await fetchEntryRowsByClass(found);
  const now = Date.now();
  return { entries, classes, readAt: Object.fromEntries(found.map(id => [id, now])) };
}
