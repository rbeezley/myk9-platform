// Daily System Health check-runner. Runs the recurring, machine-checkable parts
// of the go-live runbook Phase 5 and INSERTs one row into
// public.system_health_snapshots; the /admin/health board reads the latest row.
//
// Design: openspec/changes/admin-system-health-check-runner/design.md
//
// Properties (mirroring cron-process-payouts):
// - Caller auth via x-function-secret (pg_cron / manual curl), never JWT.
// - Runs as service_role: has the INSERT grant on system_health_snapshots and
//   EXECUTE on system_health_probe(); bypasses RLS.
// - All privileged reads (cron.*, supabase_migrations.*) happen inside the
//   SECURITY DEFINER system_health_probe() — this function only shapes facts.
// - A probe failure still WRITES a `fail` snapshot (never a silent no-write) so
//   an outage surfaces on the board instead of aging quietly into staleness.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import * as Sentry from 'npm:@sentry/deno@10.62.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { runWithBestEffortCronCheckIn } from '../_shared/sentryCronCheckIn.ts';
import { createSentryCronClient } from '../_shared/sentryCronClient.ts';
import { resolveHealthCheckRun } from '../_shared/healthCheckRun.ts';
import {
  buildSnapshot,
  buildProbeFailureSnapshot,
  DEFAULT_SOURCE,
  extractConflictCounter,
  type SnapshotCheck,
} from '../_shared/systemHealthChecks.ts';
import type { HealthCheckRunMode } from '../_shared/healthCheckCadence.ts';
import { readPlatformSettingsRowCount } from '../_shared/platformSettingsChecks.ts';
import {
  LISTED_SHOWS_DEMO_FILTER,
  LISTED_SHOWS_SELECT,
  PUBLIC_LISTING_STATUSES,
  readListedShows,
} from '../_shared/strayShowChecks.ts';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { liveTrialDateToday, runRingsideConflictAlert } from '../_shared/ringsideConflictAlert.ts';
import { alertWasEmailed } from '../_shared/alertAdminCore.ts';
import {
  LIVE_CLUB_SHOW_STATUSES,
  runScaleLimitsCheck,
  type ScaleCounts,
} from '../_shared/scaleLimitsAlert.ts';
import { runOperatorPageSweep, type DuePage } from '../_shared/operatorPageSweep.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('HEALTH_CRON_SECRET')!;

if (!supabaseUrl || !supabaseServiceKey || !cronSecret) {
  throw new Error('Missing required environment variables');
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

const sentryCronClient = createSentryCronClient(Sentry, {
  dsn: Deno.env.get('SENTRY_DSN'),
  environment: Deno.env.get('SENTRY_ENVIRONMENT'),
});

// Constant-time secret check: hash both sides so the comparison cost is
// independent of how many leading bytes match (SA-002, same as the payout cron).
async function secretMatches(provided: string | null): Promise<boolean> {
  if (!provided) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(cronSecret)),
  ]);
  const av = new Uint8Array(a);
  const bv = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}

/** Previous snapshot's ringside conflict counter AND the time it was taken. The
 * timestamp is what lets the check report a rate rather than a bare delta — a
 * 24h delta of 1.4M reads as a broken counter, 992/min reads as a storm. Any
 * failure (no rows, query error, malformed checks) yields nulls = no baseline;
 * the check then records a fresh baseline instead of failing. */
async function fetchPreviousConflictBaseline(): Promise<{
  counter: number | null;
  at: string | null;
  checks: SnapshotCheck[] | null;
}> {
  try {
    const { data, error } = await supabase
      .from('system_health_snapshots')
      .select('checks, created_at')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return { counter: null, at: null, checks: null };
    const row = data as { checks?: unknown; created_at?: unknown };
    return {
      counter: extractConflictCounter(row.checks),
      at: typeof row.created_at === 'string' ? row.created_at : null,
      checks: Array.isArray(row.checks)
        ? row.checks.filter((check): check is SnapshotCheck =>
            Boolean(check && typeof check === 'object')
          )
        : null,
    };
  } catch {
    return { counter: null, at: null, checks: null };
  }
}

