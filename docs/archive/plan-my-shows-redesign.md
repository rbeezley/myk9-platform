# My Shows redesign: one calm home for exhibitors

> **Status:** Complete

Tracking: MYK9-3294. Approved mockup: `/mnt/project-files/myk9-3294/mockup.html` (Richard, 2026-12-20, after two Codex Astra 6.3 critiques and one owner refinement pass).

## Goal

My Shows (`/exhibitor/entries`) answers, at a glance and in every state, where am I, what must I do, what can I do, what happens next, and is everything taken care of. One adaptive page, no new pages, tabs or rail items.

## Owner decisions (2026-12-20)

- "Ringside" is the one name for show day on exhibitor surfaces ("Go to show day" and "Where to be today" go).
- Finish paying (and Review price and pay for a waitlist offer) lives once, in Needs your attention. The show card keeps the status as text only. This replaces the MYK9-2030 INTENT rule "a show's balance due is always visible on its own card with its own Pay button": the balance stays visible on the card, the button moves. The INTENT comment in `MyShowGroup.tsx` is updated in the same PR.
- Partial check-in is reported beside the dog's main check-in action ("Willow: 1 of 2 classes checked in" with Try again for the failed classes only).
- Ring number is shown on show day when the secretary has posted it; hidden when unknown.
- "Open now at clubs you follow" appears when there are no upcoming entries.
- Find Shows stays off the rail; "Find a show" sits beside the My Shows heading.

## Page order

1. Heading "My Shows" with "Find a show" (wraps under the heading on narrow screens, never collides).
2. Offline or reconnect line (one short line).
3. Today panel on a show day, or Results in the days after a show.
4. Needs your attention (only when something needs action; soonest deadline first; first item prominent, later ones compact).
5. Upcoming shows (Dog and Status filters from three shows; counts follow the filters).
6. Past shows, collapsed.

## Removed

Greeting; dog strip (dog names link to their records instead); stacked "Next class today" cards; "Where to be today" strips; the When filter row (sections do its job, old `?tab=` links keep working); full-width tinted Paid and unknown-day strips; separate Waitlist section (positions fold into their show card; offers go to Needs your attention).

## Phases (one PR each, in order; Codex review on every PR)

1. **Header and clutter.** Greeting out, "Enter a Show" becomes "Find a show" and wraps instead of colliding at 320px, dog strip out of My Shows (My Dogs keeps it). No data changes.
2. **Show cards.** One status line per show ("Paid · 2 accepted · 1 awaiting review", "Waiting on payment · $60.00 due Jan 20", "Waitlisted · #2 · No payment due", "Spot offered · claim by ..."), "Change entries through Feb 20" once, labelled Actions menu, per-class Options menu (Change class, Requirements, Pull or withdraw; Leave the waitlist only for a plain waitlist place; Review price and pay / Decline for an offered spot), waitlist positions inside their show card, dog names link to dog pages. Waits for PR 5530 (MYK9-3287) and PR 5534 (MYK9-3286), which change the same files.
3. **Needs your attention.** One list built from data the page already reads: waitlist offers, balances due, saved wizard drafts, draw requests that need payment, unverified money reads, and the missing mailing address. Deadline sort, one sentence and one action each, offline disables actions that need a connection, never an all-clear unless every read is confirmed ("No action needed for your upcoming shows"). Finish paying moves here from the card (owner decision).
4. **Today panel.** Replaces `ShowTodayCard` on My Shows and the show-card "Where to be today" strip. Next run first (dog, armband, class start, running order, judge, ring when posted), per-dog "Check in ... for today", per-class Check in and Try again, "Check in all dogs at <show>", partial-success line beside the main action, two-show travel note after the next run, untimed classes in their own group, one "Open Ringside" link per show. Reuses the existing day check-in and per-class check-in mutations; no new write path.
5. **Ring number.** Owner chose per class, short text (2026-12-20). `classes.ring` (text, 1-40 chars, null until posted) with both column allowlists and the class bundle restated; secretary posts it in Edit class on the Timing tab; judge cards show it. Ringside shows it in its own small PR (Ringside changes need their own phone check); My Shows shows it in the Today panel. Shown only when present.
6. **Results and discovery.** Results section after a show (Qualified / Not qualified, placement, time, Official or Preliminary, links to full results and the dog's record), privacy prompt reworded to the account-wide setting. Finding-shows state: "You have no upcoming entries", "Open now" and "Opening soon" at followed clubs, saved search link.

Each phase updates the exhibitor user guide where wording changes (`docs/user-guides/exhibitor-guide.md`, then `pnpm askq:prepare-docs`).

## Non-goals

No change to payment amounts, refund rules, entry eligibility, permissions, results privacy rules or offline behavior. No new page, tab or rail item. No new notification types.

## Testing phase

- Unit tests per phase for the new pure helpers (status line, attention list ordering and gating, today run ordering, partial check-in summary) with the existing fixtures in `pages/MyEntriesPage/modules/*.test.*`.
- Rendered tests through `src/test/utils/testUtils.tsx` for each state: zero entries, one show, three shows with filters, show day with one and two shows, missing times, partial check-in failure, offline and unconfirmed reads (no all-clear).
- Existing specs updated, never weakened: `src/test/e2e/my-entries-page-ui.spec.ts`, `cross-role-workflows.spec.ts`, `src/test/pages/MyEntriesPage.test.tsx`.
- Browser check on the local app at 320, 390, 768, 1024 and 1440 px, light and dark, 100% and 150% text, keyboard only, before each PR is marked ready.
- After the last phase: a full walk of the five states against the mockup, recorded on MYK9-3294.
