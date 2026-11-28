# Plan: stop RLS calling a permission function once per row (MYK9-2577)

> **Status:** Active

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

Rolled-back psql transactions on the session pooler. "Now" is `set local role authenticated` plus the user's JWT claims, `explain analyze select count(*) from public.judge_assignments`. "Proposed" is the same count as `postgres` with the same claims and the proposed predicate written out, so only that predicate filters.

| User (no other roles) | Now    | Arm 4 loops  | Proposed | Rows identical |
| --------------------- | ------ | ------------ | -------- | -------------- |
| Club secretary        | 137 ms | 129 × 1.0 ms | 5.8 ms   | yes (136)      |
| Judge                 | 33 ms  | 26 × 1.2 ms  | 6.2 ms   | yes (218)      |
| Exhibitor             | 142 ms | 129 × 1.0 ms | 5.6 ms   | yes (115)      |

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

1. **Do the one policy above (recommended).** About 24x faster on the sync pass's most expensive count probe, no new functions, visibility pinned by tests. Small and reversible.
2. **Do nothing.** 137 ms for 234 rows is harmless today. The cost grows with every club's shows and judge assignments, on a probe every device repeats; the sync-pass alert at 5,000 classes (MYK9-2279) would catch it late, since it counts classes, not this table.
3. **Delete the probe instead.** Retiring the platform-wide sync pass (MYK9-2264) removes the caller. The owner parked that on 2026-11-19, so this plan does not reopen it.

## Testing phase

- Behavioral SQL test under `supabase/tests/` that seeds a show and its judge assignments and asserts each role sees exactly the expected rows: site admin, club secretary (office manager), club admin of the show, club-scoped steward and show-scoped steward (officials), the judge's own rows, an unrelated exhibitor, and anon (anon policy untouched). Written and run red against a copy of the old predicate first.
- `pnpm exec vitest run src/test/database/` from `apps/myk9show` (migration contract suite).
- `migration-auditor` on the file; `independent` review (Codex until 2026-12-08).
- After the owner-approved `db push`: re-run the three EXPLAINs above as the real roles, record before/after on MYK9-2577, confirm no per-row SubPlan, and read `pg_policies.qual` and both helpers' `proacl` live.
