# Merge two records for the same person (MYK9-2560)

> **Status:** Active

A design plan, with no code. When one person ends up with two `people` records (she signed up twice,
or a secretary typed her in before she made an account), a site admin can fold one record into the
other. Her dogs, entries, roles, judge records and payment history then live on one record, and she
signs in to one account.

Today nothing merges two people, and the owner fixes duplicates by hand (MYK9-2560). The defences that
stop new duplicates already exist: Create User reports a duplicate, and the secretary's Add Person has
a duplicate check (MYK9-2253, MYK9-2503). A "possible duplicates" list was offered and not chosen; it
stays out of scope.

## Owner decisions

1. **2026-12-08: design plan first.** Nothing is built until the owner approves this plan.
2. **2026-12-08, by decision card:**
   - **D1. Who can merge: site admins only.**
   - **D2. Two sign-ins: keep one, turn the other off** (switched off, not deleted, so undo works).
   - **D3. Tell the person: email both addresses.**
   - **D4. Shows under way: wait until after the show.**

3. **2026-12-08, by decision card:**
   - **D5. Consent: when both records have a sign-in, she asks; contact-only records need no ask.**
   - **D6. How she asks: through the support form.** No self-service screen.
4. **2026-12-08: plan approved.** Phase issues filed: MYK9-2883 to MYK9-2887.

## The data today (checked against the live database, 2026-12-08)

- `people` holds 64 live records; 43 have a sign-in (`people.auth_user_id`, unique). **One record has
  at most one sign-in.** This is the hardest fact for a merge: two sign-ins cannot both point at one
  record without a schema change.
- `people.email` is unique among live records (`lower(email)`, where `deleted_at` is null). Two
  duplicates of one person therefore always have different emails, or one has none.
- Duplicate names today: one person with 3 sign-in records, a test name with 4, and one contact-only
  name with 2 records and no sign-in. So both shapes, "two sign-ins" and "contact-only", are real.
- **55 foreign keys point at `people.id`**, and **50 at `auth.users.id`** from `public`. Another 22
  person-like `uuid` columns have no foreign key at all (for example `cart_fulfillments.exhibitor_id`,
  `entry_score_audit.actor_person_id`, `user_roles.auth_user_id`, `push_subscriptions.user_id`).
  The merge must cover all three groups, not only the foreign keys.
- Money is attached to **entries** (`stripe_payment_intent_id`, `payment_status`, `refund_*`) and to
  **carts** (`entry_carts` → `exhibitor_profiles`, `cart_fulfillments`). It is not attached to the
  person directly, except `stripe_customers` (unique per person and mode) and entitlement grants.
- People and entries are replicated to devices for offline work (`@myk9/replication`). Devices pull
  changes by `updated_at`, so every row the merge changes must get a new `updated_at`.
- People are only soft-deleted, through the one delete path (`features/delete`, migration
  20261001214300); a trigger refuses direct writes to `deleted_at`.

## Words used here

- **Kept record:** the `people` row that survives.
- **Merged record:** the row folded into it. It is never hard-deleted: it is soft-deleted and gets a
  new column `merged_into_id` pointing at the kept record.
- **Kept sign-in / other sign-in:** the two `auth.users` rows, when both records have one.

## How a merge starts [D5, D6]

**Nothing scans for duplicates.** A "possible duplicates" list was offered and not chosen. A
duplicate comes to light in one of two ways: the person tells us ("I have two accounts"), or an admin
or secretary notices two records while looking someone up.

**One account already holds every role.** A person's roles are the union of their `user_roles` rows:
the same sign-in is an exhibitor, a secretary for one club and a judge at once, and the account page
lists each role. Nobody needs a second sign-in to act in a second role. Some people may still keep
one on purpose, most likely a shared club address (for example `secretary@club.org`) that passes to
the next secretary. Merging that into a personal account would hand the club's role to the wrong
person when the job changes hands. So the merge never assumes two sign-ins are a mistake.

Decided:

