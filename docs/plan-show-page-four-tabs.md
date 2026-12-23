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

Card and default tab:

| State           | Card                                                             | Opens on   |
| --------------- | ---------------------------------------------------------------- | ---------- |
| Before the show | Days until it starts, run count, entry close date, Directions    | My Entries |
| Show day        | Today, "N classes not checked in" (jumps to the first), Ringside | My Entries |
| Completed       | N of M runs qualified and placements, from released results only | Results    |

A show with only a wait list place or offer still opens on My Entries. A state whose data has not
loaded shows no count, never a zero.

## Rules

- Judge: named once on the element heading; on a class only when it differs. Reuse whatever
  "Show each class's judge to exhibitors" ships rather than a second helper.
- Ring: from `classes.ring`, only when posted. `ClassInfo.ring` is hard-coded `0` today.
- No class on a past trial day reads "Upcoming" (MYK9-3464, fixed separately; reuse its rule).
- Offline-first: every tab reads what the page already reads through replication. No new direct
  Supabase reads.
- Removed from this page: the Today panel, "My run schedule" intro, the facts strip, the second
  "entries closed" line, the Classes view filter and Cards / Table switch.
- Deleted when unused: `ClassCard`, `ClassesTabToolbar`, `classesTabColumns`, `classesTabViews`,
  `useClassesTabScope`. `TodayPanel` stays, since My Shows uses it.

## Steps (one PR each)

1. **Four tabs.** New ids `schedule` and `info`; `details` and the older `overview`, `trials`,
   `classes` links redirect (`#trials`, `#classes` to `schedule`). Move today's content into the
   tabs without redesigning it. Sticky tabs. Remove the facts strip and closed line.
   Files: `showManagementSections.ts`, `ShowDetailsPage.tabDefs.ts`, `ShowExhibitorView.tsx`,
   `ExhibitorDetailsTab.tsx` (becomes Schedule and Show Info), `MyEntriesTab.tsx` links.
2. **Schedule.** New day / trial / element list with search, Mine only, judge and ring rules.
   Delete the old Classes pieces.
3. **My Entries.** Drop the Today panel and intro, keep its check-in (`DayCheckInActions`), give
   By day rows the same class actions as By dog, show armbands.
4. **Card and Results.** The three-state card, default tab per state, results order.

Step 1 starts after the header work (MYK9-3462, MYK9-3428) merges, since both edit
`ShowExhibitorView.tsx`. "Add classes offered to show details" (MYK9-3429) moves with the tabs.

## Testing

Each step: tests first for the value that matters, `pnpm vitest related <changed> --run`
(shuffled once), typecheck, lint, code-quality ratchet, Codex review.

- Step 1: every old `?tab=` and `#` link lands on the right tab; signed-in and Ringside-only
  viewers see the right tabs; update e2e specs that click "Details".
- Step 2: grouping and judge-once over a two-day, four-trial fixture; search finds a class on a
  day and trial that are not selected; past-day classes; cold offline load.
- Step 3: every action reachable today stays reachable from both views (assert the call);
  check-in works with the panel gone; a wait list place alone still shows.
- Step 4: card per state; unresolved reads show no count; unreleased results never counted.
- End to end: phone walk at 320px and 390px, light and dark, over the four tabs.

## Not included

- The public show page for visitors with no entry.
- Desktop layout beyond a two-column Schedule and Show Info (mockups were phone first).
