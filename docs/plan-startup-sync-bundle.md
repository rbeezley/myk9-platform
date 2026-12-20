# Fewer startup requests: a class bundle and a duplicate-read cleanup

> **Status:** Active

Linear: MYK9-3236. Follows MYK9-3234 (PRs 5441, 5455, 5457) and MYK9-3017 (`plan-one-request-sync.md`, the change probe). Measured with the MYK9-3228 request-budget spec. Design only: no code until the owner approves the choice at the end. Revised after a Codex design critique (2026-12-19, below).

## Problem, measured

The owner's target is about 60 API requests in a role's first minute. Measured on `main` at `da10308b` (2026-12-19, local isolated stack, seeded 517-entry Heartland show, `REQUEST_BUDGET_REPORT=1`; raw files in the project folder `myk9-3236/`):

| Window                     | API requests | Replication reads | Trials, classes and class lookups | Everything else |
| -------------------------- | -----------: | ----------------: | --------------------------------: | --------------: |
| Secretary cold first min   |          139 |                38 |                                39 |              62 |
| Secretary returning reload |          130 |                38 |                                34 |              58 |
| Exhibitor cold first min   |          169 |                54 |                                60 |              55 |
| Judge cold first min       |           83 |                27 |                                28 |              28 |

- **Replication reads**: shows, dogs, dog_registrations, clubs, judge_assignments, armbands, waitlist_entries, entries (`view_authenticated_entry_results_replication`), their `HEAD` counts and probes. Twelve tables are registered, but `people` is local-only (its `sync()` reads nothing), so nine read the server on an unscoped pass.
- **Trials, classes and class lookups**: `trials` and `classes` reads and counts, plus the sources classes derive values from (`show_visibility_settings`, `trial_visibility_overrides`, `class_visibility_overrides`, `sport_class_rules`, `get_shows_judges`, `get_shows_class_hide_counts`). These repeat per scope: the unscoped pass, then scoped hydrations when a screen opens a show or trial. The exhibitor reads `show_visibility_settings` 15 times in one minute.
- **Everything else**: screen and app-shell reads that are not replication, including `people` directory reads (8 to 10). Many are the same read sent two or three times: `club_first_show_state` 3, `get_account_today_entries` 3 to 4, `platform_settings` 2 to 3, `get_own_entitlement_context` 2 to 3, `exhibitor_profiles` 2 to 3, `people_private` 2 to 3, `show_announcements` 5 to 8, `show_lifecycle_email_jobs` 8 (deliberately chunked, MYK9-1186).
- Each window also sends about as many browser preflights (`OPTIONS`). They reach the API gateway, not Postgres, and are not budgeted.

So the count has three similar-sized parts, and no single redesign gets under 60.

## What the Codex critique changed

The first draft proposed two bundles covering every table on a cold start. Codex (read-only design review, five P1 findings) showed that version breaks replication invariants:

1. A batch of shows is not a complete replication scope: applying one batch with its own count lets stale cleanup delete rows that belong to the next batch.
2. Fetching ahead of the engine moves the network read before the guards it captures (account, clean server versions, cleanup cutoff), so an edit acknowledged during the call could be overwritten.
3. `people` must stay out: it holds desk-added contacts and downloads nothing today. Bundling it would add a new download of personal data.
4. Replacing `fetchRemoteRows` skips behavior that lives there: trial tombstones and pending-delete guards, class enrichment and owed hide-count retries, registration id bookkeeping.
5. Waitlist and judge-assignment rows are visible on their own terms (an exhibitor's own waitlist row, a judge's own assignment), not only through a visible show, so a show-joined bundle can miss them.

It also corrected claims (cold entries use `select('*')`; `get_shows_judges` is `SECURITY DEFINER`; past-show filtering applies to trials and classes, not shows) and recommended keeping the probe for warm passes. All accepted; this version is the narrower design Codex recommended.

## Two workstreams

### 1. Duplicate startup reads (no migration)

