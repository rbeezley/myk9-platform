import { features } from '@/config/features';
import { createConcurrencyLimiter } from '../../providers/createConcurrencyLimiter';
import type { ReaderContext } from './loadVirtualUserContext';
import { enrichClassRows, type EnrichableClassRow } from './loadVirtualUserEnrichment';
import { createClassBundlePass, type ClassBundlePass } from './loadVirtualUserClassBundle';

/**
 * One table's share of the app's 60 s replication pass, as a virtual reader issues it.
 *
 * `ReplicationSyncProvider` runs an UNSCOPED pass: `App.tsx` passes no
 * `syncScopeId`, so no table below filters by trial, owner or show, and RLS alone
 * decides what a role receives. That makes an exhibitor's and a secretary's pass
 * the same set of requests. Three tables issue nothing on that pass and are
 * deliberately absent: `entries` and `paperwork_prints` return early without a
 * show scope (the entries view is read by the per-show at-show sync, not by the
 * poll), and `people` has a no-op `sync`.
 *
 * Each function mirrors one `Replicated*Table.sync` adapter: the count the engine
 * takes before a fetch (`getRemoteRowCount`), the delta, and the table's follow-up
 * reads. `loadVirtualUser.fidelity.test.ts` runs the real tables and asserts the
 * requests are identical. The pass's one change probe (MYK9-3017) is in
 * `loadVirtualUserChangeProbe.ts`.
 */

/** `REPLICATION_INCREMENTAL_BUFFER_MS` and `..._HIGH_CHURN` in packages/replication. */
export const INCREMENTAL_BUFFER_MS = 60_000;
export const INCREMENTAL_BUFFER_MS_HIGH_CHURN = 30_000;

/** PostgREST `max_rows`: one page of every keyset read. */
export const KEYSET_PAGE_SIZE = 1000;
const ID_SCAN_MAX_PAGES = 100;

const CLASS_JUDGE_EMBED =
  'judge_assignments!judge_assignments_class_id_fkey(id, person_id, status)';

const DOG_REGISTRATION_SELECT =
  'id, dog_id, organization, registration_number, registration_date, verified, created_at, updated_at, registered_name, breed, variety, status, application_number, submission_date, certificate, is_primary, version';

const JUDGE_ASSIGNMENT_SELECT = `id, person_id, show_id, trial_id, class_id, status,
               invited_at, confirmed_at, created_at, updated_at,
               day_capacity_override, version,
               classes (
               name, element, level, status, start_time, revised_expected_start, ring, checked_in_count, scored_count,
               total_entries_count, trial_id,
               trials ( date, timezone, show_id )
             )`;

type TimestampedRow = { id?: string; updated_at?: string };
type AssignmentShowRow = {
  show_id?: string | null;
  classes?: { trials?: { show_id?: string | null } | null } | null;
};

/**
 * A filter applied to a PostgREST builder. Builders are chained generics keyed by
 * the table's generated types, which a dynamic table name cannot satisfy.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Narrow = (query: any) => any;

const COUNT = { count: 'exact', head: true } as const;

/** `select('id', head)` against `table`; the server's count, or null when it failed. A failed count never fails a sync. */
async function takeCount(
  ctx: ReaderContext,
  table: string,
  narrow: Narrow = q => q
): Promise<number | null> {
  const out = await ctx.request(`${table} (count)`, () =>
    narrow(ctx.client.from(table).select('id', COUNT)).abortSignal(ctx.signal)
  );
  return out.ok ? out.count : null;
}

/**
 * A table the engine counts: HEAD only when the cadence says so, then the delta,
 * then the cadence is told how it went, and only if the delta succeeded.
 */
