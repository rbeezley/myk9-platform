# Remove barriers to adopting myK9Show for scent work trials

> **Status:** Active

Revised from plan-verified.md after Codex's second review. Parent issue title is the heading above. Approved by Richard 2026-12-14; discounts stay Parked.

## Verified against AKC Regulations for Scent Work (RSW001, amended Aug 2025)

- Ch. 3 s.11: entries received before the opening date are invalid; entries must arrive before the closing date; day-of-trial entries are optional and at the club's discretion.
- Ch. 3 s.20: the premium must say whether a waitlist is offered, how many entries it takes, and its closing date and time.
- Ch. 3 s.26: random draw treats entries equally regardless of receipt time; the draw period is at least 7 days (check that our random draw build, MYK9-3045, enforces this).
- Read by a summarizing fetch, not line by line. Before building, a human reads the three sections in full.
- Consequence: the early entry link is REMOVED from AKC scope (an early link cannot make an entry valid). Day-of entry goes through the existing registration workflow and only where the club allows it and the published window is respected.

## Corrections to the earlier plan

- MYK9-1959 was cited wrongly (it is the payout-hold issue, Done). The discount issue is MYK9-1935 (Parked, Post-launch).
- Entry-open filter exists (useBrowseShowsFilters.ts, ~233). Also exists: note to exhibitors, "Your dogs today", mail-in reservation, QR flyers, flat junior handler fee, JudgeDayStatsCards (Entry Limit, Entered, Waitlist, Available per judge-day), events map.
- MYK9-3043 (show setup, In Review, PR 5269) and MYK9-1935 are linked from the parent, not duplicated.

## MYK9-1935 prior decisions (carried forward)

Additional entry of the same dog is the first discount; no general rule builder; the server prices; discount computed once at checkout and stored on the entry, never recalculated; a withdrawal refunds what the entry actually cost; not needed for launch. Promo codes were built and removed before (MYK9-312, 1261, 1299). Money plus migration: own branch, independent review. Stays Parked.

## Do not copy

Automatic refunds, silent blacklisting, withdrawal by message, a page per setting, Barn Hunt-only features, full credit accounting before launch.

## Phase 0: audit (owner decision 2026-12-15)

Richard dropped the secretary-validation gate: secretaries will not give that kind of feedback, so we push forward with what we judge best. Phase 0 is now only the registry-requirements audit (AKC, UKC, ASCA rules for opening, closing, waitlist, day-of entry, premium contents). Waitlist limits and opening readiness were already filed (MYK9-3058 is opening readiness).

## Phase 1: secretary confidence (order matters)

1. Waitlist limits, deadlines and premium consistency (Medium to Large). FILED: MYK9-3059. Verify what exists (waitlistCapacity util, WaitListSettingsCard), add a waitlist size cap and closing time, and warn the secretary when published premium and entry settings disagree. Server-enforced.
2. Opening-readiness view on Show Desk (Medium). FILED: MYK9-3058. Answers "can an exhibitor enter right now?" with a reason. Link, do not duplicate.
3. Capacity breakdown, split in three tasks (Large in total):
   a. Explain existing capacity, including reserved mail-in spots, on top of JudgeDayStatsCards.
   b. Waitlist limits and deadlines (item 1 covers the rules; this is the display).
   c. Investigate whether a freeze switch is needed beyond auto-offer controls. Investigation only.
4. Additional waivers library (Large), scoped after the registry audit. Signed copy kept per entry, secretary-only RLS and explicit GRANTs, text versioned.
5. Day-of entry through existing registration (Medium to Large), only where the registry and club allow it and inside the published window. Closed or full shows a clear message, never a dead end.

## Phase 2: convenience

6. Saved club venues (Small to Medium). Check VenueLocationCard.tsx first; delete the item if it covers the need.
7. Ribbon counts report (Small). Must match results data.
8. Exhibitor progress in Ringside (Medium). Offline, replicated tables, no new polling.
9. Favorite clubs and opening notifications (Medium). Respect preferences and unsubscribe; send only after entries open.

## Phase 3: Parked (each needs Richard's decision)

Worker and member discounts; additional-entry discounts (MYK9-1935); bundle pricing; marketing email to past exhibitors (consent, unsubscribe, send cap, Richard approves each send); registry-permitted worker entry preferences. Credits, ACH, column picker and native apps stay Later.

## Phase 4: testing and acceptance

Per phase: acceptance criteria in each issue, recovery behavior, regression checks. Scenarios:

- Two exhibitors claim the last spot: capacity never exceeded.
- Secretary adds a manual entry during online checkout: both channels respect the same limits.
- Waiver changes after an entry is submitted: the accepted version stays retrievable.
- A discounted entry is withdrawn: the refund request reflects the amount actually paid (refund stays human-approved).
- Exhibitor scans the QR after closing: entry refused with a clear explanation.
- Secretary loses connectivity: existing show-day operations stay reliable.
- Published premium conflicts with entry settings: the secretary gets an actionable warning.
  Plus: unit tests for logic, a Playwright spec for secretary and exhibitor paths, a 375px check, behavioral SQL tests for money and migration items (CI only). Before launch, one walk-through of the new flows as a secretary and as an exhibitor.

## Rollout and rollback

Each item behind its own show or club setting, default off. Exception: read-only reports in the Reports list (such as Ribbon Counts, MYK9-3067) change no entry, money or checkout behavior and add no setting. Additive migrations only. Nothing deploys on merge; Richard says when.

## Validation Profile

- Risk: high
- Validation: full
- Rationale: discounts, waivers and entry limits touch checkout money, entry submission and new tables.

## Issue shape

Parent: "Remove barriers to adopting myK9Show for scent work trials", linking this plan, MYK9-3043 and MYK9-1935. One issue per item, each with acceptance criteria, non-goals and the duplication answer.
