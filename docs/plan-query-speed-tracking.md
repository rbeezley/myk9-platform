# Query speed tracking on /admin/health

> **Status:** Active

Issue: MYK9-2932. Owner question: how do we know whether a change made the app faster?

## Why lifetime numbers fail

`pg_stat_statements` reports a mean since the last stats reset. After a fix, the old slow calls stay in that mean. Speed of one night is the difference between two nights' counters: delta total time / delta calls.

## Phase 1 (this change)

- `query_speed_snapshots`: nightly copy of calls and total time for the 30 heaviest queries, 90 days kept, site-admin read only.
- `capture_query_speed_snapshot()`: SECURITY DEFINER, not callable by anon or authenticated; pg_cron at 06:50 UTC.
- "Query speed" card on `/admin/health`: last night's mean per query, calls, a sparkline and the change against the earlier nights (faster, steady, slower; "not enough to compare" under 20 calls).
- Each counter is identified by query, database role and nesting level, and differenced only against itself; a pair whose entry was recreated (`stats_since` changed) or ran backwards is skipped. Counters of one query are then summed.
- "Last night" is the interval ending at the newest snapshot (at most 36 hours); the baseline is the nights ending in the 7 days before it. A query with no such night is counted as missing, and a snapshot older than 36 hours is flagged stale.
- No SQL text is stored: the capture function writes a label from a fixed set of shapes, or `Other query #xxxx`.

## Not in phase 1

Real-user page speed (web vitals) needs a client reporter, an endpoint and its own table. Load-test history needs the harness to write results. Each is its own issue if wanted.

## Testing

- `querySpeedSelectors.test.ts`: interval math, reset handling, trend bands, ranking, labels.
- `QuerySpeedCard.test.tsx`: empty, one-night, error and populated states.
- `supabase/tests/myk9_2932_query_speed_snapshots_test.sql`: capture, retention, grants, non-admin read (runs in CI).
- After `db push` (owner approval): run the capture once by hand, confirm rows, then confirm the card after the second night.