async function countedDelta<T>(
  ctx: ReaderContext,
  table: string,
  narrow: Narrow,
  readDeltaRows: () => Promise<T[] | null>,
  /** MYK9-3244: a cold pass's class bundle; each stage it cannot answer reads per table. */
  bundled?: { count(): Promise<number | null>; rows(): Promise<T[] | null> }
): Promise<T[] | null> {
  const gate = ctx.countGate(table);
  const remoteCount = gate.count
    ? ((await bundled?.count()) ?? (await takeCount(ctx, table, narrow)))
    : null;
  const fromBundle = (await bundled?.rows()) ?? null;
  if (fromBundle) {
    // A cold pass sends no change probe, so only the watermark and the tally follow the rows.
    ctx.advance(table, fromBundle as { updated_at?: string }[]);
    ctx.tally(fromBundle.length);
  }
  const rows = fromBundle ?? (await readDeltaRows());
  if (rows) gate.record(remoteCount !== null, rows.length, remoteCount ?? undefined);
  return rows;
}

/**
 * Keyset-paged delta on (updated_at, id), as the keyset pager (MYK9-2252) and the
 * judge_assignments and dog_registrations readers do.
 */
async function readKeysetDelta<T extends TimestampedRow>(
  ctx: ReaderContext,
  table: string,
  select: string,
  bufferMs: number = INCREMENTAL_BUFFER_MS,
  narrow: Narrow = q => q
): Promise<T[] | null> {
  // MYK9-3017: the pass's change probe may say this read is not needed; the sync then goes on
  // with no rows, as the engine's does.
  const plan = ctx.deltaPlan(table, bufferMs);
  if (plan.skip) return [];
  const rows: T[] = [];
  let cursor: { updatedAt: string; id: string } | undefined;
  let previousPageLength = 0;
  for (;;) {
    const page = await ctx.request<T>(table, () => {
      const query = narrow(ctx.client.from(table).select(select));
      return (
        cursor
          ? query.or(
              `updated_at.gt.${cursor.updatedAt},and(updated_at.eq.${cursor.updatedAt},id.gt.${cursor.id})`
            )
          : query.gt('updated_at', ctx.sinceIso(table, bufferMs))
      )
        .order('updated_at', { ascending: true })
        .order('id', { ascending: true })
        .range(0, KEYSET_PAGE_SIZE - 1)
        .abortSignal(ctx.signal);
    });
    if (!page.ok) return null;
    // Only an empty page ends the read, as the app's pagers do (MYK9-2252); a page
    // ending on the row the cursor already sits on is a server ignoring it: stop.
    const last = page.rows.at(-1);
    if (!last?.updated_at || !last.id) break;
    if (String(last.updated_at) === cursor?.updatedAt && String(last.id) === cursor.id) break;
    rows.push(...page.rows);
    // A page shorter than a limit this device has seen ends the read (MYK9-3019).
    if (ctx.pageEndsRead(previousPageLength, page.rows.length, KEYSET_PAGE_SIZE)) break;
    previousPageLength = page.rows.length;
    cursor = { updatedAt: String(last.updated_at), id: String(last.id) };
  }
  ctx.advance(table, rows);
  ctx.tally(rows.length);
  plan.record();
  return rows;
}

/**
 * Every visible id, keyset-paged on id, as the dogs and registrations id scans
 * read. True when the scan completed (an empty page); a failed page or the page
 * cap leaves it incomplete, and the app then leaves its cadence debt owed.
 */
async function scanIds(
  ctx: ReaderContext,
  table: string,
  narrow: Narrow = q => q
): Promise<boolean> {
  let lastId: string | undefined;
  let previousLength = 0;
  for (let page = 0; page < ID_SCAN_MAX_PAGES; page++) {
    const out = await ctx.request<{ id: string }>(`${table} (id scan)`, () => {
      let query = narrow(ctx.client.from(table).select('id'));
      if (lastId !== undefined) query = query.gt('id', lastId);
      return query.order('id', { ascending: true }).limit(KEYSET_PAGE_SIZE).abortSignal(ctx.signal);
    });
    if (!out.ok) return false;
    // Only an empty page completes the scan (MYK9-2252).
    if (out.rows.length === 0) return true;
    if (previousLength > 0) ctx.observeFollowedPage(previousLength, KEYSET_PAGE_SIZE);
    previousLength = out.rows.length;
    lastId = String(out.rows[out.rows.length - 1].id);
  }
  return false;
}

