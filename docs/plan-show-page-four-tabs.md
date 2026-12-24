# Exhibitor show page: four tabs (MYK9-3463)

> **Status:** Active

Owner picked layout A on 2026-12-23. Mockups: <https://claude.ai/artifact/HuuxbRECVZHvsBq39UHoEa>
(boards `A-*`). This replaces the layout in
[`plan-entered-exhibitor-show-page.md`](archive/plan-entered-exhibitor-show-page.md) (MYK9-3365).

## What the page is for

| Page      | Question it answers                               |
| --------- | ------------------------------------------------- |
| My Shows  | What do I need to do next?                        |
| Show page | What do I need to know or manage about this show? |
| Ringside  | What is happening in the ring now?                |

The show page is the show program, and entries are still managed in it with the same actions and
dialogs as My Shows.

## Scope

- `/shows/:id` for the `exhibitor` audience only (entered, or admitted to Ringside for the show).
- **Not changed:** the public show page and its eight styles, the secretary workspace, My Shows,
  Ringside, and any data, RLS or payment code.
- A visitor with no entry gets the public show page (`ShowDetailsPage.audience.ts`), so the
  mockup's "before entering" boards are not built. Changing that is a separate owner decision.

## Target

Header (built by MYK9-3462 / MYK9-3428), then one short card, then four tabs that stay on screen
while scrolling.

| Tab (`?tab=`)             | Contents                                                                                                                                     |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| My Entries (`my-entries`) | Paid and receipt line, Add entry while entries are open, By dog / By day, class actions, day check-in, armbands, wait list places and offers |
| Schedule (`schedule`)     | Search over the whole weekend, day and trial buttons, Mine only, classes grouped by element, trial details                                   |
| Results (`results`)       | Your dogs' released results first, then Podium, Show stats, Judge stats                                                                      |
| Show Info (`info`)        | Venue and directions, premium, judges and officials, fees and refunds, your show access, volunteer, share, more from this club               |

Card and default tab. The card was cut down on 2026-12-24 (owner): its counts and Ringside button
repeated what the Today panel and Results already do, and six reviews kept finding faults in them.

| State           | Card                                               | Opens on   |
| --------------- | -------------------------------------------------- | ---------- |
| Before the show | Days until it starts, entry close date, Directions | My Entries |
| Show day        | None; the Today panel has check-in and Ringside    | My Entries |
| Completed       | None; Results shows their released results         | Results    |

A show with only a wait list place or offer still opens on My Entries.

## Rules

- Judge: named once on the element heading; on a class only when it differs. Reuse whatever
  "Show each class's judge to exhibitors" ships rather than a second helper.
- Ring: from `classes.ring`, only when posted. `TrialClass.ring` is nullable text, `ClassInfo.ring`
  is a number hard-coded `0` in `ShowDetailsPage.tsx` and `ShowDetailsPage.publicClasses.ts`; the
  type and both mappings change.
- No class on a past trial day reads "Upcoming" (MYK9-3464, fixed separately; reuse its rule).
- Entries, classes and results keep the reads the page has today. The wait list read
  (`useMyWaitlistEntries`) is online-only; offline or failed, it says so and never reads as empty.
  No new direct Supabase reads.
- Kept in Schedule: CSV export (header Actions) and opening a class's detail page.
- Removed from this page: the "My run schedule" intro, the facts strip, the second
  "entries closed" line, the Classes view filter and Cards / Table switch.
- Deleted when unused: `ClassCard`, `ClassesTabToolbar`, `classesTabColumns`, `classesTabViews`,
  `useClassesTabScope`. `TodayPanel` stays, since My Shows uses it.

## Steps (one PR each)

1. **Four tabs.** New ids `schedule` and `info`; `details` and the older `overview`, `trials`,
   `classes` links redirect. Change the `details` default for viewers with no active entry
   (completed entries, Ringside-only), and redirect hash-only and `?tab=details#classes` links to
   `schedule`, or the page opens blank. Move today's content into the tabs without redesigning it,
   including the facts strip's prices, service fee, payment methods and closing time, into Show
   Info. Sticky tabs. Then remove the strip and the closed line.
   Until step 2, Schedule has a Classes / Trials switch named by `#classes` / `#trials`, so each
   link shows what it names without scrolling. Step 2 must keep both links landing.
   Files: `showManagementSections.ts`, `ShowDetailsPage.tsx`, `ShowDetailsPage.tabDefs.ts`,
   `ShowExhibitorView.tsx`, `ExhibitorDetailsTab.tsx` (becomes Schedule and Show Info),
   `MyEntriesTab.tsx` links.
2. **Schedule.** New day / trial / element list with search, Mine only, judge and ring rules, CSV
   export and class detail links. Then delete the old Classes pieces.
3. **Card.** The before-the-show card and the default tab per state. Results keeps its current
   order (your results, then Podium, Show stats, Judge stats).
4. **My Entries.** Drop the intro, after moving the wait list notice that sits inside it. The Today
   panel stays for show days. Give By day rows the same class actions as By dog, and show armbands.

Step 1 starts after the header work (MYK9-3462, MYK9-3428) merges, since both edit
`ShowExhibitorView.tsx`. "Add classes offered to show details" (MYK9-3429) put its list on the
secretary's Details tab, so it does not move.

## Testing

Each step: tests first for the value that matters, `pnpm vitest related <changed> --run`
(shuffled once), typecheck, lint, code-quality ratchet, Codex review.

- Step 1: every old `?tab=` and `#` link lands on the right tab; signed-in, completed-entry and
  Ringside-only viewers never get a blank page; prices, payment methods and closing time show on
  Show Info; update e2e specs that click "Details".
- Step 2: grouping and judge-once over a two-day, four-trial fixture; search finds a class on a
  day and trial that are not selected; ring posted and missing, on both data paths; export and class
  links; past-day classes; cold offline load.
- Step 3: card shows only before the show; default tab per state, including a waitlisted-only
  exhibitor afterwards.
- Step 4: every action reachable today stays reachable from both views (assert the call); multi-dog
  check-in and retry; an exhibitor with entries and an offer still sees the notice; a wait list
  place alone still shows.
- End to end: phone walk at 320px and 390px, light and dark, over the four tabs.

## Not included

- The public show page for visitors with no entry.
- Desktop layout beyond a two-column Schedule and Show Info (mockups were phone first).
