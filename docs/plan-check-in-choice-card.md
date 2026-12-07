# Check-in choice card on Show Desk (MYK9-2829)

> **Status:** Active

The pilot for answering a Needs Attention item in place. When the selected class on Show Desk has
dogs not checked in, its panel asks the question and offers three choices. The secretary no longer
has to leave for the Check-in desk to do the common thing.

Mockups (owner-approved direction, Variation 3a):
https://claude.ai/artifact/BEzQiqdGSJsmFkWTMmehb9

## Owner decisions (2026-12-06, recorded on MYK9-2829)

1. **Variation 3a.** The class card in the 300px rail gets one short count line. The choices open
   at the top of the selected class's panel. No buttons on the card: "that card is too small, and
   it will just be too much."
2. **No "Recommended" pill.** The recommended choice is listed first and is the filled button.
3. **"All N are here" stays.** "It's a nice one-click to do the whole class."
4. **Design first.** Nothing is implemented until the owner approves this plan.

## What the secretary sees

On the class card (`CockpitScheduleRow.tsx`), nothing changes: it already says "N of M not checked
in" for a class that has not started (see Phase 0 and 1 below).

At the top of the selected class's panel, above the entries table, for a class that has not
started and only for someone who can change check-in:

- Heading: `5 dogs aren't checked in`, or `1 dog isn't checked in`. **[EXPANDED]** The mockup's
  ", and this class is next" is dropped from the pilot: the cockpit has no "next class" value today
  (verified: nothing in `scheduleCardStatus.ts` or the model computes one), and inventing one is
  scope this plan does not carry.
- A line naming them, up to five call names, then "and N more".
- **Pick who's here** (filled, first). Opens a tick list of the waiting dogs with armband, call
  name and handler, a "Tick all" link, and a `Check in N dogs` button. Unticked dogs stay as they
  are.
- **All N are here.** Checks in every waiting dog in the class in one tap.
- **Open Check-in desk.** The existing link, filtered to not checked in.
- **Not now.** Hides the card for this class until the page is reopened. The card line stays.
  **[EXPANDED]** Held in component state keyed by class id, so it survives selecting another class
  and coming back, and is not written to storage.
- **[ADDED]** A long class: the tick list scrolls inside the card at about eight rows, so the
  `Check in N dogs` button never leaves the screen.
- **[ADDED]** On a phone the panel stacks under the schedule as it does today; the three choices
  wrap to one per row at full width. No bottom sheet.

After either write: a quiet line, `3 dogs checked in`, with **Undo**. No confirmation dialog
(`docs/INTENT.md`: no confirmation for routine actions). Offline, the same line reads "Saved on
this device. It sends itself when you're back online." No error, no spinner.

**[ADDED] How long Undo lasts.** [CORRECTED as built] Undo is not timed: a timer that expires
mid-reach is a show-day trap. It re-reads each dog from the device's replica when pressed and puts
back only dogs still checked in AND still editable under the desk's own rule
(`deskStatusEditableFor`), so a dog scored or moved on since is left alone. Dogs that could not be
read, or did not go back, stay offered for retry. The line is announced through the existing polite live region in `useClassCheckIn`.

**[ADDED] The card does not add to "N issues".** The red dot and count on the class card
(`attentionCount`) stay as they are. Dogs not yet checked in an hour before a class is normal, not
an issue; counting them would turn every class red each morning.

## Duplication question

_Does this duplicate an existing page? If so, why is duplication justified instead of a link?_

It does not add a page, a route or a second write path. Check-in already has two doors on Show
Desk: the Check-in desk, and the per-dog Check-in cell in the class table (MYK9-1797), which
opens the desk's own picker. This adds a per-class shortcut that calls the same write. The link to
the Check-in desk stays as a choice. The desk's "Check in all N dogs" is per exhibitor; this is per
class, which is how the secretary thinks when a class is about to start.

Phase served (INTENT.md, six phases): **The day**, home **Overview cockpit**.

## What already exists (verified in code)

| Need                        | Existing piece                                                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Offline-safe check-in write | `useCheckInDeskActions().setStatus(subject, entryIds, status)`, over `updateReplicatedCheckInStatus`, bounded by `dispatchBulk`    |
| The class panel's use of it | `useClassCheckIn` in `FocusedClassEntries.tsx`, which already holds the class's entries, `canChange` and each row's `deskEditable` |
| Who counts as waiting       | `countEntriesWaitingCheckIn` in `showDeskPendingSignals.ts` (run-order-eligible, no status, trial is today)                        |
| Which rows may be changed   | `deskEditable` / `lockedReason` on `SecretaryCockpitClassEntry`, decided by the desk's own rules                                   |
| The link                    | `getCheckInDeskHref({ showId, notCheckedIn: true })`                                                                               |
| Partial failure wording     | `setStatus` already reports "Checked in 3 of 5"                                                                                    |

There is no Undo for a bulk check-in today. Undo here is `setStatus(…, appliedIds, 'no-status')`
on exactly the ids the write applied, through the same path.

## Phases

Each phase is independently verifiable. One PR; this is not money work and adds no migration.

### Phase 0 and 1: dropped, already built [CORRECTED while implementing]

Reading the cockpit again before coding: the class card already says "N of M not checked in" for a
class that has not started (`nextStep` in `scheduleCardStatus.ts`, from `countClassEntries`). So
no count line is added, and the show-wide pill's predicate is left alone: the card and the panel
read the cockpit's own `notCheckedIn` flag, which is the same set the card line counts.
Adding a second line would have been the duplicate this phase set out to avoid.

