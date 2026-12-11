# Query speed tracking on /admin/health

> **Status:** Active

Issue: MYK9-2932. Owner question: how do we know whether a change made the app faster?

## Why lifetime numbers fail

`pg_stat_statements` reports a mean since the last stats reset. After a fix, the old slow calls stay in that mean. Speed of one night is the difference between two nights' counters: delta total time / delta calls.

## Phase 1 (this change)

- `query_speed_snapshots`: nightly rows for every counter (query, database role, nesting level) of the 30 heaviest queries, each with the calls and time since the previous snapshot (`delta_calls`, `delta_total_ms`). 90 days kept, site-admin read only. The differencing happens in SQL, where counter identity and `stats_since` are known; a delta is NULL (never zero) when it cannot be known: no previous snapshot, previous older than 36 hours, or a counter entry changed generation or vanished since the previous snapshot (then the whole query is unknown for that night). A brand-new counter that started after the previous snapshot counts in full.
- `capture_query_speed_snapshot()`: SECURITY DEFINER, empty search_path, not callable by anon or authenticated; pg_cron at 06:50 UTC. No SQL text is stored: a label from a fixed set of shapes, or `Other query #xxxx`.
- "Query speed" card on `/admin/health`: only adds up finished deltas. A night counts for a query only when every counter had a known delta. "Last night" is the night at the newest snapshot; the baseline is the nights in the 7 days before. Shows the latest mean with the prior-week mean ("was 400 ms"), calls, a sparkline and faster / steady / slower ("not enough to compare" under 20 calls). A query with no complete night at the newest snapshot is counted as missing; a snapshot older than 36 hours is flagged stale.

## Not in phase 1

Real-user page speed (web vitals) needs a client reporter, an endpoint and its own table. Load-test history needs the harness to write results. Each is its own issue if wanted.

## Testing

- `querySpeedSelectors.test.ts`: adding counters, incomplete nights, missing queries, baseline window, trend bands, ranking.
- `QuerySpeedCard.test.tsx`: empty, one-night, error and populated states.
- `supabase/tests/myk9_2932_query_speed_snapshots_test.sql`: capture, deltas, generation change, stale previous snapshot, retention, grants, non-admin read (runs in CI).
- After `db push` (owner approval): run the capture once by hand, confirm rows, then confirm the card after the second night.