- **Consent [D5].** When **both** records have a sign-in, a merge runs only when the person asked
  for it, and the admin records where she asked (the support ticket, or the email) in the reason
  field. When one or both records are **contact-only** (typed in by a secretary, no sign-in), the
  admin may merge without asking; the email [D3] tells her.
- **How she asks [D6].** Through the support form that already exists ("I have two accounts"),
  naming both emails. The admin checks it is her (replying to both addresses) and runs the merge. No
  new self-service screen.

## What the admin sees

One action on a page that already exists, not a new page. On the admin person detail page
(`PersonDetailPage` under People), a **Merge with another person…** action opens a sheet:

1. **Pick the other record.** Search by name or email, the same search the People list uses.
2. **Choose which record is kept.** Default: the record whose sign-in was used most recently, or the
   one with a sign-in if only one has one. The admin can swap them.
3. **Read the preview.** Plain sentences with counts, for example: "3 dogs, 12 entries in 4 shows,
   2 club memberships and the Secretary role for Valley Club move to Jane Smith. Jane's sign-in
   jane@example.com is kept. The sign-in jsmith@work.com is turned off." Contact details: the kept
   record's values win, and its blank fields are filled from the merged record; the preview shows
   each filled field.
4. **Blocks, if any,** in the same sheet, each with what to do (see "When a merge is refused"). The
   Merge button is disabled while any block stands.
5. **Confirm.** The admin types a short reason, then re-enters their password (the existing step-up
   check, as `admin-delete-user` uses). The result screen links to both records and offers **Undo
   this merge**.

## What moves

Every reference to the merged record is re-pointed at the kept record, in one database transaction.
The list of tables is not hand-written: the merge function reads the foreign keys from the catalog,
and a CI test fails when a new column that names a person (by foreign key or by a name in a fixed
pattern list, such as `*_person_id`, `handler_id`, `auth_user_id`) is not listed in the merge's
table map as either "moves", "dedupes" or "history, stays".

| Group                          | Examples                                                                                                                        | Rule                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dogs                           | `dogs.owner_id`, `co_owner_id`, `breeder_id`                                                                                    | Move. If the same dog exists under both records, both dogs move and the preview says "these two dogs may be the same dog"; merging dogs is a separate job and out of scope. |
| Entries and enrollments        | `entries.handler_id`, `enrollments.handler_id`, `waitlist_entries`, `entry_cart_items`                                          | Move. Armbands, scores, payment and refund fields are not touched.                                                                                                          |
| Carts and payment history      | `entry_carts.exhibitor_id`, `cart_fulfillments.exhibitor_id`                                                                    | Move to the kept exhibitor profile (see "Exhibitor profiles").                                                                                                              |
| Roles and access               | `user_roles`, `club_members`, `club_officers`, committee tables, `show_officials`, `volunteers`                                 | Move, then dedupe (below). Every role that changes hands is listed by name in the preview and written to `permission_audit_log`.                                            |
| Judge records                  | `judge_qualifications`, `judge_certifications`, `judge_assignments`, `judge_availability`, `show_passcodes`                     | Move, then dedupe.                                                                                                                                                          |
| Requests and messages          | `role_requests`, `club_access_requests`, `club_membership_requests`, `show_message_threads`, `support_tickets`                  | Move. Two message threads for the same show are combined into the kept one.                                                                                                 |
| Personal data keyed by sign-in | training journal, goals and milestones, manual results, health screenings, pedigree, favourites, calendar tokens, notifications | Move from the other sign-in to the kept sign-in, so nothing she wrote under the other account is lost.                                                                      |
| Contact and preferences        | `people_private`, `notification_preferences`, `push_subscriptions`, `fcm_tokens`                                                | Kept record wins; the merged record's rows stay with it.                                                                                                                    |
| Stripe customer                | `stripe_customers` (unique per person and mode)                                                                                 | The kept record's customer stays; the merged record's row stays with the merged record, unchanged. Saved cards on the old customer are not carried over.                    |
| Entitlements                   | `subscription_entitlement_grants`                                                                                               | Move. If both hold the same entitlement, both grants stay; the later end date applies.                                                                                      |
| History, stays                 | `activity_log`, `entry_status_history.changed_by`, `entry_score_audit`, `*_by` columns, `deleted_by`, `refund_*_by`             | Not moved. History records who acted at the time. Reports that show the actor's name keep working because the merged record is soft-deleted, not removed.                   |

