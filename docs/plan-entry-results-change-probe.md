# Entry-results "anything changed?" probe: make it cheap

> **Status:** Active

Linear: MYK9-3031. Parent plan: `plan-show-day-db-load.md` Phase 4 item 1. Evidence: the DB CPU deep dive (2026-12-13) and read-only measurements on production, 2026-12-14.

## What already exists (the issue assumed it did not)

MYK9-1369 shipped `public.entry_results_changed_since(show_id, since)`. The app calls it before every incremental entries pull (`entriesChangedSince.ts`, flag `replicationEntriesChangedSince`, ON) and skips the view read when it answers "nothing changed" and the last read has settled past the 30 s buffer. So the poll is already two-step. The issue's real finding is that **the probe itself is not cheap**:

| Measure (production, show with 517 entries)          | Result                                                |
| ---------------------------------------------------- | ----------------------------------------------------- |
| Probe, warm, as an authenticated secretary           | 8.2 ms per call (target: under 2 ms)                  |
| Probe in `pg_stat_statements` (82 calls, mixed load) | 62 ms mean                                            |
| Probe's "did anything change" arms, cold plan        | 25 ms execute plus 32 ms plan; one arm is 20 ms of it |
| The view itself, zero changed rows                   | 24.7 ms warm (the cost a skipped poll avoids)         |
| Head count of the view (periodic coverage check)     | 7.9 ms warm, 33 ms mean in statements                 |

Where the probe's time goes: the two consent arms join every entry of the show to dogs and unnest three person ids per row, then compare `people.updated_at` and `exhibitor_profiles.updated_at`. The planner scans the show's whole entry set (a merge join through `entries_dog_id_idx`, 1,062 non-show rows skipped) to answer a question about two tiny tables. The other arms drive from the small table and are already near free.

## Decision: tune the probe, add no marker table or trigger

The parent plan already preferred a function over a watermark table, because a per-show row bumped by scoring writes would serialize ringside scorers (the OCC conflict storm). Measurement agrees: the probe is slow for a fixable query-shape reason, not because a function is the wrong design.

1. **Rewrite the two consent arms to drive from the small side.** Collect the people whose row or whose linked `exhibitor_profiles` row moved after `since` (usually none), then probe `entries.handler_id` and `dogs.owner_id` / `co_owner_id` for those ids only. Prototype on production (read only): the two arms drop from about 22 ms to 0.5 ms, plan included.
2. **Order the cheap arms first** so a "changed" answer returns early (the `OR` chain already short-circuits; put the single-table checks ahead of the joins).
3. **Measure the remainder** (caller context, show access check, the `entries` arm) with the same warm-loop bench before and after. If the unchanged probe is still above 2 ms, the next lever is the `entries` arm (index scan on `show_id`, filter on `updated_at`: about 1.8 ms at 517 entries, scaling with show size).
4. **Not in this PR:** an `entries (show_id, updated_at)` index. `entries` is the hottest write table and `updated_at` changes on every score; indexing it ends HOT updates for it. Only after step 3 shows it is needed, and then as its own migration with `CREATE INDEX CONCURRENTLY`.

Result visibility is untouched: the function keeps its access check, its answer shape (`changed`, `server_now`, `caller_has_access`) and its leak budget (a boolean, never ids or counts). Only how `changed` is computed changes, and it must stay exactly "any source of the view's `updated_at` is at or after `since`".

## Decision for the owner

Is "about 2 to 3 ms, no write-path cost" an acceptable reading of "under 2 ms", with the `entries` index held back unless the measurement demands it? Recommended: yes.

## Non-goals

- The changed-poll cost (the view recomputing every entry, 25 ms at 517 entries, 70 ms mean under load). That is parent plan Phase 4 item 2 (collapse the per-entry aggregate).
- The periodic head count of the view (MYK9-1301 already throttles it).
- Any client change: the probe's contract does not move.

## Migration and review

- One migration, `CREATE OR REPLACE FUNCTION` copied from the live definition (checked with `pg_get_functiondef`, not the migration text, since MYK9-1930 and others touched it). Header carries the previous body as the rollback. Keep `SECURITY DEFINER`, `SET search_path = ''`, `STABLE`, and the existing grants (verify `proacl` after push).
- Security-sensitive: independent review floor (Codex), security-audit diff review, `db-push` rules, pushed only on the owner's typed request after merge.

## Testing

- `supabase/tests/myk9_1369_entry_results_changed_since_test.sql` already covers each source arm; extend it so every arm of the rewritten function has a named assertion with a mutation check: a person edit, an exhibitor-profile edit (opt-in toggle), a relinked account (`people.auth_user_id`), a handler-only person, an owner and a co-owner each flip `changed` to true, and an unrelated person edit does not.
- Parity: for a seeded show, `changed` from the new function equals the old function over a matrix of `since` values (before and after each seeded write).
- Timing: the warm-loop bench (30 calls, rolled back, as an authenticated secretary and an exhibitor) before and after, recorded on the PR.
- A cold-plan check: first call per session, since PostgREST sessions are pooled.