Find each read in the "everything else" bucket sent more than once in the first minute and make the callers share one result (shared React Query keys and `staleTime`, or one loader per session). No change to what any screen shows. Estimated saving: 15 to 25 per role. Separate issue and thread; it touches screen code, not the sync engine, so it can run in parallel with workstream 2.

### 2. A class bundle (one migration)

One `SECURITY INVOKER` function returns, for **one complete scope** that a trials or classes sync already uses (the unscoped pass with its past-show filter, one show, or one trial):

- the trial rows and the class rows the adapters read today, with the same columns and filters;
- the class lookup sources (visibility settings and overrides, sport class rules for the scope's registries, judge names, hide counts) for those rows;
- each table's count for the same scope and filter.

`replication_class_bundle(p_show_id uuid, p_trial_id uuid, p_excluded_show_ids uuid[], p_excluded_trial_ids uuid[])` returns `{"bundle_version": 1, "trials": {...}, "classes": {...}, "lookups": {...}}`. Rows are capped server-side (count first; over the cap it answers `too_large` and the device reads per table as today).

Why this part first: it is the largest repeated cost (28 to 60 requests per role), it is one parent-child family with no independently visible rows, and its reads are already grouped by scope.

A local prototype (one statement as the seeded secretary and exhibitor for the Heartland show: 4 trials, 11 classes, 69 armbands and the visibility rows) took 34 to 40 ms and returned 56 KB. Entries alone would be 1.64 MB and 244 ms, which is why entries stay on their own paged read.

#### How it plugs in

- **Inside the adapters, not ahead of them.** The trials and classes adapters keep their `fetchRemoteRows`, counts and enrichment resolvers. Only their raw network calls change: they ask a per-pass `ClassBundleLoader` for the scope instead of PostgREST. Tombstones, pending-delete guards, enrichment cache invalidation, owed hide-count retries and the hide-count generation all stay where they are.
- **Guards before the call.** The loader sends the RPC only after both the trials and classes syncs for that scope have captured their account, clean versions and cleanup cutoff (a barrier with a short timeout; on timeout each table reads per table). The loader is keyed by account generation and scope, and an answer for another generation is discarded.
- **Watermarks unchanged.** Each table's watermark still advances to the highest `updated_at` it receives, empty answers leave it alone, and the late-commit buffers (60 s, 30 s for classes) apply as today. The bundle reads both tables in one snapshot, which removes today's trial-before-class gaps but changes nothing in the watermark rule.
- **Counts and deletes unchanged.** The bundle's counts feed the same short-replica check; a short result still triggers a fresh recount, and zero rows over a populated replica still need the independent proof. Past-show exclusions use the same lists, the same 150-id fail-open and the same backfill when exclusions shrink.
- **Fallback per scope.** A failed, refused (404 before the migration is live), unparsable or `too_large` answer, or an unknown `bundle_version`, sends that scope down today's path. Flag `features.classBundle`, default off until measured.
- **Warm passes unchanged.** The MYK9-3017 probe still decides whether trials need a read; classes still read every pass.

#### Permission safety

- `SECURITY INVOKER`, `STABLE`, `SET search_path = ''`. Trials, classes, visibility rows and rules pass through their own RLS and column grants. `get_shows_judges` and the hide-count function are `SECURITY DEFINER` today and keep their own checks; the bundle calls them exactly as the client does.
- `REVOKE ALL … FROM PUBLIC, anon`; `GRANT EXECUTE … TO authenticated`; verified with `pg_proc.proacl` on the applied database.
- **Parity tests** compare decoded results, not column names: for each role (the show's secretary, another club's secretary, an exhibitor entered and one not, an assigned and an unassigned judge, a steward, a site admin), the bundle's rows and the local rows the adapters build from them equal today's per-table reads, including nested embeds (`classReplicationSelect()` embeds assignment and person ids), restricted columns, null embeds, mixed registries and hidden parents. Anon is refused.
- **Mutation check:** a `SECURITY DEFINER` copy must fail a named assertion.
- Review: Codex (migration tier) and the `security-audit` skill in diff mode.

#### Expected effect (estimates from the traces; measured in step 2 with the flag on)

| Role           | Today | Class bundle | Plus duplicate-read cleanup |
| -------------- | ----: | -----------: | --------------------------: |
| Secretary cold |   139 |    about 105 |                 about 80–90 |
| Exhibitor cold |   169 |    about 115 |                about 90–100 |
| Judge cold     |    83 |     about 60 |                 about 45–50 |

These do not reach 60 for the secretary and exhibitor. The remaining replication reads (about 40 to 55) are the next step, only after the class bundle has proven its parity: the same pattern for armbands and judge assignments per show, keeping their independently visible rows as separate global reads. Each widening is its own migration, critique and measurement.

## Options considered

- **PostgREST embedding (no migration).** Worth a benchmark for class and trial hydration (PostgREST applies RLS and ranges to embedded resources). It cannot express RPC-backed lookups or independently visible rows, so it covers less of workstream 2. Measured in step 2 against the bundle before the migration is written.
- **One bundle for every table.** Rejected for now (the critique above).
- **A definer bundle that restates access rules.** Rejected: it copies policies and drifts.
- **An edge function that fans out.** Rejected: Postgres sees the same reads.
- **Precomputed per-show snapshots.** Rejected: what a person may see differs by role and account.

## Delivery

0. This plan (docs only).
1. **Duplicate startup reads** (its own issue and thread, no migration): measure per caller, share reads, lower the request-budget ceilings.
2. **Class bundle spike** behind the flag, against a local-only migration: loader, barrier, fallback; request-budget spec with the flag on and off; the embedding benchmark. Decides whether the migration is worth it. Nothing merges from the spike except measurements.
3. **Migration PR** (never batched): the function, grants, rollback (`DROP FUNCTION`), parity and mutation tests, `EXPLAIN` as a real secretary and exhibitor on production-sized data. Codex and `security-audit`. `supabase db push` on the owner's typed go after merge.
4. **Client PR**: the loader in the trials and classes adapters, flag default off. Tests below.
5. **Load harness mirror**, then flag on after the request-budget spec and one owner-approved Micro run.

## Tests

- Two scopes in one pass, one failing; overlapping scoped and unscoped passes; interruption between scopes.
- Account A to B to A, a role downgrade during the call, an edit acknowledged during the call.
- Partial answers with matching partial counts, duplicate and missing ids, the empty-scope proof.
- Completed and reopened shows, a trial tombstone, the last class deleted, owed hide-count retries.
- Hidden parents with visible children, restricted columns, mixed registries.
- Timeout fallback under concurrent load (the burst of per-table reads it causes), production-sized data.
- Replication suites shuffled six times; `ringsidePhoneWalk` and the offline specs with the flag on.

## Risks

- **Filter drift** between SQL and the adapters: parity tests on decoded rows; the flag and per-scope fallback.
- **One call under load**: on a saturated Micro a timeout fails a whole scope and then sends the per-table burst. Server-side caps, and measure on production-sized data first.
- **Savings smaller than hoped**: the estimates are from traces. The spike (step 2) measures before the migration.
- **Review cost**: core sync code plus a security surface; expect several Codex rounds.

## Non-goals

No change to who sees what, the warm-pass probe, entries, people, or the server tier and pool settings.

## Owner decision

2026-12-19: Richard chose to build both workstreams in parallel. Workstream 1 is MYK9-3243; workstream 2 (spike first, then migration and client PRs) is MYK9-3244.

## Spike result (2026-12-19)

Local stack, request-budget spec, cold first minute with the flag off and on: secretary 137 to 129, exhibitor 171 to 158, judge 84 to 68. The unscoped trials and classes pass goes from 12 requests to 2 (counts, then rows plus lookups). Show and trial scopes stay as they are: a count cannot merge with its rows without an engine change. Most of the "class lookups" bucket above was the self check-in screen read, which moved to MYK9-3243. PostgREST embedding saved 1 request and was dropped. Micro failed again on 2026-12-19, and Richard chose to build the migration and client PRs, with merge, `db push` and flag-on on his go.