/** `runMode` is what makes daily-health-snapshot-watchdog able to fire at all:
 * it counts snapshots in the 07:00-08:00 UTC window that are NOT continuous, and
 * before this column every five-minute run looked exactly like the nightly one.
 * See migration 20260822180000 and QA-HEALTH-WATCHDOG-INERT-2026-08-22. */
async function insertSnapshot(row: ReturnType<typeof buildSnapshot>, runMode: HealthCheckRunMode) {
  const { error } = await supabase.from('system_health_snapshots').insert({
    source: row.source,
    overall_status: row.overall_status,
    checks: row.checks,
    run_duration_ms: row.run_duration_ms,
    run_mode: runMode,
  });
  if (error) throw new Error(`snapshot insert failed: ${error.message}`);
}

/** Every show the public listing includes, for the stray-show check (MYK9-741),
 * read only on full runs; continuous runs carry the nightly result forward.
 * `readListedShows` pages through the whole result (PostgREST caps a response
 * at 1000 rows), because a check that stopped at the first page would report
 * `ok` about shows it never saw. */
async function fetchListedShows(mode: HealthCheckRunMode): Promise<unknown> {
  if (mode !== 'full') return undefined;
  return readListedShows((from, to) =>
    supabase
      .from('shows')
      .select(LISTED_SHOWS_SELECT)
      .in('status', [...PUBLIC_LISTING_STATUSES])
      .is('deleted_at', null)
      .eq(LISTED_SHOWS_DEMO_FILTER.column, LISTED_SHOWS_DEMO_FILTER.value)
      .order('id', { ascending: true })
      .range(from, to)
  );
}

/** Rows not soft-deleted, counted the way the replicas count them. `id`, never
 * `*` (LESSONS postgrest-count-column). */
async function countLive(table: 'people' | 'dogs' | 'classes'): Promise<number> {
  const { count, error } = await supabase
    .from(table)
    .select('id', { count: 'exact', head: true })
    .is('deleted_at', null);
  if (error || count == null) throw new Error(`${table} count failed: ${error?.message ?? 'null'}`);
  return count;
}

/** Clubs with at least one non-deleted show in a public status: the set
 * `club_has_public_show()` is true for. Paged, because a response is capped. */
async function countLiveClubs(): Promise<number> {
  const clubs = new Set<string>();
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('shows')
      .select('club_id')
      .in('status', [...LIVE_CLUB_SHOW_STATUSES])
      .is('deleted_at', null)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`live clubs count failed: ${error.message}`);
    for (const row of data ?? []) if (row.club_id) clubs.add(row.club_id as string);
    if ((data ?? []).length < pageSize) return clubs.size;
  }
}

