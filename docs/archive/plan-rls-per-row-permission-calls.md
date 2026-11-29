# Plan: stop RLS calling a permission function once per row (MYK9-2577)

> **Status:** Complete (shipped in #4557, pushed live 2026-11-28; armbands and waitlist follow-up is MYK9-2590)

Design-first plan for MYK9-2577. No code until the owner picks an option below.

## What exists, and why it is that way

`judge_assignments_select` (TO authenticated, last rewritten in `20260912154500_scope_public_select_policies_to_published_shows.sql`, MYK9-469) admits a row if any arm holds:

1. the row's show is public (EXISTS on `shows`), hashed once;
2. `(SELECT is_site_admin())`, InitPlan, once;
3. `person_id = (SELECT get_my_person_id())`, InitPlan, once;
4. `(SELECT is_show_office_manager(judge_assignments.show_id))`;
5. `(SELECT is_show_official(judge_assignments.show_id))`.

Arms 4 and 5 take a column, so the `(SELECT ...)` wrapper cannot hoist them: Postgres calls them once for every row arms 1 to 3 did not admit. Each is a SECURITY DEFINER function that reads `user_roles` (arm 4 calls three more definer functions inside it, about 1 ms a call).

The repo already fixed this shape twice, by replacing the per-row call with a set the planner computes once: MYK9-126 on `entries_select`, and MYK9-668 (`20260924051700_..._official_hoist.sql`) on `enrollments_select`, which added `public.official_show_ids()`. `judge_assignments_select` was not part of either.

## Measured on the live project, 2026-11-28

Rolled-back psql transactions on the session pooler, nothing shared altered. Each run copies `judge_assignments` into two temp tables, enables RLS on both, gives one the current policy text and the other the proposed one, then runs `set local role authenticated` with the user's JWT claims and `explain analyze select count(*)` on each copy. Both arms run as `authenticated`, so RLS on `shows` inside the public-show EXISTS applies to both. "Same IDs" compares the sorted arrays of visible assignment ids (old copy, new copy, and the live table under its real policy), not counts.

| User (no other roles) | Current policy | Arm 4 loops  | Proposed policy | Same IDs (old, new, live) |
| --------------------- | -------------- | ------------ | --------------- | ------------------------- |
| Club secretary        | 142 ms         | 129 × 1.0 ms | 6.2 ms          | yes, 136 rows             |
| Judge                 | 32 ms          | 26 × 1.1 ms  | 6.5 ms          | yes, 218 rows             |
| Exhibitor             | 140 ms         | 129 × 1.0 ms | 5.6 ms          | yes, 115 rows             |

This is the shape of the production data (55 shows, 244 assignments), not a load test. Three users cannot cover every role and show shape, so the ID match is evidence, not proof. The behavioral test below carries the proof.

## Proposed shape

One migration, one policy. Replace arms 4 and 5 with sets that already exist and are already used by RLS:

```sql
or show_id in (select public.entry_enrollment_select_show_ids())  -- was is_show_office_manager(show_id)
or show_id in (select public.official_show_ids())                 -- was is_show_official(show_id)
```

- `entry_enrollment_select_show_ids()` has the same body as `is_show_office_manager` (site admin, `is_show_club_admin(s.id)`, `is_trial_secretary(s.club_id)` over `shows`), turned into a set. It already backs `entries_select`, `enrollments_select` and `waitlist_entries_select`.
- `official_show_ids()` keeps all three arms of `is_show_official` (MYK9-668's comment pins them).
- A NULL `show_id` is admitted by neither the old functions nor `IN (...)`, so NULL rows keep the same answer.
- **No new functions**, so no new grants. Both helpers are already `EXECUTE` to `authenticated` and `service_role` only (`pg_proc.proacl` read 2026-11-28); the policy is TO authenticated, so anon never calls them. The criterion about new helpers' ACLs becomes "proacl unchanged after the push".

Further tables, one migration each, each measured first, per the issue:

- `armbands_select` calls `can_manage_show(show_id)` and `is_show_official(show_id)`. `official_show_ids()` covers the second. `manageable_show_ids()` is **not** the same set as `can_manage_show` (it uses `is_club_admin(club_id)` and `is_site_admin()`, not `is_show_club_admin(s.id)` and `is_platform_admin()`), so that arm needs an equality proof or a new helper before it is touched.
- `waitlist_entries_select` already uses a set helper; its cost is a correlated EXISTS joining `user_roles` per row. That is a different fix and gets its own measurement first.

## Options for the owner

1. **Do the one policy above (recommended).** About 5x to 24x faster, by role, on the sync pass's most expensive count probe, no new functions, visibility pinned by tests. Small and reversible.
2. **Do nothing.** 137 ms for 234 rows is harmless today. The cost grows with every club's shows and judge assignments, on a probe every device repeats; the sync-pass alert at 5,000 classes (MYK9-2279) would catch it late, since it counts classes, not this table.
3. **Delete the probe instead.** Retiring the platform-wide sync pass (MYK9-2264) removes the caller. The owner parked that on 2026-11-19, so this plan does not reopen it.

## Testing phase

- Behavioral SQL test under `supabase/tests/`. The fixture is club 1 with one published show and two draft shows (A and B), plus club 2 with one draft show. Each show has several judge assignments. The test asserts the exact set of visible assignment ids, both ways (nothing missing, nothing extra), for these users:
  - site admin;
  - club 1 secretary (office manager);
  - club 1 club admin;
  - club 1 club-scoped steward (official);
  - a steward pinned to draft A only;
  - the judge's own rows;
  - an unrelated exhibitor;
  - anon (anon policy untouched).

  Draft B is what separates show-only access from club-wide access: the pinned steward sees A's assignments and not B's, while the club-scoped roles see both. Club 2's draft is what an overly broad grant would expose. These assertions describe today's visibility, so they **pass before and after**. They are the contract this change preserves.

- The failing-before, passing-after test is the plan shape. As the club 1 secretary, `EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON)` of the count (VERBOSE, so each subplan's Output names its helper) over the fixture's draft assignments (rows that reach the permission arms) must show no subplan calling `is_show_office_manager` or `is_show_official` with loops above 1. It must be seen failing on the current policy (finding a named helper with loops above 1) before its pass on the new one counts.
- Register the new file in both `TEST_FILES` in `scripts/qa/run-behavioral-sql-tests.sh` and `launchCriticalSqlTests` in its contract test. Its result is read from the PR's `SQL tests` job log, confirming the named file ran, since that job runs only in CI.
- `pnpm exec vitest run src/test/database/` from `apps/myk9show` (migration contract suite).
- `migration-auditor` on the file; `independent` review (Codex until 2026-12-08).
- After the owner-approved `db push`: re-run the three EXPLAINs above as the real roles, record before/after on MYK9-2577, confirm no per-row SubPlan, and read `pg_policies.qual` and both helpers' `proacl` live.
