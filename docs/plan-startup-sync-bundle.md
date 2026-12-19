# One startup read per show: the sync bundle

> **Status:** Active

Linear: MYK9-3236. Follows MYK9-3234 (PRs 5441, 5455, 5457) and MYK9-3017 (`plan-one-request-sync.md`, the change probe). Measured with the MYK9-3228 request-budget spec. Design only: no code until the owner approves the choices at the end.

## Problem, measured

The owner's target is about 60 API requests in a role's first minute. Measured on `main` at `da10308b` (2026-12-19, local isolated stack, seeded 517-entry Heartland show, `REQUEST_BUDGET_REPORT=1`):

| Window                     | API requests | Sync reads | Class lookups | Everything else |
| -------------------------- | -----------: | ---------: | ------------: | --------------: |
| Secretary cold first min   |          139 |         70 |            16 |              53 |
| Secretary returning reload |          130 |         64 |            16 |              50 |
| Exhibitor cold first min   |          169 |         88 |            31 |              50 |
| Exhibitor returning reload |          100 |         52 |            19 |              29 |
| Judge cold first min       |           83 |         42 |            16 |              25 |

- **Sync reads**: the 12 replicated tables (shows, trials, classes, entries via `view_authenticated_entry_results_replication`, dogs, dog_registrations, people, clubs, judge_assignments, armbands, waitlist_entries, paperwork_prints), their `HEAD` counts (12 to 18 per window) and probes.
- **Class lookups**: the sources the classes replica derives values from: `show_visibility_settings`, `trial_visibility_overrides`, `class_visibility_overrides`, `sport_class_rules`, `get_shows_judges`, `get_shows_class_hide_counts`.
- **Everything else**: screen and app-shell reads that are not replication (announcements, message threads, lifecycle email jobs, today's entries, permissions, entitlement, profiles, favorites, heartbeat and so on).
- Each window also sends about as many browser preflights (`OPTIONS`) again (127 for the secretary). They reach the API gateway, not Postgres, and are not budgeted.

Two corrections to the earlier framing:

1. It is **12 replicated tables, not 35**. The count is high because each table is read **once per scope** (the unscoped pass, then a pass per show or trial), with a count beside most reads, and the class lookups run per round. The exhibitor reads `show_visibility_settings` 15 times in one minute.
2. **About 50 requests per role are not sync at all.** Even a perfect sync redesign leaves the secretary and exhibitor at about 55 to 65. Reaching under 60 needs this plan **and** a smaller companion issue that removes duplicate startup reads in the "everything else" bucket (many are the same read sent two or three times: `club_first_show_state` 3, `get_account_today_entries` 3 to 4, `platform_settings` 2 to 3, `get_own_entitlement_context` 2 to 3, `exhibitor_profiles` 2 to 3, `show_announcements` 5 to 8).

## Options

### A. PostgREST embedding, no migration

One `GET` per scope that nests related tables: `shows?select=*,trials(*,classes(*,judge_assignments(*)))`. PostgREST applies each embedded table's RLS and column grants exactly as a direct read, because it is the same role and the same query engine.

- For: no migration, no new database surface, nothing to drift.
- Against: it only follows foreign keys, so the account tables (dogs, registrations, clubs, people) and the RPC-backed lookups stay separate requests. It returns no counts, so the `HEAD` counts stay. `max_rows` caps only the top level, so nested arrays are unbounded. Estimated saving: about half of what B saves.

### B. A same-permissions bundle function (recommended)

Two `SECURITY INVOKER` functions that read every table the cold start needs, in one statement each, under the caller's own RLS:

- `replication_account_bundle()`: the account-wide tables (shows the device keeps, dogs, dog_registrations, clubs, people), each with its live row count.
- `replication_show_bundle(p_show_ids uuid[])`: for a batch of shows, their trials, classes, judge_assignments, armbands, waitlist_entries, paperwork_prints, plus the class lookup sources (visibility settings and overrides, sport class rules for the shows' registries, judge names and hide counts from the existing `get_shows_judges` and `get_shows_class_hide_counts`), each with its count.

Both return `{"bundle_version": 1, "server_now": …, "tables": {"<name>": {"rows": [...], "count": n}}}`.

- For: the biggest cut (see the counts below); counts ride along, so the `HEAD` requests go; every table in one call is read from **one database snapshot**, which is more consistent than 12 reads at 12 moments; the RPC URL never changes, so its browser preflight is cached.
- Against: a migration and a new function to review; the function must repeat the client's filters (deleted rows, past-show skip, the exhibitor armband scope), so those can drift; a bundle is all-or-nothing, so a slow one holds a database connection longer.

### C. A definer bundle that restates the access rules

Rejected, as in MYK9-3017: it copies a dozen RLS policies into one function, drifts whenever a policy changes, and is the riskiest security review.

### D. An edge function that fans out server-side

Rejected: the phone makes one request, but Postgres still sees every read, so Micro gains nothing. It adds an edge function cold start to every app open.

### E. Precomputed per-show snapshots in Storage or a CDN

Rejected for now: what a person may see differs by role and account (an exhibitor's armbands, unreleased results), so one shared file per show leaks or needs a file per viewer, and it goes stale between rebuilds. Worth revisiting later for public show data only.

## Prototype (local stack, 2026-12-19)

One statement as `secretary@myk9t.com`, then as the demo exhibitor, for the Heartland show (4 trials, 11 classes, 69 armbands, visibility rows), rolled back:

| Bundle content                        | Size    | Time        |
| ------------------------------------- | ------- | ----------- |
| Show tables and class lookup sources  | 56 KB   | 34 to 40 ms |
| The same plus all 517 entries (`*`)   | 1.7 MB  | 680 ms      |
| The 517 entries alone (`*`, no build) | 1.64 MB | 244 ms      |

Entries are 97% of the bytes and most of the time. The cold entries read already selects fewer columns (`COLD_ENTRY_ROW_SELECT`), pages at 1,000 and has its own tuned probe. So **entries stay out of the bundle in the first version**: their own paged cold read is one or two requests per show, and keeping them out keeps the bundle small and fast. Folding them in is a later, separately measured step.

## Design (option B)

### Cold start sequence

1. The full pass starts as today (upload phase, entry replica version check).
2. **Cold only** (a table with no completed sync for this account, or the 24 h self-heal): call `replication_account_bundle()`. Its shows list is filtered exactly as `ReplicatedShowsTable` filters today (`deleted_at IS NULL`, plus the past-show skip list the client sends).
3. Call `replication_show_bundle()` with the shows the device keeps, in batches capped by a row budget (start at 20 shows or about 2,000 class rows, whichever comes first).
4. Each table's `sync()` receives its rows, count and `server_now` as **prefetched results** through `SyncOptions`. The engine uses them in place of `adapter.fetchRemoteRows` and `getRemoteRowCount`. Everything after the fetch is unchanged: ownership stamps, dirty-row reconcile, pending-mutation protection, the short-replica check, stale cleanup, the watermark.
5. Entries keep their own cold read per show.
6. Warm passes are unchanged (the MYK9-3017 probe, then per-table deltas). A later phase may add a delta mode to the same functions (below).

### Watermarks

Each table's watermark is the bundle's `server_now`, the start time of the one transaction that read every table. The engine's existing late-commit buffer still applies to the next delta read (it reads from the watermark minus the buffer), so a row that committed during the bundle with an older timestamp is still caught. No device clock is used.

### Columns and filters

- Tables the client reads with `select('*')` use `to_jsonb(r)` of the whole row, which needs the same column privileges as `*` through PostgREST.
- Tables read with a named column list (classes via `classReplicationSelect()`, judge assignments via `JUDGE_ASSIGNMENT_SELECT`, dog registrations via `DOG_REGISTRATION_SELECT`) use the same names in SQL. A Vitest test parses the migration and fails if a client constant and the function's list differ.
- Filters the client adds to a read (deleted rows, past-show skip, the exhibitor armband scope from MYK9-3018) become SQL predicates, and the parity tests below pin each one.

### Fallback (anything uncertain uses today's path)

A failed, timed-out, refused (404 before the migration is live) or unparsable bundle, an unknown `bundle_version`, a table missing from the answer, or a batch over its row budget (the function answers `too_large`) sends that table, or the whole pass, down today's per-table path. The flag `features.startupSyncBundle` turns the bundle off entirely.

## Permission safety (RLS)

- **`SECURITY INVOKER`**, `STABLE`, `SET search_path = ''`. Every row passes through the table's own RLS policy and column grants, the same ones the per-table read uses. The bundle returns nothing the caller could not get by making each read themselves, and it restates no access rule, so a later policy change applies to both paths at once.
- The two existing RPCs it calls keep their own security mode and checks.
- Grants: `REVOKE ALL … FROM PUBLIC, anon`; `GRANT EXECUTE … TO authenticated`; verified on the applied database with `pg_proc.proacl`.
- **Parity tests** (behavioral SQL, CI): for each role fixture (the show's secretary, another club's secretary, an exhibitor entered in the show, an exhibitor not entered, an assigned judge, an unassigned judge, a steward, a site admin), the bundle's rows equal the per-table selects the client runs, row for row and column for column. Anon is refused.
- **Mutation check**: a `SECURITY DEFINER` copy of the function must fail a named assertion (it would return another club's rows), proving the tests can catch a leak.
- Review: Codex (migration tier, independent) plus the `security-audit` skill in diff mode.

## Offline and replica correctness

- The bundle replaces only the network fetch. Writing rows to IndexedDB, account ownership, unsent work and conflicts go through the same engine code as today, so offline behavior does not change. A device that boots offline does not sync at all, as today.
- One snapshot for all tables removes today's cross-table gaps on a cold start (a class arriving before its trial, or the reverse).
- Each table still applies on its own. If the app closes halfway, the tables that did not finish are not stamped and read again on the next pass.
- An account switch during the bundle is caught by the existing auth-generation check: the pass is discarded.
- Deletes and widened access are still found on the count cadence (MYK9-1301). The bundle's counts make the cold start's short-replica check free.

## Expected first-minute requests (estimates from the measured traces, not measured)

| Role                | Today | With the bundle | With the bundle and the duplicate-read cleanup |
| ------------------- | ----: | --------------: | ---------------------------------------------: |
| Secretary cold      |   139 |     about 60–65 |                                    about 45–50 |
| Exhibitor cold      |   169 |     about 55–65 |                                    about 40–50 |
| Judge cold          |    83 |     about 30–35 |                                    about 25–30 |
| Secretary returning |   130 | unchanged in v1 |                    about 55–60 with delta mode |

The bundle turns about 85 sync and lookup requests into the account bundle, one show bundle per batch, and each show's entries read. The returning reload only improves with the later delta mode, because a warm replica does not use the cold path.

## Delivery: PRs behind an off switch

0. **This plan** (docs only).
1. **Migration PR** (never batched): both functions, grants, written rollback (`DROP FUNCTION`), parity and mutation tests, the `EXPLAIN` of each bundle as a real secretary and exhibitor. Codex and `security-audit`. `supabase db push` only on the owner's typed go after merge.
2. **Client PR**, flag `features.startupSyncBundle` **default off**: prefetched results in `SyncOptions`, the provider's cold-start calls, batching, fallback, the column-list drift test. Tests: a cold pass sends exactly the bundle calls and no per-table reads; each fallback case reads per table; an account switch mid-bundle discards it; a short bundle triggers the short-replica repair; replication suites shuffled six times.
3. **Load harness mirror** (G9 virtual users call the bundle the same way), so the next load test measures it.
4. **Flag on by default**, after the request-budget spec with the flag on and one owner-approved Micro run. Lower the request-budget ceilings in the same PR.
5. **Later, separately measured**: delta mode (`p_watermarks`) so warm passes use the same call, retiring the separate change probe; then entries in the bundle.

Companion issue (separate thread, can run in parallel with 1 and 2): remove duplicate startup reads in the "everything else" bucket.

## Risks

- **Filter drift.** The function repeats the client's filters. Mitigated by the parity tests and the column-list test, and by the bundle covering only the cold path, where filters are simplest.
- **One big call under load.** On a saturated Micro a 40 ms bundle can wait as long as any request, and an 8 s statement timeout fails the whole bundle, not one table. Mitigated by the row budget per batch, entries kept out, and falling back to the per-table path after one failure. Measure the bundle's time on production-sized data before turning the flag on.
- **Large shows.** A show with thousands of classes would exceed the row budget; the batch splits, and a single oversized show falls back.
- **Review cost.** Core sync code, a migration and a security surface in one project: expect several Codex rounds. The split above keeps each PR reviewable.
- **Two cold paths to maintain** until the flag is removed. Remove the per-table cold path only after the bundle has run through a real show weekend.

## Testing phase

1. Behavioral SQL parity and mutation tests in CI (PR 1).
2. Unit and engine tests, replication suites shuffled (PR 2).
3. Request-budget spec with the flag on and off on the isolated stack; record the numbers in the PR.
4. `ringsidePhoneWalk` and the offline specs with the flag on.
5. One Micro load run with the flag on, owner-approved, compared with the last run.

## Non-goals

No change to who sees what, to warm-pass cadence, to the entries probe, or to the server tier and pool settings.

## Choices for the owner

1. Approach: B (bundle function, recommended), A (embedding, no migration, about half the cut) or wait until after launch.
2. Order: build the companion duplicate-read cleanup first (cheap, no migration), the bundle first, or both in parallel (recommended).