### Phase 2: the shared choice component

- `InlineChoiceCard`: a heading, an optional detail line, 2 to 4 choices where the first is the
  filled button, an optional quiet dismiss. Presentation only; it knows nothing about check-in.
  Base UI via shadcn, 44px targets, real `<button>`s. This is what later items (entry review,
  waitlist) reuse.
- Tests: first choice is the primary; keyboard order; dismiss.

### Phase 3: the check-in card in the class panel

- `ClassCheckInChoice` in the cockpit folder, rendered by `FocusedClassEntries.tsx` when
  `canChangeCheckIn` and at least one waiting row is `deskEditable`. Locked rows are left out of
  both the count and the write, and said in one line ("2 can't be changed here").
- "All N are here" and "Check in N dogs" call `setStatus(className, ids, 'checked-in')`.
- The result line with Undo; Undo writes `'no-status'` to the applied ids only, after re-reading
  the replica (`readStoredCheckInFacts`) and applying `deskStatusEditableFor`. A dog ringside has
  moved on since (in the ring, scored) is skipped.
- [CORRECTED as built] "Not now" is kept per class in `checkInDismissalStore` (zustand), because
  the entries table is rebuilt when a completed class is visited and component state was lost.
- Value-sensitive, so assertion first: `expect(setStatus).toHaveBeenCalledWith('Container Novice A', [ids], 'checked-in')`
  red before the implementation, for all three of all / picked / undo.
- Keep `FocusedClassEntries.tsx` (433 lines) under 500: the new component is its own file.

**[ADDED] When a write fails.**

- Some applied, some not: the existing "Checked in 3 of 5" alert shows; the dogs that did not apply
  are still waiting, so the card stays with the new count and the same choices are the retry. Undo
  covers only the three.
- None applied: the existing "Couldn't check in … Try again." alert; the card is unchanged.
- Undo fails in part: same alert wording through the same hook; Undo stays offered for the rest.
- A dog checked in by someone else while the tick list is open drops out of the list on the next
  entries read; a write that includes it anyway sets the status it already has.
- Entries unread: no card (an unknown count is never an empty card), matching the card line.

**[ADDED] Online or not** comes from `useIsOnline` (`@/hooks/useNetworkStatus`), which
`ClassCheckInCell` already uses. It changes only the wording of the result line, never whether the
write is attempted.

### Phase 4: the show-wide pill

- No change to the "Check in N entries" pill or its link. Decide after the mock show whether the
  pill is still needed once every class asks its own question. (Owner question, not built here.)

## Testing phase

- Unit and component tests named in each phase, with the custom render from `testUtils.tsx`.
- Offline: a component test with the replicated write succeeding while offline shows the "Saved on
  this device" line, and a failed write shows the existing "Checked in 3 of 5" wording.
- `pnpm typecheck`, `pnpm lint`, `pnpm vitest run --sequence.shuffle` once before pushing, and
  `pnpm qa:code-quality-ratchet`.
- Playwright: one spec on the Show-day fixture. Select a class, pick two dogs, check them in, see
  the card line drop by two, Undo, see it return. Laptop and phone widths.
- Acceptance labels on the issue: `verify:browser`, `verify:offline`.

## Permissions [ADDED]

No new permission and no RLS or grant change. The card shows only where the per-dog Check-in cell
is already editable: `canChangeCheckIn`, which `SecretaryCockpitFocusedClass.tsx` sets from
`canManageShow`. Someone who cannot change a dog's status today sees the card line but no choices.
Test: with `canChangeCheckIn` false the choice card does not render.

## Performance [ADDED]

The card line needs a count per class. Derive all of them in one pass over the entries the cockpit
already holds, into a map by class id, beside `buildAttentionCountByClass`; never filter the entry
list once per card. No new query and no new replicated table.

## Rollout and rollback [ADDED]

- No migration, no edge function, no feature flag. It reaches production only on the next
  **Deploy myK9Show** run, which needs the owner's words.
- Rollback is reverting the one PR. No data shape changes, so nothing to undo in the database: a
  check-in written by the card is an ordinary check-in status.
- Not deployed before the mock show unless the owner asks; if it is, it should be walked on the
  Show-day fixture first.

## Risks

- **Checking in a dog who is not there.** Accepted by the owner for the one-tap; Undo is the guard,
  and "Pick who's here" is first.
- **Two secretaries, or ringside, at once.** Writes go through the replicated path per entry, so a
  second tap is the same status. Undo skips rows that have moved on.
- **Panel height on a 15-inch laptop** (MYK9-1989). The card is two lines plus one row of buttons,
  and "Not now" removes it. Check against that issue's screenshot before merge.
- **Scoring and money.** Untouched. Check-in status only.

- **[ADDED] Convergence.** `FocusedClassEntries.tsx` and the cockpit have had several fixes this
  week (MYK9-2693, MYK9-2805). Run `pnpm qa:inflight` before starting and stop if another branch is
  in these files.

## Validation Profile [ADDED]

- Risk: high
- Validation: full
- Rationale: it calls the offline replicated check-in write from a new place and touches more than
  three production files on the show-day surface, so it takes the full ladder and the independent
  (Codex) review.

## Non-goals

- The other Needs Attention items (entry review, waitlist, class changes, publish blockers). Each
  is its own issue after this pilot.
- Any change to the Check-in desk page, the status picker, Pull or Put back.
- Removing the show-wide pill.
- **[ADDED]** A "next class" concept, and any timer or auto-dismiss.
