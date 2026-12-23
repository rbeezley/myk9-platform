# Support: read-only account snapshot on the ticket (MYK9-2399)

> **Status:** Active

Tracking: MYK9-2399. Later step: MYK9-3417 (full "View as user" screens, post-launch).

## Goal

When Julieanne, Laura or an exhibitor writes in with "did my entry go through?", the operator
sees that person's entries, payments, waitlist places and account facts on the support ticket,
read-only, without asking for a screenshot.

Owner decisions:

- 2026-11-25: yes to a read-only view, enforced on the server, every look logged, the person
  told on their ticket.
- 2026-12-23 (decision card): "Snapshot now, real screens later". Codex's security review of the
  full viewer said "revise before implementation" (project signing key, isolated memory-only
  viewer, reviewed read list); that work is MYK9-3417 with Codex's conditions attached.
- Defaults Codex endorsed and this plan uses: operator (site admin) only, started from a ticket
  only, the note posted automatically, no copy kept on the operator's device.

## Non-goals

Showing the person's actual screens or layout, acting for them, changing any of their data, card
details (the app holds none), club-secretary use, an admin log page (the table is queryable; a page
can come with MYK9-3417).

## Duplication question

Does this duplicate an existing page? No. No admin surface lists one person's entries, payments
and waitlist places across shows: the secretary entry pages are per show, and the admin user
record shows dogs and roles only. The snapshot links to the user record for dogs and roles
instead of repeating them in full.

## What exists on main (checked 2026-12-23, `f254c4b6`)

- `support_tickets(owner_id -> auth.users)`, `support_ticket_messages(is_from_operator,
is_private_note)`; `trg_notify_support_message` pushes and emails every non-private message to
  the owner, so the automatic note reaches them the same way a reply does.
- `view_authenticated_entry_results` (owner `postgres`, `security_invoker=false`) is what My
  Shows reads; it resolves `is_own_entry` from `auth.uid()` and masks unreleased results.
- `stripe_orders_select` and `waitlist_entries_select` scope own rows through
  `get_my_person_id()`, `my_entry_payment_link_session_ids()` and `exhibitor_profiles.auth_user_id`.
- `is_site_admin()` is the operator check used by 526 policies. The `admin:impersonate_user`
  permission exists but no role holds it, so it is not used here.

## Design

### One server function, read-only for the person's data

`public.open_support_account_snapshot(p_ticket_id uuid) returns jsonb`, SECURITY DEFINER,
`search_path = ''`, EXECUTE to `authenticated` only (and refused inside unless site admin).

1. Refuse unless `auth.uid()` is a site admin; refuse an unknown ticket and the operator's own
   ticket.
2. Take a per-ticket advisory lock. If this ticket has no earlier look, insert the note as an
   operator reply (not private): "Richard from myK9 viewed your account to help with this
   question. The view is read-only, so nothing was changed." (operator's first name from
   `people`).
3. Append a row to `support_account_views` (operator, viewed user, ticket, time, note id).
4. Switch `request.jwt.claims` (transaction-local) to the ticket owner, read, and switch back, so
   the reads resolve "own" exactly as the person's own requests do:
   - entries from `view_authenticated_entry_results where is_own_entry` (same masking as My
     Shows), shows starting from 60 days ago, newest first, at most 200 rows;
   - waitlist places: own `waitlist_entries` (not declined or expired), with class and show names;
   - payments: own `stripe_orders` by the same predicate as `stripe_orders_select` without its
     admin branch, last 20;
   - unfinished carts: own `entry_carts` with status `active`, last 30 days;
   - account: name, email, dogs owned (call names), active roles, last sign-in.
5. Return `{ viewed_user, entries, waitlist, payments, carts, account, loaded_at }`.

Only the note and the log row are written; the person's data is only read. No token for the
person is ever made, so GoTrue, Storage, Realtime and edge functions are untouched.

### The log

`public.support_account_views(id, ticket_id, operator_id, viewed_user_id, viewed_at,
note_message_id)`: RLS on with deny-all for `anon`/`authenticated`, no client grants, written only
by the function. A trigger refuses UPDATE and DELETE (append-only). No foreign keys, so deleting
a ticket or an account cannot rewrite the log.

### The panel

On the Support Inbox ticket, a "View account" button opens the snapshot beside the thread
(desktop) or below it (phone): heading "Julie Morgan's account" with a READ-ONLY tag, "Loaded 9:16
AM" and Refresh; sections Entries, Waitlist, Payments, Not paid yet, Account; a link to the admin
user record. Status words come from the app's existing status vocabulary, not new strings. The
panel keeps the result in React state only; nothing is persisted. Mockup:
`/mnt/project-files/myk9-2399/mockup-snapshot.png`.

## PR split

1. **Migration + SQL test**: table, trigger, function, grants; Codex review (migration and
   security), then Richard's typed "push migration".
2. **Panel** on the Support Inbox ticket + service wrapper + unit tests; Codex review. Merges after
   the push.

## Testing

- Behavioral SQL test (`support_account_snapshot_test.sql`, CI): a non-admin is refused; an
  unknown or own ticket is refused; the first look posts exactly one non-private note and later
  looks post none; each look appends one log row; UPDATE/DELETE on the log fail even for the
  owner role; the snapshot returns the owner's own entry and not another person's entry in the
  same show; claims are back to the operator after the call; no row of the person's tables changes.
- Unit tests for the panel: sections render from a fixture, empty states, the refusal message.
- After deploy: open a test ticket from a seeded exhibitor and compare the snapshot with that
  exhibitor's My Shows.