/** The id scan when the app's cadence says it is due (MYK9-1302), stamped only on completion. */
async function scanIdsWhenDue(ctx: ReaderContext, table: string, narrow?: Narrow): Promise<void> {
  const gate = ctx.idScanGate(table);
  if (!gate.scan) return;
  if (await scanIds(ctx, table, narrow)) gate.record();
}

const live: Narrow = query => query.is('deleted_at', null);

async function syncShows(ctx: ReaderContext): Promise<void> {
  await countedDelta(ctx, 'shows', live, () =>
    readKeysetDelta(ctx, 'shows', '*, club:clubs(is_demo)', INCREMENTAL_BUFFER_MS, live)
  );
}

async function syncTrials(ctx: ReaderContext, bundle?: ClassBundlePass): Promise<void> {
  await countedDelta(
    ctx,
    'trials',
    live,
    () => readKeysetDelta(ctx, 'trials', '*'),
    bundle && { count: () => bundle.count('trials'), rows: () => bundle.rows('trials') }
  );
}

async function syncClasses(ctx: ReaderContext, bundle?: ClassBundlePass): Promise<void> {
  let fromBundle = false;
  const rows = await countedDelta(
    ctx,
    'classes',
    q => q,
    () =>
      readKeysetDelta<TimestampedRow & EnrichableClassRow>(
        ctx,
        'classes',
        `${ctx.classColumnSelect}, ${CLASS_JUDGE_EMBED}`,
        INCREMENTAL_BUFFER_MS_HIGH_CHURN
      ),
    bundle && {
      count: () => bundle.count('classes'),
      rows: async () => {
        const bundled = (await bundle.rows('classes')) as
          (TimestampedRow & EnrichableClassRow)[] | null;
        fromBundle = bundled !== null;
        return bundled;
      },
    }
  );
  if (!rows || rows.length === 0) return;
  if (fromBundle && bundle) await bundle.enrich(rows);
  else await enrichClassRows(ctx, rows);
}

async function syncDogs(ctx: ReaderContext): Promise<void> {
  // Keyset-paged to completion, as fetchChangedDogs reads (MYK9-1321). Staff
  // carry no owner scope.
  const rows = await readKeysetDelta(ctx, 'dogs', '*');
  // Tombstones are invisible to the delta (RLS hides soft-deleted dogs), so the
  // app re-reads every live id after a good download, when the id-scan cadence
  // says so. Staff see every dog.
  if (rows) await scanIdsWhenDue(ctx, 'dogs', live);
}

async function syncDogRegistrations(ctx: ReaderContext): Promise<void> {
  const rows = await countedDelta(
    ctx,
    'dog_registrations',
    q => q,
    () => readKeysetDelta(ctx, 'dog_registrations', DOG_REGISTRATION_SELECT)
  );
  // The id pass also fetches ids this device lacks; a warm replica lacks none.
  if (rows) await scanIdsWhenDue(ctx, 'dog_registrations');
}