### Dedupes (where moving would break a unique rule)

| Unique rule                                                                                                               | What the merge does                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user_roles (user_id, role_id, club_id, show_id)`                                                                         | Keep one row: the active one, else the earliest granted. The other is deactivated (logged, undoable).                                                          |
| `club_members (club_id, person_id)`, `club_officers (club_id, person_id, position)`, committee and `show_officials` rules | Keep the kept record's row; deactivate or soft-delete the other (logged).                                                                                      |
| `enrollments (show_id, handler_id)`                                                                                       | Keep the kept record's enrollment; re-point the merged record's entries (`registration_id`) to it; keep the other enrollment's confirmation number in the log. |
| `judge_availability (person_id)`, `notification_preferences`                                                              | Keep the kept record's row.                                                                                                                                    |
| `show_passcodes` one per judge per show                                                                                   | Keep the kept record's code; the other is retired.                                                                                                             |
| `show_message_threads (show_id, participant_id)`                                                                          | Move the messages into the kept thread; retire the other thread.                                                                                               |
| `entry_carts` one active cart per show and profile                                                                        | Refuse (see blocks): an open cart is money in flight.                                                                                                          |

## When a merge is refused

The preview lists each block with a fix. The merge function checks the same list again inside the
transaction, so a block cannot be skipped by a stale screen.

- **Money in flight.** Either record has an open cart in checkout, an unpaid payment link, an open
  `refund_requests` row, or an entry whose payment is pending. Fix: finish or cancel it first.
- **A show under way [D4].** Either record is entered in, judging, or an official of a show running
  today or tomorrow. Devices at the show hold the old records offline. Fix: merge after the show.
- **Judging her own entry.** After the merge, the person would judge a class that one of her dogs
  is entered in. Fix: change the judge or the entry first.
- **Two dogs in the same class.** Both records have an entry in the same class (this is allowed
  today only because they are different dogs; it is listed, not refused, unless it is the same dog
  record).
- **A merge chain.** Either record is already a merged record. Fix: merge into its kept record.
- **The admin's own record** is either side. Another admin must do it.

## Sign-in [D2]

Decided: **keep one sign-in and turn the other off.**

- When only one record has a sign-in, it is the kept sign-in, whichever record is kept.
- When both do, the admin picks the kept sign-in (default: the one used most recently). The other
  `auth.users` row is **banned, not deleted**, and its sessions are signed out. It is kept so the
  merge can be undone. Its email stays on the merged record, so it cannot be reused for a new
  account by mistake while undo is possible.
- If the kept sign-in belongs to the merged record (the kept record is contact-only), the sign-in
  moves: `people.auth_user_id` is cleared on the merged record and set on the kept record, and that
  sign-in's exhibitor profile has its `person_id` moved with it.
- `user_roles.auth_user_id` and the other copies of the sign-in id on moved rows are set to the kept
  sign-in.

### Exhibitor profiles

`exhibitor_profiles.auth_user_id` is unique, so a sign-in has at most one profile, and the other
sign-in's profile cannot simply be re-pointed.

- **The kept profile** is the kept sign-in's profile. If it has none (the kept sign-in never
  entered online), the other profile becomes the kept profile: its `person_id` and `auth_user_id` are
  set to the kept record and kept sign-in, and nothing below moves.
- **The other profile** stays on the banned sign-in and the merged record, unchanged, so undo can
  use it again. Its dependents move to the kept profile: every column that names a profile, which
  today is `entry_carts.exhibitor_id`, `waitlist_entries.exhibitor_id` and
  `cart_fulfillments.exhibitor_id` (no foreign key), plus any
  `exhibitor_profiles.default_handler_id` that names the merged record. The table map from phase 1
  lists profile columns too, and its CI test fails on an unmapped one. Fields blank on the kept profile are filled from the other, as with contact
  details. All of it is logged like any other move.
- An open cart on either profile is already a block (money in flight), so the one-active-cart rule
  cannot collide.
- **Undo** moves the carts, waitlist entries and fulfillments back to the other profile, and restores any profile
  fields that were filled in.
- The other option, letting one record hold two sign-ins, needs a new accounts table and a change to
  every policy that reads `people.auth_user_id`. Not chosen.

## Telling the person [D3]

Decided: one plain email to **both** addresses: "Your two myK9 accounts were combined. Sign in
with jane@example.com from now on. Didn't expect this? Reply to this email." It goes through the
existing email path and is logged like other system email.

## Audit and undo

- New table **`person_merges`**: kept and merged record, kept and other sign-in, who ran it, when,
  the typed reason, the preview counts, and `undone_at` / `undone_by`.
- New table **`person_merge_moves`**: one row per changed row: table, row id, column, old value,
  new value, and a snapshot hash of the whole row as the merge left it (an md5 of the row's JSON);
  for dedupes, the action taken. The hash works for every table, including those with no `version`
  or `updated_at` such as `cart_fulfillments`. This is the undo script.
- `activity_log` gets one line per merge and per undo; role changes also go to
  `permission_audit_log`.
- **Undo** (site admin, step-up, from the merge's result screen or the merged person's page):
  replays `person_merge_moves` backwards, restores the merged record, lifts the ban on the other
  sign-in, and restores deduped rows. A row is put back only if its column still holds the logged
  new value **and** the row's hash still equals the logged one, so any later edit to the row is
  detected. Rows changed or created after the merge stay where they are, and the undo
  screen lists them. Undo is refused if the kept record has since been merged into a third record
  (undo that first).
- **Undo is refused by the same blocks as a merge**, checked again inside its transaction: money in
  flight on either record or profile, a show running today or tomorrow [D4], and judging her own
  entry. Undo moves entries and carts just as a merge does, so it carries the same show-day and
  payment risk.
- No time limit on undo. The log is small.

## Who can run it [D1]

Decided: **site admins only.** A merge can hand one person's roles, dogs and contact details to
another person's sign-in, which is an account-takeover path if it is ever pointed at the wrong
pair. Club secretaries and club admins cannot merge; they can report a duplicate through support.

## Security

- The merge and undo run in a new edge function (`admin-merge-people`), deployed with
  `--no-verify-jwt` like the others, which checks a site-admin role and a fresh step-up token, then
  calls a `SECURITY DEFINER` database function with the service role. That function's `EXECUTE` is
  revoked from `anon` and `authenticated`. New tables carry explicit grants and `REVOKE ALL ... FROM
