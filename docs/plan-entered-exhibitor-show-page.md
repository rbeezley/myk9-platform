# Entered exhibitor show page (MYK9-3365)

> **Status:** Active

Redesign of what an entered exhibitor sees at `/shows/:id`. The owner approved the "blend"
direction with refinements on 2026-12-22. No app code starts until the owner has seen the
revised mockups and answered the decisions below.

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

## Phases (one PR each, in order)

| #   | Change                                                                                                                                                                         | Main files                                                    | Tests first                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | Header with the style accent; My Entries as dog groups with photo, paw placeholder, name link, By dog / By day (By day by default on a trial day, the exhibitor's choice kept) | `ShowExhibitorView`, `tabs/MyEntriesTab`, `DogEntriesSection` | grouping, default view, kept choice, one-dog layout                        |
| 2   | Class sheet with every existing action                                                                                                                                         | new sheet, reuses `MyShowClassRow*` dialogs                   | each action's window and refusal matches My Shows for the same row         |
| 3   | Show day: next run card, ring, check-in, live call above scheduled time, offline banner and stale wording                                                                      | `WhereToBe`, `TodayPanel` model                               | call outranks time; offline never shows a call as current                  |
| 4   | Details as collapsible sections, adding premium and refund policy                                                                                                              | `ExhibitorDetailsTab`, `_shared/landing` sections             | each section present; online-only reads fail visibly                       |
| 5   | Results: your results, dog filter, medals, qualified mark, whole-show section                                                                                                  | `results/ShowResultsTab`                                      | nothing before release; preliminary labelled; private entries stay private |
| 6   | Offers and waitlist places; who gets this page                                                                                                                                 | `useMyWaitlistEntries` (add show id), audience rule           | expired or unconfirmed offers never payable                                |

The after-entry confirmation ships with phase 1. Its wording is driven by entry state:
submitted, accepted, waitlisted, payment needed, or mixed. A pending entry is never called
entered.

## Decisions for the owner

| Question                                                                | Recommendation                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Manage classes on this page, or link to My Shows?                       | On this page, through the same dialogs.                                                 |
| The offer notice: pay here, or open the one payment button on My Shows? | Open My Shows, keeping the 2026-12-20 rule of one payment button.                       |
| Show the offer amount before the price review?                          | Not at first. The app does not load it, so say "You will see the total before you pay". |
| Build a new "two classes may overlap" warning?                          | Not at first. Keep the existing Conflict check-in status.                               |
| Do exhibitors with only a waitlist place or offer get this page?        | Yes.                                                                                    |
| Accommodations on Details?                                              | Leave out until it is stored as show data.                                              |

## Data and dependencies

- No migration is needed for phases 1 to 5.
- New reads on this page: waitlist entries (plus show id), premium and policy sections, dog photo.
- Club logo is left out of show reads on purpose (large values); read it from the replicated
  club row and check on a real phone.
- Depends on the dog page redesign (MYK9-3358) for the shared missing-photo component.
- The Poster and Magazine public styles are being redrawn in another task; match the header
  accent to whichever is current when phase 1 is built.

## Testing

Per phase: unit and component tests above, `pnpm typecheck`, the whole suite shuffled once,
then a browser walk at 1440x900 and 390x844 with an exhibitor holding several dogs, one dog,
a waitlist place and a show-day entry, including offline. Codex review per the project rule.
Show freeze dates in `CLAUDE.md` apply.