async function syncClubs(ctx: ReaderContext): Promise<void> {
  const rows = await readKeysetDelta(ctx, 'clubs', '*', INCREMENTAL_BUFFER_MS, live);
  if (!rows) return;
  // reconcileVisibility, when the id-scan cadence says it is due: a count, then the
  // ids keyset-paged until an empty page; a set short of the count is partial.
  const gate = ctx.idScanGate('clubs');
  if (!gate.scan) return;
  const out = await ctx.request('clubs (count)', () =>
    live(ctx.client.from('clubs').select('id', COUNT)).abortSignal(ctx.signal)
  );
  if (!out.ok || out.count === null) return;
  let seen = 0;
  let previousLength = 0;
  let lastId: string | undefined;
  for (let page = 0; page < ID_SCAN_MAX_PAGES; page++) {
    const ids = await ctx.request<{ id: string }>('clubs (id scan)', () => {
      let query = live(ctx.client.from('clubs').select('id'));
      if (lastId !== undefined) query = query.gt('id', lastId);
      return query.order('id', { ascending: true }).limit(KEYSET_PAGE_SIZE).abortSignal(ctx.signal);
    });
    if (!ids.ok) return;
    if (ids.rows.length === 0) {
      if (seen >= out.count) gate.record();
      return;
    }
    if (previousLength > 0) ctx.observeFollowedPage(previousLength, KEYSET_PAGE_SIZE);
    previousLength = ids.rows.length;
    seen += ids.rows.length;
    lastId = String(ids.rows[ids.rows.length - 1].id);
  }
}

async function syncJudgeAssignments(ctx: ReaderContext): Promise<void> {
  const rows = await countedDelta(
    ctx,
    'judge_assignments',
    q => q,
    () =>
      readKeysetDelta<TimestampedRow & AssignmentShowRow>(
        ctx,
        'judge_assignments',
        JUDGE_ASSIGNMENT_SELECT
      )
  );
  // MYK9-1360: a remote judge change must reach the class judge names before the TTL; the
  // overlap's re-returned row is not one (MYK9-3028).
  if (rows) ctx.enrichmentCache.noteAssignments(rows);
}

/**
 * Armbands (MYK9-1300): a cold reader, or one holding no armband, takes the full
 * read of assigned rows the engine forces for an empty replica; a warm reader
 * reads the keyset delta, released rows included. Both are keyset-paged, and a
 * multi-page full read lifts the watermark from its first page only. The
 * count-mismatch and 24 h full-sync branches are not modelled.
 */
/** `attendedIdList`'s empty-list stand-in: matches no row, so "no shows" is still a filter. */
const NO_SHOW_ID = '00000000-0000-0000-0000-000000000000';

async function syncArmbands(ctx: ReaderContext): Promise<void> {
  // MYK9-3018: an exhibitor-only device asks for the shows it attends; staff ask for every show.
  const ids = ctx.attendedShowIds;
  const attended: Narrow = query =>
    ids ? query.in('show_id', ids.length > 0 ? [...ids] : [NO_SHOW_ID]) : query;
  const assigned: Narrow = query => attended(query).eq('is_available', false);
  // Cold = no watermark yet. armbands.updated_at is NOT NULL, so a read that
  // returned rows always moves it; only an empty read leaves the reader cold.
  // The app keeps the assigned-only read while the watermark is zero, even when
  // the engine no longer forces a full sync for a known-empty replica (MYK9-3037).
  // Not modelled: a warm reader whose every armband is later released, which the
  // app (holding no rows again) would also read in full.
  const cold = ctx.sinceIso('armbands', 0) === new Date(0).toISOString();
  await countedDelta(ctx, 'armbands', assigned, async () => {
    if (!cold) return readKeysetDelta(ctx, 'armbands', '*', INCREMENTAL_BUFFER_MS, attended);
    const rows: TimestampedRow[] = [];
    let firstPage: TimestampedRow[] = [];
    let cursor: { updatedAt: string; id: string } | undefined;
    let previousPageLength = 0;
    for (;;) {
      const page = await ctx.request<TimestampedRow>('armbands', () => {
        const query = assigned(ctx.client.from('armbands').select('*'));
        return (
          cursor
            ? query.or(
                `updated_at.gt.${cursor.updatedAt},and(updated_at.eq.${cursor.updatedAt},id.gt.${cursor.id})`
              )
            : query
        )
          .order('updated_at', { ascending: true })
          .order('id', { ascending: true })
          .range(0, KEYSET_PAGE_SIZE - 1)
          .abortSignal(ctx.signal);
      });
      // A failed page fails the pass with nothing applied, as the engine's throw
      // does, so the next pass is cold again.
      if (!page.ok) return null;
      const last = page.rows.at(-1);
      if (!last?.updated_at || !last.id) break;
      if (String(last.updated_at) === cursor?.updatedAt && String(last.id) === cursor.id) break;
      if (!cursor) firstPage = page.rows;
      rows.push(...page.rows);
      if (ctx.pageEndsRead(previousPageLength, page.rows.length, KEYSET_PAGE_SIZE)) break;
      previousPageLength = page.rows.length;
      cursor = { updatedAt: String(last.updated_at), id: String(last.id) };
    }
    ctx.advance('armbands', firstPage);
    ctx.tally(rows.length);
    return rows;
  });
}