anon`, and RLS with site-admin read only.
- The function takes row locks on both `people` rows first, so two merges or a merge and an edit
  cannot interleave.
- The preview and the result list every role that changes hands, so a wrong merge is visible before
  and after.
- The ban and session sign-out use the Supabase auth admin API from the edge function, never from
  the browser.
- Covered by `security-audit` (diff mode) and the independent review tier before merge.

## Money

- A merge never creates, changes, captures or refunds a payment, and never calls Stripe. Entries keep
  their `stripe_payment_intent_id`, so a later refund still goes to the card that paid.
- It refuses while money is in flight (see blocks), so no checkout, refund request or payment link
  can complete against the merged record mid-merge.
- Club payouts and financial reports are expected to total by entry and show, not by person (phase 2 confirms this against the payout code); the testing phase
  confirms that totals for every affected show are identical before and after the merge.
- Receipts already emailed stay as sent.

## Offline and late writes

- Every moved row gets a new `updated_at` (and `version` where the table has one), so devices pull
  the change on their next sync. The merged record arrives on devices as a soft-deleted row.
- A device that was offline may later upload a write that names the merged record (for example a
  secretary's day-of entry). A trigger on the hot offline-written columns (`entries.handler_id`,
  `dogs.owner_id`, `enrollments.handler_id`) maps a merged id to its kept record. A nightly check
  reports any other column that still names a merged record, to the admin alerts the site already
  has.
- The block on shows under way [D4] keeps this rare.

## Phases (issues MYK9-2883 to MYK9-2887)

Each phase is one issue and one PR. Phases 1 and 3 add migrations and follow `db-push`; phases 3 and
4 are money- and security-adjacent and take the independent review tier. **The Merge button stays
off until phases 3, 4 and 5 have all passed acceptance**, so no merge can run before undo and the
late-write guard exist. Phase 3 builds the merge behind a site setting that is off; phase 5 ends by
turning it on.

1. **Schema and table map.** `people.merged_into_id`, `person_merges`, `person_merge_moves`, grants
   and RLS. The table map (moves / dedupes / history) as data, and the CI test that fails on an
   unmapped person column. No behaviour change.
   _Built (MYK9-2883):_ the map is `private.person_merge_column_map`, one row per column with
   `refers_to` (person, sign-in, exhibitor profile) and `rule`: `moves`, `dedupes`, `stays` (history,
   and per-record data such as contact details and the sign-in columns the merge's sign-in step
   handles itself) or `not_person` (a name that only looks like a person column).
   `private.person_merge_unmapped_columns()` lists gaps and stale rows;
   `supabase/tests/myk9_2883_person_merge_schema_test.sql` fails CI on any. Only the merge and undo
   functions may write `merged_into_id` (a trigger refuses anon and authenticated).
2. **Preview (read-only).** A database function that returns counts, dedupes and blocks for a pair,
   and the **Merge with another person…** sheet on the admin person page, with the Merge button
   disabled. Lets the owner look at real duplicates before anything writes.
   _Built (MYK9-2884):_ `public.person_merge_preview` (site admins only) reads the column map for
   its counts and collisions (primary keys included), and `private.person_merge_blocks` holds the
   blocks so phase 3 re-checks the same list in its transaction. "Running today or tomorrow" is
   read with a day of slack each side (any US time zone). The same dog twice in one class needs
   no block: `entries_dog_class_unique_idx` already forbids it. Payouts and financial reports
   total by entry, cart and show, never by person, so re-pointing a person moves no money
   between shows or clubs. The sheet lives in `src/features/personMerge/`.
3. **Merge.** The merge database function, the `admin-merge-people` edge function (site admin,
   step-up, sign-in ban, session sign-out), exhibitor profiles, the audit lines, and the email [D3].
   Built behind the off setting; tested on staging only.
   _Built (MYK9-2885):_ `public.person_merge_run` (service role only) does the whole merge in one
   transaction, including the ban (`auth.users.banned_until`) and the session sign-out, so it
   never half-happens; `admin-merge-people` checks the site admin and step-up, calls it, then
   sends the notice. The switch is `platform_settings.person_merge_enabled` (off). Collisions
   are found by the database: each row moves in its own subtransaction, and a unique-key
   clash means the kept record's row wins and the merged record's row is retired so nothing
   counts the person twice: removed, with the whole row logged for undo. `user_roles` keeps
   the active grant (turning the kept one back on) and switches the other off;
   `user_milestones` keeps the earliest and the dismissal. When other rows depend on the
   duplicate (`volunteers`, `show_passcodes`, `show_lifecycle_email_jobs`), that is a block
   (`shared_<table>`) from the shared blocks check, so the preview shows it before Merge and a
   person settles it by hand. Partial unique indexes count only rows inside their predicate. Three changes from the
   table above, all technical: `cart_fulfillments` is immutable money history, so its
   `exhibitor_id` stays and the fulfillment follows the kept profile through its cart;
   show chat and support tickets are immutable too and stay with the sign-in that wrote
   them (moving a thread without its messages would show her own words as someone
   else's); and both records enrolled in the same show is a block, because each
   enrollment holds its own payments.
4. **Undo.** Replay of the move log, lift of the ban, the undo screen with the "left in place" list.
   _Built (MYK9-2886):_ `public.person_merge_undo` (service role only), called by
   `admin-merge-people` with `action: 'undo'` after the same site admin and step-up checks. Every
   logged row's hash is read before anything goes back, then the log replays last change first;
   each row is put back in its own subtransaction and a row that cannot go back is marked
   `left_in_place` with a note and listed on the undo sheet, named by the row's call name or
   title, else the role or dog it is about, else its short id). Rows that point at the kept record
   and were made after the merge are listed too, under "added after the merge" (at most 100,
   dated by `created_at`, else `granted_at` or `achieved_at`; machine-written rows and read
   receipts are left out by name, and a SQL test fails when a mapped table has neither). They
   stay with the kept record. The report is saved on the merge (`person_merges.undo_report`), and
   the person page shows it to site admins for 30 days after the undo, so a refresh cannot lose
   it (Richard chose this at Codex round 2's convergence stop, 2026-12-09). Retired duplicates are re-inserted
   from the logged row; switched-off roles turn back on. Four technical calls: the sign-in
   pointers (`people.auth_user_id` and email, the exhibitor profile's owner, the ban) are
   checked on their own column, not the whole-row hash, so an edit to the kept record's phone
   cannot strand the other sign-in; undo works while the merge switch is off, so a bad merge
   can always be reversed; undo sends no email (the sheet tells the admin what stayed); and a
   trigger stops the ordinary Restore from bringing back a merged record, which only undo may
   do. "Undo merge…" is in the merged record's Actions menu, and the merge's result toast has
   an Undo merge button that opens it.
5. **Late writes, then switch on.** The mapping trigger on the hot columns and the nightly check.
   Once phases 3 to 5 pass acceptance, turn the setting on.

   _Built (MYK9-2887):_ trigger `a_00_map_merged_person` on `entries.handler_id`, `dogs.owner_id`
   and `enrollments.handler_id` maps a merged id to the live record it ended up in (following
   merges of merges); its name sorts first so the ownership and money guards see the kept record.
   Undo switches it off for its own transaction (`myk9.person_merge_undo`), since undo puts rows
   back on the merged record on purpose. `private.person_merge_late_write_check()` runs nightly
   (pg_cron, 2:47 AM Central) over every moved or deduped person column (active roles only) and
   keeps one open `operator_alerts` warning (source `person-merge-late-writes`, on /admin/health)
   while any row still names a merged record; it resolves the alert once none do. The device side
   needs no new code: the merge bumps each moved row's replication version, so a device that was
   offline pulls the kept record on its next sync (asserted in the SQL test).

## Testing phase

- **Table-map test (CI, phase 1):** every column that names a person is mapped; adding one without a
  rule fails the build.
- **SQL behavioural tests (`supabase/tests/`, phases 2 to 5):** a fixture pair with dogs, entries in
  two shows, a shared show, roles that collide, a judge record, a cart history and two sign-ins.
  Assert: every reference moves, each dedupe rule picks the documented row, each block refuses
  (and refuses inside the transaction when the preview was stale), anon and authenticated cannot
  call the function, money totals per show and per club payout are unchanged, both exhibitor
  profile cases (kept sign-in with and without a profile) move carts, waitlist entries and fulfillments and come back on undo, undo
  restores the exact before state for rows nobody touched since, undo leaves an edited row in place
  even when its person column still names the kept record, and undo refuses on every merge block.
- **Edge function tests (phase 3):** non-admin refused, admin without step-up refused, the other
  sign-in is banned and its sessions revoked, the email is sent to both addresses.
- **Replication test (phase 5):** a device holding the merged record offline syncs and shows the
  kept record; a queued offline entry that names the merged record lands on the kept record.
- **Staging walk (after phase 4):** merge the existing duplicate test records on staging through the
  real sheet, sign in with the kept sign-in and check dogs, entries, receipts, roles and the judge
  pages; try the other sign-in and see it refused; undo and check both accounts work again.
- **Acceptance:** the owner merges one real duplicate with the preview open and confirms the counts.

## Not in scope

- A "possible duplicates" list (offered, not chosen).
- Merging two dog records.
- One record holding two sign-ins (see D2).
- Merging Stripe customers or moving saved cards.
