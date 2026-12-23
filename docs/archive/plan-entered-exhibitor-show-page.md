# Entered exhibitor show page (MYK9-3365)

> **Status:** Complete

Redesign of what an entered exhibitor sees at `/shows/:id`. The owner approved the "blend"
direction with refinements on 2026-12-22. The owner saw the
revised mockups and answered the decisions below before any app code was written.

Mockups: https://claude.ai/artifact/88GzXPNDanoSeFsawu2q6s

## Out of scope

The secretary and club-admin workspace, the public landing and premium pages, and any
new navigation.

## What the page does today (audit of main `30dbb489`)

- Class rows are links only. On the trial's day they open Ringside; otherwise they open My
  Shows with nothing selected. Every entry action lives on My Shows.
- Details has no premium download, refund policy or accommodations. The first two exist only
  on the public landing, which an entered exhibitor no longer sees.
- Waitlist places and offers are not loaded.
- Dog photos are on the device but not mapped into this page's rows.
- No offline indicator.
- An exhibitor with only waitlist places or withdrawn entries gets the public landing.

## Build rules

- **One entry-action surface, two places.** The class sheet opens the dialogs My Shows already
  uses (`MyShowClassRowTools`, `ClassDoorSheet`, `LeaveClassDialog`, `CheckInStatusDialog`,
  `EntryEditDialog`, receipts). The page reads the same data as My Shows, filtered to one
  show. No second implementation of any rule.
- Offline-first: entries and dogs come from the replica. Anything read from the server says
  when it cannot be confirmed.
- Ring shows only when posted. Times are never inferred. Results show only once released.
- Public style affects the header accent only.

## Class sheet: what each state may do

Each rule is the one My Shows and the server already apply; the sheet adds none. Server-backed
actions need a connection and say so when there is none. Every destructive action confirms
with the dog, class, trial and refund wording.

| Row state                        | Actions offered                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accepted, entries open           | Details, move to a different class, change handler or jump height, requirements, payment and receipt, message secretary, withdraw from this class                               |
| Accepted, entries closed         | As above, but no handler or height change; class change only if the club allows it after close                                                                                  |
| Trial day, not yet at the ring   | Check in (if the club allows self check-in), change or leave the class, details, receipt                                                                                        |
| At gate, called, in ring, or run | Checked in, at gate or called: change check-in, pull (the dialog greys what the server refuses), no class change. In ring or run: no pull or class change. Result once released |
| Pending review                   | Details, change handler or jump height, payment and receipt, withdraw from this class. No class change                                                                          |
| Offered spot (online)            | Review price and pay (opens My Shows), decline, details. Claim time and zone shown; nothing payable once expired or unconfirmed                                                 |
| Offered spot (mail-in)           | Details only, with "pay the club directly". No pay or decline                                                                                                                   |
| Waitlisted                       | Details, leave the waitlist (only while waiting)                                                                                                                                |
| Withdrawn or pulled              | Details, payment, refund status and receipt                                                                                                                                     |

## Phases (one PR each, in order)

| #   | Change                                                                                                                                      | Main files                                                                       | Tests first                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | Status and action rules as one tested model (state, phase, deadline, connection, release)                                                   | new module over the My Shows rules                                               | every row of the table above                                                                   |
| 2   | Header with the style accent; dog groups with photo, paw placeholder, name link, By dog / By day; class sheet with the existing dialogs     | `ShowExhibitorView`, `tabs/MyEntriesTab`, `DogEntriesSection`, `MyShowClassRow*` | grouping, default view, kept choice, each action matches My Shows                              |
| 3   | After-entry confirmation, waitlist places and offers, who gets this page                                                                    | `useMyWaitlistEntries` (add show id), audience rule                              | pending never called entered; counts derived from the submission; expired offers never payable |
| 4   | Show day: compact header, live call above scheduled time, ring, check-in, conflict report, Ringside beside the call, offline wording        | `WhereToBe`, `TodayPanel` model                                                  | call and next run on one 390x844 screen; offline shows "last known", never a current call      |
| 5   | Results (yours, dog filter, medals, qualified mark, preliminary note, whole show) and Details (collapsible, adds premium and refund policy) | `results/ShowResultsTab`, `ExhibitorDetailsTab`                                  | nothing before release; private entries stay private; online-only reads fail visibly           |

Step 2 ships as two pull requests. 2a is the dog groups, By dog / By day and the class actions,
which open as a bottom sheet; By day is still the "Where to be & when" list until step 4. 2b is the
header's style accent.

Owner decision, 2026-12-22 (during phase 3 review): an offered spot or wait-list place is not
managed on this page. The page says so and links to My Shows, the one place to pay, decline or
leave. The class sheet's three offer and waitlist rows below do not apply here.

The after-entry confirmation ships with phase 3. Its wording is driven by entry state:
submitted, accepted, waitlisted, payment needed, or mixed. A pending entry is never called
entered.

## Decisions for the owner

| Question                                                                | Recommendation                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Manage classes on this page, or link to My Shows?                       | On this page, through the same dialogs.                                                 |
| The offer notice: pay here, or open the one payment button on My Shows? | Open My Shows, keeping the 2026-12-20 rule of one payment button.                       |
| Show the offer amount before the price review?                          | Not at first. The app does not load it, so say "You will see the total before you pay". |
| Build a new "two classes may overlap" warning?                          | Not at first. Offer "Report a conflict" with today's check-in status.                   |
| Do exhibitors with only a waitlist place or offer get this page?        | Yes.                                                                                    |
| Accommodations on Details?                                              | Leave out until it is stored as show data.                                              |

## Data and dependencies

- No migration is needed.
- New reads on this page: waitlist entries (plus show id), premium and policy sections, dog photo.
- Club logo is left out of show reads on purpose (large values); read it from the replicated
  club row and check on a real phone.
- Depends on the dog page redesign (MYK9-3358) for the shared missing-photo component.
- The Poster and Magazine public styles are being redrawn in another task; match the header
  accent to whichever is current when phase 2 is built.

## Testing

Per phase: unit and component tests above, the related tests, `pnpm typecheck` and lint (CI runs
the full suite), then a browser walk at 1440x900 and 390x844 with an exhibitor holding several dogs, one dog,
a waitlist place and a show-day entry, including offline. Codex review per the project rule.
Show freeze dates in `CLAUDE.md` apply.
