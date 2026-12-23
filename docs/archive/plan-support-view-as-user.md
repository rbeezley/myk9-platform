# Support: the account summary on the ticket (MYK9-2399)

> **Status:** Complete

Tracking: MYK9-2399. Later step: MYK9-3417 (full "View as user" screens, post-launch).

## Goal

When Julieanne, Laura or an exhibitor writes in with "did my entry go through?", the operator
sees that person's entries, waitlist places, payments and emails from the support
ticket, read-only, without asking for a screenshot.

## Owner decisions

- 2026-11-25: yes to a read-only view, enforced on the server.
- 2026-12-23 (decision card): "Snapshot now, real screens later". The full viewer is MYK9-3417,
  with the conditions from Codex's security review (project signing key, isolated memory-only
  viewer, reviewed read list).
- 2026-12-23 (decision card): "Reuse it on the ticket". The user record's Support tab already has
  an account summary (MYK9-2400). Show that summary on the ticket and add waitlist places and
  unpaid carts to it.
- 2026-12-23 (coordinator, at the review convergence stop): unpaid carts left out. Two review
  rounds found cart pricing and payment wording wrong (an unpriced cart reads $0.00; a paid cart
  can stay "active" until Stripe's webhook lands), and the entries and payments sections already
  answer "was I charged?". Easy to add back later. No migration, no new server function, no note to the person. The earlier
  snapshot function (PR 5738) was closed unmerged.

## Non-goals

The person's actual screens (MYK9-3417), acting for them, changing any of their data, an access
log, a note to the person, club-secretary use, unpaid carts.

## Duplication question

Does this duplicate an existing page? No: it mounts the existing `PersonSummary` on the ticket
instead of building a second summary. The new waitlist section lives in
that summary, so the user record's Support tab gains them too.

## Design

- `pages/admin/TicketAccountSummary.tsx`: an "Account summary" card under the ticket thread. It
  opens on request (the summary reads each show's Financial Report, too much for every ticket
  click), looks up the owner's person record itself (a failed lookup offers a retry and is never
  read as "no person record"), and renders `PersonSummary` for it.
- `features/support/personSummary/usePersonWaitlist.ts`: open `waitlist_entries` (waiting,
  offered) handled by the person, on their dogs, or joined from their exhibitor profile (a mailed
  draw entry keyed by a secretary has no profile, MYK9-3072), 50 at most. Same select and mapper
  as My Shows (`useMyWaitlistEntries`), and My Shows' offer rules (`waitlistOfferState`): a
  mail-in offer has no deadline, an elapsed online offer is "being checked", deadlines show in
  the trial's zone. Read with the site admin's own row access: `waitlist_entries_select` admits
  every show through `entry_enrollment_select_show_ids()`'s site-admin arm (checked on prod
  2026-12-23).
- `PersonWaitlist.tsx`: the section, with its own failure line and the dog list's failure.
  Rows link to the show's Entry Forms waitlist tab.
- Read-only by construction: only selects; the Support Inbox route is site-admin only.

## Testing

- Unit: `PersonWaitlist.test.tsx` (rows, links, failures, empty, offer wording by My Shows'
  rules); `TicketAccountSummary.test.tsx` (reads nothing until opened, owner summary, no person
  record, failed lookup); existing `PersonSummary`, `SupportInboxPage` and
  `UserEditPanel.supportTab` tests.
- After deploy: open a real ticket in the Support Inbox as the site admin, open the summary, and
  compare its waitlist lines with the person's My Shows.
