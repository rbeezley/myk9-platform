# Person page shows why she can't sign in (MYK9-2559)

> **Status:** Complete

Linear: MYK9-2559. Owner decision 5, 2026-11-28, "Show why". This plan goes up as a docs PR before any code because the work touches sign-in and permissions (`docs/agents/issue-tracker.md`, the "Design first, or a fix to sign-in, permissions..." row). No code has been written.

## Goal

A site admin opens a person and answers "why can't she sign in" in three screens (dashboard, person page, Actions menu) with no trip to Supabase.

The Account block shows, for a person with an account: email confirmed (with the date) or not confirmed; last sign-in; suspended or not. For a person with no account it says so. The Actions menu offers what fits the state:

| State                               | Menu                                        |
| ----------------------------------- | ------------------------------------------- |
| No account                          | Send Invitation                             |
| Account, unconfirmed                | Send password reset                         |
| Account, invited and never accepted | Send Invitation                             |
| Account, confirmed                  | Send Sign-In Link, Send password reset      |
| Suspended (any of above)            | as above, plus Reinstate account (existing) |

Owner decision, 2026-11-29 (after Codex found that a magic link wipes an unconfirmed self-signup's password): "Yes" to "Drop Resend confirmation and use Send password reset for unconfirmed accounts". There is no "Resend confirmation" send type. Following a recovery link confirms the email and lets her set a password, so the one send for an unconfirmed account is the password reset. The one exception is someone an admin invited who never accepted: she has no password of her own, so the invitation is simply sent again, as an invitation.

Non-goals: changing an email from the app (the existing "unavailable" explanation stays), a sign-in history or failed-attempt log, viewing the app as that user.

## What exists today (verified)

- **`get_admin_user_list(show_deleted boolean)`**. Latest body: `supabase/migrations/20261104174100_myk9_1561_admin_user_list_stable_order.sql:11-90` (SECURITY DEFINER, `SET search_path = public, auth`, site_admin check at lines 51-63, joins `auth.users` at line 88, returns `last_sign_in_at` at line 25/86 but no confirmation date). `20261128041700_myk9_2515_admin_user_list_stable.sql:36` only altered it to STABLE. Its return type is fixed, so adding a column means DROP and CREATE, which changes the ACL; the plan does not touch it (see Design 1).
- **Person page**. `apps/myk9show/src/components/users/UserDetails/UserDetailsView.tsx`:
  - 110-111: `hasSignInAccount = Boolean(person.user_id)`, `canInvite = hasPermission('admin:manage')`.
  - 141-156: the one invitation item, labelled `Send Sign-In Link` or `Send Invitation`, calling `useSendUserInvitation`.
  - 331-362: the Account block. "Sign-In Access" is a single string: `Suspended`, `Can sign in` or `No account`. It cannot say unconfirmed, and it has no last sign-in.
- **`admin-invite-user`**, in the root tree `supabase/functions/admin-invite-user/` (not `apps/myk9show/supabase/functions/`, which holds the Stripe and cron functions).
  - Auth: `handle({ auth: 'jwt', origins: MYK9SHOW_ORIGINS })` (`index.ts:21`); `assertSiteAdmin` (`inviteUserHandler.ts:107-137`); step-up re-auth, a sign-in within five minutes, at `inviteUserHandler.ts:257-259` (MYK9-1393, built on MYK9-1208).
  - Delivery: `generateLink` then Resend, not GoTrue's mailer, because GoTrue caps sends (header comment, lines 25-32). The link is built from the token hash and emailed; the function returns only `{ ok, outcome, deliveredTo }` and deliberately never the link (`inviteUserHandler.ts:406-409`).
  - It already re-invites an existing identity by magic link (`outcome === 'reinvited'`, lines 326-345, 370), which is "Send Sign-In Link". It resolves the address server-side from the auth identity, not from the request.
  - Idempotency key `admin-invite-${outcome}-${email}` (line 385) dedupes Resend within its window only; it records nothing we can read.
- **`admin-generate-reset-link`**, root tree `supabase/functions/admin-generate-reset-link/`.
  - Auth: `auth: 'jwt'` (`index.ts:11`); site_admin check (`generateResetLinkHandler.ts:28-52`); step-up re-auth at lines 54-59 (MYK9-1208).
  - **It does not send an email.** It calls `auth.admin.generateLink({ type: 'recovery' })` and **returns the link to the caller** (`generateResetLinkHandler.ts:81-84`: `link: linkData.properties?.action_link`). No client in `apps/` calls it today (grep of `apps/` finds only test config); docs list it in `docs/architecture/API.md:40`. As written it would show the site admin a live account-takeover link, which the decision forbids. It must change, not just be wired up.
- **Where a send is recorded today.** `email_log` (`supabase/migrations/061_email_log_and_confirmation_message.sql:5-15`): `recipient_email`, `email_type`, `related_id uuid`, `resend_message_id`, `status`, `created_at`. RLS on, service-role insert policy (084), `resend-webhook` updates status by message id. `push-trigger-support-message/index.ts:181` already writes a non-show `email_type`. `admin-invite-user` writes nothing to it. The `select` policy is scoped to show registrations and platform admin, so a person-scoped read needs its own path (Design 4).
- **Confirming an unconfirmed account (verified in Supabase Auth, 2026-11-29).** Following a magic link for a user who signed up with a password and has NOT confirmed their email runs `recoverVerify`, which calls `ClearUnconfirmedPassword` and then `Confirm`. The link signs her in once and wipes the password she chose, so a magic link ("Resend confirmation") must never be sent to that account. A `recovery` link takes the same path, which is fine for the reset: she is then taken to the set-password screen to choose a new password, so nothing she chose is lost. The admin invitation to an identity that was invited and never accepted (`invited_at` set, `email_confirmed_at` null) is safe because that identity has no password to lose.

## Duplication question (CLAUDE.md)

"Does this duplicate an existing page?" No. The person page already owns the Account block and the Actions menu (`UserDetailsView.tsx`), and `/admin/users` already lists status. This plan adds no page, sheet or dialog: it makes the existing Account block truthful and re-labels and extends the one existing menu item. Send Sign-In Link is the existing `admin-invite-user` path with a different label, and Send password reset is the existing `admin-generate-reset-link` path. The one new server surface is a read, because the confirmed date is not reachable any other way. The dashboard row stays a link to the person page.

## Do nothing, or delete

- **Do nothing.** The block keeps saying "Can sign in" for an unconfirmed account, which is the lie that sends the site admin to Supabase. Rejected: it is the problem.
- **Delete the reset-link function** instead of reworking it. It has no caller and returns a credential to the browser. If the owner declines "Send password reset", this is the right outcome: delete the function and its docs row (Decision 3).

## Design

### 1. The admin-only read: a new RPC, `get_person_sign_in_status(p_person_id uuid)`

A new function, not a change to `get_admin_user_list`. Reasons: the list is paged in 1000-row ranges and its confirmed date would ride along for every row; its return type is fixed, so a new column forces DROP and CREATE, re-opening its ACL and the B2 search_path invariant that MYK9-2515 took care to keep. One person, one call, on the person page only.

- `LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''`, fully qualified names.
- Body: `auth.uid()` null raises; look the caller up in `public.people` (`auth_user_id = auth.uid()`, `deleted_at IS NULL`), then require an active `site_admin` in `public.user_roles` joined to `public.roles`, the same gate as `get_admin_user_list` (1561 lines 36-63). Anything else raises `Unauthorized: requires site_admin role`. Not `is_platform_admin()`, because the issue says site admin only and a different predicate would be a second rule.
- Returns one row: `has_account boolean`, `email_confirmed_at timestamptz`, `last_sign_in_at timestamptz`, `account_status text` (from `people.status`), `invited_at timestamptz` (from `auth.users.invited_at`, added by PR B2 in `20261130054300`). `invited_at` set with `email_confirmed_at` null is an invitation nobody accepted; `email_confirmed_at` null with no `invited_at` is a self-signup. `admin-invite-user` already uses that rule, so the page and the function share one rule and the menu can offer Send Invitation, not a password reset, to someone who never had a password. `has_account` is `people.auth_user_id IS NOT NULL`, and the `auth.users` row is joined by that id, never by email. Unknown or deleted person returns no row.
- Never selects `auth.users.encrypted_password`, tokens, or `raw_*_meta_data`.
- ACL in the same migration, explicit:
  ```sql
  REVOKE ALL ON FUNCTION public.get_person_sign_in_status(uuid) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.get_person_sign_in_status(uuid) TO authenticated;
  ```
  `authenticated` is granted and the body enforces site_admin, matching `get_admin_user_list`; `anon` is revoked by name because default privileges here grant anon everything.
- Client: called through the RPC from the person page. This is an online-only admin utility (an RPC), so a direct call is allowed; it is not replicated and the block shows "Checking sign-in status" offline and then "Needs a connection" rather than a guess (offline-first rule: unresolved is its own state, not "no account").
- The migration ends with a DO block that asserts `proacl` has no `anon` or PUBLIC entry and `prosecdef`, and it is added to the schema-security invariants list if that test enumerates SECURITY DEFINER functions.

### 2. Recording sends and the "already sent" rule

Reuse `email_log`, no new table. Each admin send inserts one row (service role, from the function): `email_type` in `admin_signin_link`, `admin_password_reset`, `admin_invitation`; `related_id` = `people.id`; `recipient_email`; `resend_message_id`; `status`. Before sending, the function reads the newest row for the same person and type; if it is younger than the window, it returns `{ ok: true, outcome: 'already_sent', sentAt }` and sends nothing. The UI says "Already sent 2 minutes ago". The existing `admin-invite-user` Idempotency-Key stays as the second line of defense.

- Window: 10 minutes, one constant in `_shared`. A resend after the window works; a site admin who truly needs another can wait.
- The `email_log_select` policy does not expose these rows to anyone it should not (it is show-registration scoped and platform-admin). The function reads with the service role, so no policy change is needed. If a later screen wants to list sends, that is a separate read.
- Does the `resend-webhook` handler tolerate these types? It matches on `myk9_email_type` tags and retries when a log row is missing (README line 28), so each send sets that tag and inserts the row before sending; checked in the function test.

### 3. Function changes

- **`admin-invite-user`**: one function, one code path; no `action` input and no "confirm your email" send. It adds the `email_log` write and the "already sent" check, and tells an unconfirmed identity apart from the live auth record: `invited_at` set and `email_confirmed_at` null is an invitation nobody accepted, so it is sent again as an invitation (same copy, recorded as `admin_invitation`, so a rerun inside the window reads the first send); `email_confirmed_at` null with no `invited_at`, or anything unclear, is a self-signup, so it sends nothing, writes nothing and answers `{ ok: false, outcome: 'use_password_reset' }` (HTTP 200). A confirmed identity gets the sign-in link; a person with no identity gets the invitation. No email promises a link lifetime: the real one is the project's auth setting, so the copy says the link works once and she can ask for a new one.
- **`admin-generate-reset-link`**: change so it **emails the link to the address on the auth identity** (via the same Resend helper) and **returns no link**, only `{ ok, outcome, deliveredTo }`. The address is resolved server-side from the person's auth identity, not accepted from the request, so `targetEmail` is replaced by `personId`. Site admin and step-up checks stay. An unconfirmed account is accepted: following the recovery link confirms her email and then she sets a password. This changes a response shape no client reads, so no client breaks. Rename is not needed (the function still generates a reset link; it just does not hand it back).
- Both functions stay in the root `supabase/functions/` tree and are deployed with `supabase functions deploy <name> --no-verify-jwt --project-ref sojmvhhwsjxmfistvzbe`. The `_shared` import means both redeploy when `_shared` changes.

### 4. Client

- New hook `usePersonSignInStatus(personId)` (React Query over the RPC), used only for site admins (`hasPermission('admin:manage')`); other roles never call it, and the Account block keeps today's rows for them.
- Account block (`UserDetailsView.tsx:331`): replace the single "Sign-In Access" row with "Account" (No account / Email confirmed on `<date>` / Email not confirmed), "Last sign-in" (date or "Never"), and the existing suspended wording. The `// INTENT:` comment at 336-339 (report whether this person can actually sign in) is kept and honored: the new rows are a stricter version of the same intent.
- Actions menu (`UserDetailsView.tsx:141-156`): the one invitation item becomes a small helper keyed on the state table above, in a sibling file to keep `UserDetailsView.tsx` under the 500-line ratchet. Each state offers exactly the items in the state table: "Send password reset" for a confirmed account and for a self-signup that never confirmed, "Send Invitation" for no account and for an identity that was invited and never accepted (`invited_at` set, `email_confirmed_at` null). A read with no `invited_at` value (the read before PR B2 is applied) counts as not invited, so the menu falls back to "Send password reset", which works for both. An "already sent" result shows as a notice, not an error.
- Changing a signed-in person's email: untouched.
- File sizes: any new logic goes into `useSignInActions.ts` and a pure `signInActionState.ts`, so the view only gains the wiring.

## PR split

Money-free, but a migration and function changes each get their own PR (migrations never batch). In order:

1. **PR A (this plan)**: docs only.
2. **PR B, migration**: `get_person_sign_in_status` plus the SQL test. Own PR, `needs:operator` (`supabase db push` needs its own confirmation).
3. **PR C, functions**: `admin-generate-reset-link` (email, no link returned, personId) and `admin-invite-user` (`email_log` write, already-sent rule, confirmation copy) with their handler tests. Own PR; deploy is a separate confirmed step. No migration inside.
4. **PR D, app**, shipped as two. **D1**: the hook and the Account block (depends on B being applied). **D2**: the Actions menu and its tests (depends on C being deployed, and reads `invited_at` from B2).
5. **PR B2, migration** (added 2026-11-30): `get_person_sign_in_status` also returns `invited_at`, so the menu can tell an invitation nobody accepted from a self-signup. The result type changes, so the function is dropped and re-created with its ACL stated again. Own PR, `needs:operator` (its own `supabase db push`).

Whether B and C can share one PR is a Decision (it is allowed only if neither changes money; the rule is "a migration never joins a batch", so the recommendation is two PRs).

## Deploy order

1. `supabase db push` PR B (new function only; nothing reads it yet), then verify the ACL.
2. Deploy myK9Show with PR C merged, **before** its functions. The new `admin-invite-user` refuses a request without `personId`, and the Create User dialog in production before PR C omits it. The app goes first: the live function already accepts `personId`, and the new `already_sent` handling in the app is inert until the function returns it.
3. Confirm production serves the PR C commit (`build-sha.txt` on both hosts), then `bash scripts/supabase.sh functions deploy admin-generate-reset-link admin-invite-user resend-webhook --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt` (PR C, root tree). An admin tab opened before step 2 still holds the old dialog until it reloads; pre-launch, that is only the owner.
4. `supabase db push` PR B2 (drops and re-creates `get_person_sign_in_status` with `invited_at`), then verify the ACL again as in the section below: a re-created function starts from default privileges.
5. Deploy myK9Show (PR D2), then the post-deploy check below. D2 must not be deployed before step 3: its "Send password reset" for an unconfirmed account needs the new `admin-generate-reset-link`. If D2 is deployed before step 4, the menu offers "Send password reset" where "Send Invitation" would fit, which still works.

If D shipped before B the block would show "Needs a connection" forever, so D is not merged until B is applied.

## Grants and ACL verification

Verified against the applied database, never the migration text: `SELECT proacl, prosecdef, provolatile, proconfig FROM pg_proc WHERE oid = 'public.get_person_sign_in_status(uuid)'::regprocedure` must show `authenticated` and `postgres`/`service_role` only, no `anon`, no `=X` PUBLIC entry, `prosecdef = true`, `search_path=""`. Also prove behavior with `has_function_privilege('anon', ..., 'EXECUTE')` false. No table is created, so there are no table or column grants to add; `email_log` keeps its existing ACL and policies, and the function writes with the service role only.

## Testing phase

Assertion first throughout: write the expected value or call, run it red, then build.

- **SQL, `supabase/tests/myk9_2559_person_sign_in_status_test.sql`** (behavioral SQL runs only in CI, so registering it is not the same as running it; the PR states that): a site admin gets `email_confirmed_at`, `last_sign_in_at` and `has_account`; a secretary, a club admin, an exhibitor, and anon each get the Unauthorized error (anon fails on EXECUTE); a person with no account returns `has_account = false` and null dates; a deleted person returns no row; the function never returns a password hash column (result column list asserted); with PR B2, `invited_at` is null for a self-signup and for a person with no account, and set for an invited identity. A `proacl` assertion mirrors the ACL section.
- **Function tests (vitest, next to each handler)**:
  - reset link: a non-site-admin gets 403, a site admin without a recent sign-in gets the step-up refusal, a site admin gets `{ ok, deliveredTo }` and **the response contains no `link` key and no URL** (assert the response JSON has no `action_link` substring), the email is sent to the identity address and not a request-supplied one, and an `email_log` row is written with the right `email_type` and `related_id`;
  - second call inside the window returns `already_sent` and the send mock is not called; after the window it sends again;
  - invite: an invited-never-accepted identity gets the invitation again, logged as `admin_invitation`; two sequential calls where the first linked the identity return `already_sent` on the second; an unconfirmed self-signup sends nothing, generates no link, writes no log row and returns `use_password_reset`; confirmed gets the sign-in link and logs it; no template promises a lifetime;
  - reset: an unconfirmed account gets the reset.
- **Unit tests (custom render, `src/test/utils/testUtils.tsx`)**: the four Account block states (no account, unconfirmed, confirmed, suspended) with the date text asserted, and each state's menu (exact item labels; "Send password reset" present when unconfirmed and when confirmed; "Send Invitation" and no password reset for an identity that was invited and never accepted; a row with no `invited_at` value treated as not invited; non-site-admin sees no confirmed date row and does not call the RPC). Update `UserDetailsViewInvitation.test.tsx`, which asserts the current labels. Pure `signInActionState` table test.
- **Guards**: `pnpm vitest run src/test/ci`, `pnpm vitest related` on every changed source file, `typecheck:app`, `typecheck:tests`, `lint:changed`, `pnpm qa:em-dash-ratchet`, `pnpm qa:code-quality-ratchet`.
- **Post-deploy check, on throwaway fixture accounts** (never a real person, never shared demo accounts; delete them afterwards):
  - (a) a password reset on an unconfirmed self-signup account arrives; following it confirms the email and she sets a password; a NEXT sign-in with that password works;
  - (b) a password reset on a confirmed account arrives, and the browser's network panel for the call shows no link and no URL in the response;
  - (c) a second click inside the window says already sent;
  - (d) re-inviting a person who was invited and never accepted, inside the window, says already sent; after the window it sends again;
  - (e) a request to `admin-invite-user` without `personId` gets the 400 `person_required`;
  - (f) an invite call for an unconfirmed self-signup account sends nothing and says to use the password reset.

## Open decisions for the owner

| #   | Question                                           | Recommendation                                                                                                  |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | New RPC vs a new column on `get_admin_user_list`   | New single-person RPC (Design 1): no page-wide exposure, no ACL re-open.                                        |
| 2   | How to resend a confirmation                       | Decided 2026-11-29: no such send. An unconfirmed account gets the password reset, which confirms her email.     |
| 3   | Keep "Send password reset" at all                  | Yes, but only if the function emails and returns no link. If not wanted, delete the function (no caller today). |
| 4   | Reset function takes `personId`, not `targetEmail` | Yes: the server picks the address, so a site admin cannot send a reset link to an address of their choosing.    |
| 5   | Where sends are recorded                           | Existing `email_log`, new `email_type` values; no new table.                                                    |
| 6   | "Already sent" window                              | 10 minutes.                                                                                                     |
| 7   | Step-up re-auth on the sign-in link and the reset  | Yes, same as invite today (MYK9-1393), and the reset has its own (MYK9-1208).                                   |
| 8   | One PR or two for the migration and functions      | Two (B and C): a migration never batches.                                                                       |
| 9   | Non-site-admin viewers                             | See today's rows only; no confirmed date, no new menu items (the date is admin-only by decision).               |