/** MYK9-2274: nightly full runs only. Never throws; a failure is logged. */
async function runScaleLimits(): Promise<void> {
  const outcome = await runScaleLimitsCheck({
    readCounts: async (): Promise<ScaleCounts | { error: string }> => {
      try {
        const [people, dogs, classes, liveClubs] = await Promise.all([
          countLive('people'),
          countLive('dogs'),
          countLive('classes'),
          countLiveClubs(),
        ]);
        return { people, dogs, classes, liveClubs };
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    },
    alertExists: async (source, dedupeKey) => {
      const { count, error } = await supabase
        .from('operator_alerts')
        .select('id', { count: 'exact', head: true })
        .eq('source', source)
        .eq('dedupe_key', dedupeKey)
        .eq('detail->>emailed', 'true');
      return error ? { error: error.message } : (count ?? 0) > 0;
    },
    raiseAlert: async (subject, html, opts) => {
      const result = await alertAdmin(subject, html, opts);
      return { emailed: alertWasEmailed(result) };
    },
    markEmailed: async (source, dedupeKey, detail) => {
      const { error } = await supabase
        .from('operator_alerts')
        .update({ detail })
        .eq('source', source)
        .eq('dedupe_key', dedupeKey);
      if (error) throw new Error(`mark emailed failed: ${error.message}`);
    },
  });
  if (outcome.status === 'error') console.error('Scale limits check failed:', outcome.message);
  else console.log('Scale limits check:', outcome.status);
}

/** MYK9-2402: retry unsent pages and send the one reminder, every run, from the due list
 * (operator_pages_due). Never throws. The call carries the push webhook secret, as the
 * insert trigger's does. */
async function runOperatorPages(): Promise<void> {
  const pushWebhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');
  if (!pushWebhookSecret) {
    console.error('Operator page sweep skipped: PUSH_WEBHOOK_SECRET is not set');
    return;
  }
  const outcome = await runOperatorPageSweep({
    listDue: async (limit, signal) => {
      const { data, error } = await supabase
        .rpc('operator_pages_due', { p_limit: limit })
        .abortSignal(signal);
      return error ? { error: error.message } : ((data ?? []) as DuePage[]);
    },
    callPageOperator: async (alertId, mode, signal) => {
      const res = await fetch(`${supabaseUrl}/functions/v1/page-operator`, {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pushWebhookSecret}`,
        },
        body: JSON.stringify({ alert_id: alertId, mode }),
      });
      // The worker's answer says whether a device accepted the reminder; a body that does
      // not parse counts as not reminded.
      if (!res.ok) {
        await res.body?.cancel();
        return { ok: false, reminded: false };
      }
      const answer = (await res.json().catch(() => null)) as { reminded?: unknown } | null;
      return { ok: true, reminded: answer?.reminded === true };
    },
    now: Date.now,
    logError: console.error,
  });
  if (outcome.retried || outcome.reminded || outcome.failedCalls || outcome.deferred) {
    console.log('Operator page sweep:', JSON.stringify(outcome));
  }
}

/** MYK9-2402: page the owner when ringside conflicts are over threshold during a live show,
 * once per show day (the owner resolves it by hand). Every run (continuous too). Never throws. */
async function runRingsideConflictPage(checks: SnapshotCheck[]): Promise<void> {
  const outcome = await runRingsideConflictAlert(checks, {
    liveShowDateToday: async () => {
      // Trials dated within a day either side of today (UTC) cover every time zone's
      // "today"; anyLiveTrialToday then settles it in each trial's own zone and status.
      // shows.status is never in_progress, so the trial is the signal.
      const day = 86_400_000;
      const now = Date.now();
      const lo = new Date(now - day).toISOString().slice(0, 10);
      const hi = new Date(now + day).toISOString().slice(0, 10);
      return liveTrialDateToday(
        (from, to) =>
          supabase
            .from('trials')
            .select('id, date, timezone, status, shows!inner(id)')
            .is('deleted_at', null)
            .gte('date', lo)
            .lte('date', hi)
            .in('status', ['upcoming', 'in_progress'])
            .is('shows.deleted_at', null)
            .not('shows.status', 'in', '(draft,cancelled,completed)')
            .order('id', { ascending: true })
            .range(from, to),
        now
      );
    },
    alertExists: async (source, dedupeKey) => {
      // Any row for this show day, resolved or not: a manual Resolve must not re-page.
      const { count, error } = await supabase
        .from('operator_alerts')
        .select('id', { count: 'exact', head: true })
        .eq('source', source)
        .eq('dedupe_key', dedupeKey);
      return error ? { error: error.message } : (count ?? 0) > 0;
    },
    raiseAlert: async (subject, html, opts) => {
      const { insertOutcome } = await alertAdmin(subject, html, opts);
      return { insertOutcome };
    },
  });
  if (outcome.status === 'error') console.error('Ringside conflict page failed:', outcome.message);
  else if (outcome.status === 'raised') {
    console.log('Ringside conflict page:', outcome.status);
  }
}

async function runHealthSnapshot(
  mode: HealthCheckRunMode,
  runToken: string | null
): Promise<Response> {
  const startedAt = Date.now();
  const previous = await fetchPreviousConflictBaseline();
  const [
    { data: facts, error: probeError },
    { data: publicSchemaAcl, error: publicSchemaAclError },
    publishedShows,
    { data: classResultsPush, error: classResultsPushError },
    platformSettingsRows,
    { data: stripeReconciliation, error: stripeReconciliationError },
  ] = await Promise.all([
    supabase.rpc('system_health_probe', {
      p_include_expensive: mode === 'full',
    }),
    supabase.rpc('public_schema_create_acl_probe'),
    fetchListedShows(mode).catch((err: unknown) => ({
      error: err instanceof Error ? err.message : String(err),
    })),
    // MYK9-737: stuck "Results Posted" pushes. Cheap, so every run.
    supabase.rpc('class_results_push_health'),
    // MYK9-781: the platform_settings singleton. One primary-key count, every
    // run; `id`, never `*` (LESSONS postgrest-count-column).
    readPlatformSettingsRowCount(() =>
      supabase.from('platform_settings').select('id', { count: 'exact', head: true })
    ),
    // MYK9-1957: the nightly Stripe check's stored result. One row, every run.
    supabase.rpc('stripe_reconciliation_last_result'),
  ]);

  const source = runToken ? `${DEFAULT_SOURCE}:manual:${runToken}` : DEFAULT_SOURCE;

  if (probeError || facts == null) {
    // Probe failed — still write a visible fail snapshot rather than nothing.
    const snapshot = buildProbeFailureSnapshot(
      probeError?.message ?? null,
      publicSchemaAclError ? { error: publicSchemaAclError.message } : publicSchemaAcl,
      {
        now: Date.now(),
        runDurationMs: Date.now() - startedAt,
      }
    );
    snapshot.source = source;
    snapshot.checks.push(
      ...(previous.checks ?? []).filter(
        check => check.key !== 'probe' && check.key !== 'public_schema_create_acl'
      )
    );
    await insertSnapshot(snapshot, mode);
    if (mode === 'full') await runScaleLimits();
    console.error('Health probe failed:', probeError?.message ?? 'no facts returned');
    return Response.json(
      { source: snapshot.source, overall_status: snapshot.overall_status, probe_error: true },
      { status: 200 }
    );
  }

  const snapshot = buildSnapshot(
    {
      ...(facts as Record<string, unknown>),
      public_schema_create_acl: publicSchemaAclError
        ? { error: publicSchemaAclError.message }
        : publicSchemaAcl,
      stray_published_shows: publishedShows,
      class_results_push: classResultsPushError
        ? { error: classResultsPushError.message }
        : classResultsPush,
      platform_settings_singleton: platformSettingsRows,
      stripe_reconciliation: stripeReconciliationError
        ? { error: stripeReconciliationError.message }
        : stripeReconciliation,
    },
    {
      now: Date.now(),
      source,
      runDurationMs: Date.now() - startedAt,
      previousConflictCounter: previous.counter,
      previousSnapshotAt: previous.at,
      previousChecks: previous.checks,
      mode,
    }
  );
  await insertSnapshot(snapshot, mode);
  await runRingsideConflictPage(snapshot.checks);
  if (mode === 'full') await runScaleLimits();

  console.log(
    'Health check run:',
    JSON.stringify({
      overall_status: snapshot.overall_status,
      checks: snapshot.checks.map(c => ({ key: c.key, status: c.status })),
      run_duration_ms: snapshot.run_duration_ms,
    })
  );

  return Response.json({
    overall_status: snapshot.overall_status,
    checks: snapshot.checks.length,
    run_duration_ms: snapshot.run_duration_ms,
  });
}

Deno.serve(async req => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }
  if (!(await secretMatches(req.headers.get('x-function-secret')))) {
    return new Response('Forbidden', { status: 403 });
  }

  try {
    // Which monitor this run reports to is resolved, not branched on — see
    // resolveHealthCheckRun. Continuous runs keep their own monitor so a total
    // continuous outage still pages within minutes.
    const { mode, runToken, monitorSlug } = resolveHealthCheckRun(req.headers);
    return await runWithBestEffortCronCheckIn(sentryCronClient, monitorSlug, async () => {
      try {
        return await runHealthSnapshot(mode, runToken);
      } finally {
        await runOperatorPages();
      }
    });
  } catch (err) {
    // Last-resort: even the insert failed. Log loudly; the board's staleness
    // rule will surface the missing run within ~26h.
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('cron-health-check error:', message);
    return Response.json({ error: message }, { status: 500 });
  }
});
