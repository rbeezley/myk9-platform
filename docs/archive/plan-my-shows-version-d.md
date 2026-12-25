# My Shows Version D: a show-day page that adapts to the day

> **Status:** Complete

Tracking: MYK9-3433. Approved design: Version D on the canvas https://claude.ai/artifact/JjWd1LSxqQTj5rxArZzX7M (Richard, 2026-12-23: "D is the winner", with five refinements, after two Codex Astra 6.3 critiques). Generator and screenshots: `/mnt/project-files/myk9-3433/`. This follows `docs/archive/plan-my-shows-redesign.md` (MYK9-3294), whose phases have all merged.

## Goal

An exhibitor standing in a parking lot with two dogs, a leash and a phone opens My Shows and understands their situation in three seconds. The page is simple, obvious and calm, it is phone first, and it adds no new features. It answers four questions, in this order on a show day:

1. Where do I need to be? (Today)
2. What do I need to do? (Needs your attention)
3. What shows am I entered in? (Upcoming shows)
4. How did we do? (Past shows)

On a day with no show, Today is absent and the page starts with Needs your attention.

## Owner decisions (2026-12-23)

- Version D over A, B and C: each show is a compact row that opens in place, Today adapts to the moment, and Ringside keeps the live ring detail.
- **Gate calls dominate.** A live call is the top card and the strongest element on the page, e.g. "Juni: go to Ring 1 now", then the class, then "Armband 302 · Running order 4th". At the gate reads "Juni: at the Ring 1 gate" and in the ring reads "Juni: in Ring 1 now". When two dogs are called at once, each gets its own card, the earlier class first.
- With no live call, the top card is the **Next scheduled class**, with large Class starts, Ring and Running order tiles. It never says "Next up" and never infers a run time.
- **Check-in buttons are explicit**, one per dog: "Check in Ranger". A dog already checked in reads "Willow checked in".
- **A lighter Today tint** with stronger type.
- **Offline:** every live word is marked stale with the last successful update time ("Last update 10:28 AM: Juni was called to the gate. This may be out of date."). Check-in is greyed, with "needs a signal. Nothing has been sent." When the app has no sync time (a cold offline start), it says "Showing what this device last saved" instead.
- **Later this show** returns for multi-day shows: "Sun, Dec 27 · 4 classes from 8:30 AM", counted from the exhibitor's own classes on the show's later days.
- Ringside stays the place for live ring activity. My Shows shows only this exhibitor's priorities, read from the same data (`@myk9/replication`), with no second copy of ring logic.
- Upcoming shows are collapsed when there are several, and a single show opens by itself. Each row has a calendar date block. Wait list places stay inside their show, with Leave the wait list beside the place.
- Needs your attention is white with an amber outline (lighter than now), sits below Today on a show day, and lists the soonest deadline first.
- Past shows are collapsed, showing a count and the latest result.
- The 15-minute cross-ring warning was dropped (Codex: class start times cannot prove a clash).

## Where every action lives

| Action                                                    | Version D home                                                         |
| --------------------------------------------------------- | ---------------------------------------------------------------------- |
| Check in (per dog, per class retry)                       | Today                                                                  |
| Ringside                                                  | Today, a full-width button at the bottom                               |
| Directions                                                | Today; an opened show row                                              |
| Pay, Review price and pay, Decline                        | Needs your attention                                                   |
| New result reveal                                         | Today's class list; Past shows                                         |
| Withdraw or change a class, Change check-in, Requirements | The entered show page (MYK9-3365 class actions), linked as "Show page" |
| Receipts, Add to calendar, Message the secretary          | The show's existing Actions menu, inside the opened row (one per show) |
| Leave the wait list                                       | Beside the wait list place, inside its show                            |

## Steps (one reviewed PR each, phone first)

1. **Today's top card.** The priority card: gate call, at gate and in the ring headlines; one card per live call; the Next scheduled class with tiles; offline stale treatment using `lastSyncAt`; the lighter tint. Files: `TodayPanel.tsx`, `myShowsToday.ts`, a new `TodayPriorityCard.tsx`.
2. **Today's body.** A check-in row with one "Check in <dog>" button per dog; the rest of today by class start time, with ring and running order in bold; Later this show; Ringside at the bottom; Directions and Show page links; two columns on a computer.
   2b. **Finished runs in Today.** "Run complete" rows with the New result reveal, through the existing result-release rules (split out of step 2: it touches the reveal, which needs its own review).
3. **Page order and Needs your attention.** Today first on show days, then the lighter Needs your attention with the soonest deadline first.
4. **Upcoming show rows.** Collapsed rows with a date block that open in place: classes by dog with status words, wait list places, Show page and Directions links, and the show's Actions menu. A single show opens by itself. The per-class Options menus and the filter strip leave My Shows. Check with thread "Keep hidden shows readable for entrants" (MYK9-3434) before changing how show and class names load.
5. **Wait list places and draw entries into their shows.** Plumb the show id for waiting places that have no entry row, move "Your draw entries" into the show rows, and remove the separate Wait list section and draw entries card.
6. **Past shows.** Collapsed with the count and the latest result; it opens to past show rows with results. This absorbs Recent results.
7. **Clean-up.** Delete dead modules, update the exhibitor guide text and screenshots, and update the e2e specs.

If a step outgrows one PR, split it, and say so on the issue.

## Testing

- Each step: related unit tests (`pnpm vitest related`), typecheck, lint and format, then Codex review on the Mac. CI runs the full suite.
- Steps 1 and 2: model tests for each top-card state (before check-in, a live call, two calls, at gate, in the ring, a time with no running order, run complete, offline with and without a sync time, finished). Add a 320 px at 150% text reflow case to `myEntriesZoomReflow.spec.ts`.
- Steps 4 to 6: rendered tests for collapse and auto-open, wait list Leave and offer Decline, and the existing e2e specs on the local stack.
- Final: Richard checks it on a real phone, in bright sun and on a weak signal. A short list of what to try goes on the issue.

## Non-goals

No new data, no new tables or migrations, no changes to payment amounts, eligibility, permissions or offline sync behaviour, and no duplication of Ringside's live ring views.