async function syncWaitlistEntries(ctx: ReaderContext): Promise<void> {
  await countedDelta(
    ctx,
    'waitlist_entries',
    q => q,
    () => readKeysetDelta(ctx, 'waitlist_entries', '*')
  );
}

/** The tables the poll reads, in the provider's order. The provider runs them concurrently. */
export const READER_TABLE_PASSES: readonly {
  readonly table: string;
  readonly run: (ctx: ReaderContext, bundle?: ClassBundlePass) => Promise<void>;
}[] = [
  { table: 'shows', run: syncShows },
  { table: 'trials', run: syncTrials },
  { table: 'classes', run: syncClasses },
  { table: 'dogs', run: syncDogs },
  { table: 'dog_registrations', run: syncDogRegistrations },
  { table: 'clubs', run: syncClubs },
  { table: 'judge_assignments', run: syncJudgeAssignments },
  { table: 'armbands', run: syncArmbands },
  { table: 'waitlist_entries', run: syncWaitlistEntries },
];

/**
 * With `features.replicationSkipPastShows` on, the trials and classes passes share one lookup
 * of the completed shows to leave out (`pastShowsFilter.ts`, MYK9-2933). The app asks once per
 * pass, so the reader does too; `MAX_PAST_SHOW_IDS` + 1 rows tell it the list is too long.
 * Staff load tests have no completed shows, so no per-trial follow-up read happens.
 */
const PAST_SHOW_LOOKUP_LIMIT = 151;

async function lookupCompletedShows(ctx: ReaderContext): Promise<void> {
  if (!features.replicationSkipPastShows) return;
  await ctx.request('shows (completed lookup)', () =>
    ctx.client
      .from('shows')
      .select('id')
      .eq('status', 'completed')
      .limit(PAST_SHOW_LOOKUP_LIMIT)
      .abortSignal(ctx.signal)
  );
}

/**
 * `MAX_PARALLEL_TABLE_DOWNLOADS` in `providers/ReplicationSyncProvider.tsx` (MYK9-3015), restated
 * because that module reaches the app's Supabase client; `loadVirtualUser.fidelity.test.ts` pins it.
 */
export const READER_TABLE_CONCURRENCY = 4;

/**
 * One full pass: the change probe first (MYK9-3017, the provider sends it before any table
 * starts), then the tables. A device runs at most `READER_TABLE_CONCURRENCY` table downloads at
 * once, started in table order, so a reader never fires all nine together (MYK9-3208). The
 * completed-shows lookup is the pass's own request, issued ahead of the tables.
 */
export async function runReaderPass(ctx: ReaderContext): Promise<void> {
  await ctx.probeChanges();
  const limiter = createConcurrencyLimiter(READER_TABLE_CONCURRENCY);
  // MYK9-3244: a device that has not downloaded trials and classes yet meets both passes at the
  // class bundle; each pass still holds its own download slot, as the app's two passes do.
  const bundle = ctx.classBundle?.due ? createClassBundlePass(ctx) : undefined;
  await Promise.all([
    lookupCompletedShows(ctx),
    ...READER_TABLE_PASSES.map(({ table, run }) =>
      limiter.run(() => run(ctx, table === 'trials' || table === 'classes' ? bundle : undefined))
    ),
  ]);
}
