# Security review — MYK9-2634

- **Date:** 2026-12-05
- **Mode:** Diff review of branch `claude/project-thread-wodlu0` against `origin/main`
- **Checklist:** `.claude/skills/security-audit/references/checklist.md`, categories 4 (client auth), 5 (data exposure) and 7 (input validation). No migration, edge function or Stripe file changed, so categories 1, 2, 3 and 6 do not apply.
- **Reviewer:** Claude (cloud thread), before the independent Codex review

## Result

No findings. Every gate this branch changes answers the same or narrower than before, with one deliberate exception (the Ringside Up button, below) that only changes a navigation label and target.

| Severity | Count |
| -------- | ----: |
| Critical |     0 |
| High     |     0 |
| Medium   |     0 |
| Low      |     0 |

## What changed, and which way each gate moved

| Gate                             | Before                                                                                           | After                                                                                 | Direction                                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useShowManageScope.canOperate`  | any-club `hasRole(SECRETARY)` and `canManage`                                                    | global secretary role and a secretary grant in THIS show's club                       | narrower                                                                                                                                                          |
| `PermissionGuard` with `show`    | code held in any assignment                                                                      | code held globally, in the show's club, or on the show                                | narrower                                                                                                                                                          |
| `PermissionGuard` without `show` | unchanged                                                                                        | unchanged; a staff code without a show no longer compiles                             | same                                                                                                                                                              |
| Desk payment and status controls | unscoped code check inside the show-scoped `allowDeskPayment` / `allowFreeEntry` / `allowManage` | same outer gates, code checked against the show; not rendered until the show is known | narrower                                                                                                                                                          |
| Ringside Up button               | any secretary or site admin, or a club admin of this club                                        | `useShowManageGate(clubId)`, the show page's own admission                            | narrower for a secretary of another club; a show-pinned club admin of this club and a club `trial_secretary` now see "Show", as the show page already admits them |
| Show edit form judge-record link | `SECRETARY` or `SITE_ADMIN`                                                                      | `PEOPLE_ROUTE_ROLES` (the same two roles, the route's own list)                       | same                                                                                                                                                              |

## Checks

- **Client-only authorization (cat. 4):** nothing here is the only enforcement. Recording money, payment status and show operation stay enforced by `submit_show_entries`, `private.can_record_show_payment`, the payment-status trigger and `is_trial_secretary(club)`. The client now hides more, never offers more.
- **Data exposure (cat. 5):** no query, fetch, log line or error text was added. The Up button reads auth context only.
- **Input validation (cat. 7):** no new route params, form inputs, uploads or HTML rendering.
- **Dead code removed:** `utils/rbac-hocs.tsx` (an HOC that could wrap any permission with no show) and the unrouted `components/scoring` barrel with `ResultEntryNavigation`, `PlacementRecalculationAlert` and four format-specific scoresheets. None had an importer outside their own folder.

## Residual risk

- A show-pinned club admin's codes count on every show of that club, mirroring `is_show_club_admin` (MYK9-1886); no other show-pinned role is widened. Added after Codex round 1. The live database holds no show-pinned staff grants (read 2026-12-05).
- A club `trial_secretary` (not a `UserRole`) operates her own club's shows, as `is_trial_secretary(club)` allows. Added after Codex round 1.
- With no show, `PermissionGuard` accepts only a known non-staff code (or `admin:manage`); a code widened to `string` no longer compiles. Added after Codex round 1.
- The mixed-club person (club admin of X, secretary of Y) still sees the paid-at-desk choices on X's show, because `useCanRecordDeskPayment` mirrors today's server rule `can_record_show_payment` (MYK9-2520 option 1). Phase 3a (MYK9-2632) narrows the server rule and that hook together.
