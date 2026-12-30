# Role: Judge

## Scope decision

Judge is **not a primary role** for the fall 2026 launch. Judges mostly
operate inside the ringside `/at-show` scoring experience within myK9Show
(the former standalone myK9Q app has been folded in here) rather than the
main show-management surfaces.

**Un-defer decision (owner, 2026-07-10):** the judge responsibility
verification sweep found that a judge self-service dashboard
(`/judge/dashboard`, `/judge/stats`, `/judge/check-in`) was already
implemented, routed, and role-gated — contradicting the earlier blanket
deferral. The owner chose to **own the shipped surface** rather than delete
it. The already-built dashboard is therefore in scope and must be
verified/maintained like any other role surface (tracked as row J6.4 in
[`judge-responsibility-coverage.md`](judge-responsibility-coverage.md)).
Nothing beyond what is already built is being added for fall.

**Correction (owner, 2026-09-27, MYK9-850):** `/judge/check-in` was never
actually nav-registered — the 2026-07-10 sweep's "nav-registered" label was
wrong, and its data was hard-coded mock data (`loadRingEntries()`'s own
comment: "in real implementation, this would fetch from API"), not real
assignments. A fresh reachability audit found no nav item, menu, dashboard,
role-home redirect, or deep link reaching it — only a typed URL. The route,
`JudgeCheckInInterface`, the gate-steward mock screen, and the disconnected
`OfflineCheckInInterface` subsystem it opened were deleted; `/judge/check-in`
now redirects to `/` (`HomeRedirect`, which sends each signed-in role to its
own home); no single role page admits judges, stewards and site admins. `/judge/dashboard` and `/judge/stats` are unaffected and remain
owned per the 2026-07-10 decision.

## What exists for fall

- Judge **records** so a secretary can assign a judge to classes.
- Judge **reports** in the reports output: AKC Judge's Report, Judge's
  Schedule, Judge's Certification, Judge Entry Counts, Judge Entry Counts
  with Estimated Time.
- The ringside `/at-show` scoring experience (passcode access, no account).
- The shipped judge dashboard: `/judge/dashboard` (Today/Upcoming/Completed
  assignments) and `/judge/stats` — for judges with accounts and the `judge`
  role. (`/judge/check-in` was mock-data-only and was deleted, MYK9-850.)

## Qualification management authorization

**Owner decision, 2026-12-29 (MYK9-3763):** a secretary of an approved club may
**add** a qualification for any judge, and may change or remove **only the ones
they added**. A site admin may change or remove any. This replaces the
change/remove half of the 2026-09-03 decision (MYK9-354). Rows added before this
rule have no recorded author, so only a site admin may change them.

| Operation                     | Ordinary account / judge role alone | Active secretary     | Site admin |
| ----------------------------- | ----------------------------------- | -------------------- | ---------- |
| Add (direct INSERT or RPC)    | Denied, including own credentials   | Allowed, for anyone  | Allowed    |
| Change (direct UPDATE or RPC) | Denied                              | Only rows they added | Allowed    |
| Remove through the RPC        | Denied                              | Only rows they added | Allowed    |
| Direct table DELETE           | Denied                              | Denied               | Allowed    |

A judge still sets the judge number on their own existing rows through
`set_my_judge_numbers` (MYK9-970).

`added_by` is set by a trigger and no client can choose or change it.
`replace_judge_qualifications` takes the whole list; a row sent as
`{ id, person_id, keep: true }` is left untouched, and a secretary must send
every row they did not add that way, or the save is refused.

Sources: the
[rule's migration](../../supabase/migrations/20261229234700_myk9_3763_judge_qualification_ownership.sql)
and the [behavioral SQL contract](../../supabase/tests/judge_qualification_rpc_authorization_test.sql).

## Post-fall

Still future work (never built): schedule-change notifications, cross-club
judging history, self-service assignment management, and any dedicated
steward experience. Scope to be defined after fall launch.
