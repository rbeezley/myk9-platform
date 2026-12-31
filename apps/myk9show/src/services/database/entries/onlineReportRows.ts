/**
 * MYK9-3693: what the report reads add to rows from the online `entries` read, so a sheet printed
 * before the show has downloaded matches one printed after. Results and money reports still refuse
 * these rows (`online_read`): they carry no results and no left-before-acceptance flag.
 */
import { logger } from '@/services/LoggingService';
import { supabase } from '../supabaseClient';
import { backfillMissingArmbands } from './armbandBackfill';
import { readAllEntryPages, type KeysetPageQuery } from './entryPagedRead';

/**
 * The absent and withdrawn verdicts, which keep a dog off the run order and score sheets and are
 * not on `public.entries`. Fails closed: without them a sheet would list a dog that is not running.
 */
async function loadNotRunningResults(showIds: string[]): Promise<Map<string, string>> {
  if (showIds.length === 0) return new Map();
  const rows = await readAllEntryPages(
    () =>
      supabase
        .from('view_authenticated_entry_results')
        .select('id, result_status')
        .in('show_id', showIds)
        .in('result_status', ['absent', 'withdrawn']) as unknown as KeysetPageQuery,
    'select_not_running'
  );
  return new Map(rows.map(row => [String(row.id), String(row.result_status)]));
}

/** The server's armbands for blank rows; this device's copy may not have the show at all. */
async function withServerArmbands<
  T extends { armband?: unknown; show_id?: unknown; dog_id?: unknown },
>(rows: T[], showIds: string[]): Promise<T[]> {
  if (showIds.length === 0 || rows.every(row => row.armband)) return rows;
  const armbands = await readAllEntryPages(
    () =>
      supabase
        .from('armbands')
        .select('id, show_id, dog_id, armband_number')
        .in('show_id', showIds) as unknown as KeysetPageQuery,
    'select_report_armbands'
  );
  const byDog = new Map(
    armbands.map(row => [`${row.show_id}:${row.dog_id}`, String(row.armband_number)])
  );
  return rows.map(row => {
    const armband = row.armband ? undefined : byDog.get(`${row.show_id}:${row.dog_id}`);
    return armband ? { ...row, armband } : row;
  });
}

/**
 * MYK9-3849: each dog's alert, for the UKC score sheet. Fails soft (a database without migration
 * 20261231031700 answers 42703): the sheet's line is then left to be written by hand.
 */
async function loadDogAlerts(dogIds: string[]): Promise<Map<string, string>> {
  const alerts = new Map<string, string>();
  for (let start = 0; start < dogIds.length; start += 100) {
    const { data, error } = await supabase
      .from('dogs')
      .select('id, alert_behavior')
      .in('id', dogIds.slice(start, start + 100));
    if (error) {
      logger.warn(`[entries] could not read dog alerts for an online report: ${error.message}`);
      break;
    }
    for (const dog of data ?? []) {
      if (dog.alert_behavior) alerts.set(dog.id, dog.alert_behavior);
    }
  }
  return alerts;
}

/** Marks and completes a report's online read. */
export async function asOnlineReportRead<
  R extends {
    data: Array<{ id?: unknown; show_id?: unknown; dog_id?: unknown; armband?: unknown }> | null;
  },
>(read: Promise<R>): Promise<R> {
  const result = await read;
  if (!result.data || result.data.length === 0) return result;
  const showIds = [
    ...new Set(
      result.data.map(row => row.show_id).filter((id): id is string => typeof id === 'string')
    ),
  ];
  const dogIds = [
    ...new Set(
      result.data.map(row => row.dog_id).filter((id): id is string => typeof id === 'string')
    ),
  ];
  const [rows, notRunning, alerts] = await Promise.all([
    // The device's copy first, as every other read does, then the server for what it lacks.
    backfillMissingArmbands(result.data).then(filled => withServerArmbands(filled, showIds)),
    loadNotRunningResults(showIds),
    loadDogAlerts(dogIds),
  ]);
  return {
    ...result,
    data: rows.map(row => {
      const resultStatus = notRunning.get(String(row.id));
      const alert = alerts.get(String(row.dog_id));
      return {
        ...row,
        ...(alert ? { dog_alert_behavior: alert } : {}),
        ...(resultStatus ? { result_status: resultStatus } : {}),
        online_read: true,
      };
    }),
  };
}
