# Support: the account summary on the ticket (MYK9-2399)

> **Status:** Active

Tracking: MYK9-2399. Later step: MYK9-3417 (full "View as user" screens, post-launch).

## Goal

When Julieanne, Laura or an exhibitor writes in with "did my entry go through?", the operator
sees that person's entries, waitlist places, unpaid carts, payments and emails from the support
ticket, read-only, without asking for a screenshot.

## Owner decisions

- 2026-11-25: yes to a read-only view, enforced on the server.
- 2026-12-23 (decision card): "Snapshot now, real screens later". The full viewer is MYK9-3417,
  with the conditions from Codex's security review (project signing key, isolated memory-only
  viewer, reviewed read list).
- 2026-12-23 (decision card): "Reuse it on the ticket". The user record's Support tab already has
  an account summary (MYK9-2400). Show that summary on the ticket and add waitlist places and
  unpaid carts to it. No migration, no new server function, no note to the person. The earlier
  snapshot function (PR 5738) was closed unmerged.

## Non-goals

The person's actual screens (MYK9-3417), acting for them, changing any of their data, an access
log, a note to the person, club-secretary use.

## Duplication question

Does this duplicate an existing page? No: it mounts the existing `PersonSummary` on the ticket
instead of building a second summary. The two new sections (waitlist places, unpaid carts) live in
that summary, so the user record's Support tab gains them too.

## Design

- `pages/admin/TicketAccountSummary.tsx`: an "Account summary" card under the ticket thread. It
  opens on request (the summary reads each show's Financial Report, too much for every ticket
  click) and renders `PersonSummary` for `ticket.ownerPersonId` and `ticket.ownerEmail`. A ticket
  whose owner has no person record says so.
- `features/support/personSummary/usePersonOpenItems.ts`: open `waitlist_entries` (waiting,
  offered) handled by the person, on their dogs, or joined from their exhibitor profile (a mailed
  draw entry keyed by a secretary has no profile, MYK9-3072); and their profile's `entry_carts`
  (active or expired) that hold at least one item, 50 each. Read with the site admin's own row
  access: `entry_carts_policy` and `exhibitor_profiles_select` admit `is_site_admin()`, and
  `waitlist_entries_select` admits every show through `entry_enrollment_select_show_ids()`'s
  site-admin arm (checked on prod 2026-12-23).
- `PersonOpenItems.tsx`: two summary sections, each with its own failure line ("not the same as
  having none") and a no-account notice. Waitlist rows link to the show's Entry Forms waitlist tab.
  A cart line says "not paid", "checkout started, not paid" or "hold expired, not paid".
- Read-only by construction: only selects; the Support Inbox route is site-admin only.

## Testing

- Unit: `PersonOpenItems.test.tsx` (rows, links, failure, no account, empty, cart states,
  row mappers); `TicketAccountSummary.test.tsx` (closed by default, opens the summary for the
  owner, no person record); existing `PersonSummary`, `SupportInboxPage` and
  `UserEditPanel.supportTab` tests.
- After deploy: open a real ticket in the Support Inbox as the site admin, open the summary, and
  compare its waitlist and cart lines with the person's My Shows.
