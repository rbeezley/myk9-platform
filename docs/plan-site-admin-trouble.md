# Site admin trouble: from alert to fixed

> **Status:** Active

Linear: MYK9-2555 (parent, and the small fixes below), with sub-issues MYK9-2556, MYK9-2557, MYK9-2558, MYK9-2559, MYK9-2560 and MYK9-2561. Agreed with the owner on 2026-11-28 after a read-only walk of the site admin's "something is wrong" journey. The walk, its 13 findings and the baseline step counts are in MYK9-2555; this plan does not repeat them.

## Sub-issues

| Issue     | What                                                                  | State and where it is planned                                             |
| --------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| MYK9-2556 | Deleted Items: in the Admin menu, restore only, club and who, errors  | In Progress, being built separately                                       |
| MYK9-2557 | Tickets and role requests in "Needs a look"                           | Todo; shares one PR with MYK9-2538 PR 2 (`docs/plan-site-admin-money.md`) |
| MYK9-2558 | Every health check's next-step button leads to the fix or its runbook | Todo; this plan, PRs 2 and 3                                              |
| MYK9-2559 | Person page shows why she can't sign in                               | Todo; this plan, PRs 4 to 6                                               |
| MYK9-2560 | Merge two records for the same person                                 | Backlog, after launch (owner decision 6)                                  |
| MYK9-2561 | Seven test shows on the public listing                                | Todo, handled separately as data clean-up                                 |

## The existing design, and why it is that way

- **"Needs a look" stores nothing.** `features/admin-overview/triageSelectors.ts` (INTENT at the top) reads health checks and alerts only, because the other choice was a ticketing system for a team of one. Decision 3 widens the sources to four; it stays derived.
- **Health remediation is keyed on the check key, never on the text** (`features/admin-system-health/healthCheckRemediationMap.ts`, MYK9-394). Its INTENT: recovery uses existing routes or owner-approved HTTPS runbooks, approved 2026-09-05 (MYK9-409), and no second recovery surface. `remediationTarget.ts` enforces it: any external URL other than `DATABASE_ACCESS_RUNBOOK` throws "Unapproved remediation URL". Eight checks point at `/admin/help` because, when they were mapped, no runbook section existed for them.
- **Sign-in tools send by email, not to the browser.** `admin-invite-user` uses `generateLink` plus Resend, because GoTrue caps its own sends at about two an hour; it "deliberately does NOT return the action link". `admin-generate-reset-link` is older: it generates a recovery link and returns it to the caller, and nothing in the app calls it. Both check `site_admin` and the password step-up (MYK9-1208). Both live in the root `supabase/functions/`, not the app's.
- **The person page says only "Can sign in / No account / Suspended"** (`components/users/UserDetails/UserDetailsView.tsx`, INTENT from MYK9-134: report whether she can really sign in). `get_admin_user_list` joins `auth.users` for `last_sign_in_at` only.
- **Sends are already logged.** `email_log` (migration 061) has `email_type`, `related_id`, `status` and the Resend message id, and `resend-webhook` updates delivery. `send-confirmation-email/emailLogOnce.ts` is the write-once helper.

## Proposed shape: PRs

Paths are under `apps/myk9show/src/` unless they start with `supabase/` or `docs/`.

**PR 1 (MYK9-2555): names, not ids.** In Support, a ticket's sender links to her person record, and "Open user access" is labelled with her name. Permission Audit shows the actor's and target's names with the id still copyable. The person edit panel's "Granted by" shows a name. Files: `pages/admin/SupportInboxPage.tsx`, `pages/admin/supportDiagnosticActions.ts`, `features/support/supportTickets.ts`, `pages/admin/permissions/PermissionAuditPage.tsx`, `components/panels/edit/ComplimentaryPremiumHistory.tsx`, and tests (`pages/admin/__tests__/SupportInboxPage.test.tsx`).

**MYK9-2556 and MYK9-2557** are built in their own PRs as noted above. MYK9-2557 starts after `docs/plan-site-admin-money.md` PR 1 merges and goes in the same PR as its PR 2.

### MYK9-2558: health next-step buttons

**PR 2 (docs only): five runbook sections.** One new file, `docs/operations/system-health-runbook.md`, with one section per check fixed outside the app. Each says what the check means, what to run, and how to confirm it worked (a full "Run now" and two passing snapshots where the check is outside the continuous set):

1. **Background jobs** (`background_jobs`): read the job's last run in `cron.job_run_details` and its function logs; re-run by hand.
2. **Migrations** (`migrations`): compare the newest applied version with `supabase/migrations` on `main`; push with the `db-push` skill.
3. **Results pushes** (`class_results_push`): check the `class-results-push-retry` cron, then `last_error` and the `push-trigger-scoring` logs; reset a failed row to pending.
4. **The platform settings row** (`platform_settings_singleton`): re-insert the single `id = true` row over psql with the live fee values, then find what removed it.
5. **The health runner** (`probe`, `malformed-checks`): confirm `cron-health-check` is deployed and `system_health_probe()` returns facts.

The file's top section also serves the unknown-key fallback ("this check has no owner yet"). **AC5 needs the owner's approval of these runbook links**, recorded on MYK9-2558, before PR 3 starts. The map's INTENT requires it.

**PR 3 (MYK9-2558, after approval): the map.** No button opens `/admin/help`. Each runbook key points at its approved section; `remediationTarget.ts` accepts exactly those approved URLs. "Test shows on the public listing" names each show as a link (the runner emits names and ids, `supabase/` side `apps/myk9show/supabase/functions/_shared/strayShowChecks.ts`; the row renders links in `pages/admin/SystemHealth/HealthCheckRow.tsx`). "Sign-in email drift" opens Users filtered to the drifted people (`pages/admin/UserManagementPage.tsx`). The known-answer test covers every key the runner emits (`healthCheckRemediationMap.test.ts`). The runner change needs a `supabase functions deploy` of `cron-health-check`, with the owner's go-ahead.

### MYK9-2559: why she can't sign in

Decision 5 asks for three things: her state on her page, the sends that fit it, and a record of each send. The shape reuses what exists.

**PR 4 (migration, its own PR): one admin-only read.** A new function, nothing else:

```sql
public.get_person_sign_in_state(p_person_id uuid)
RETURNS TABLE (
  has_account boolean,          -- people.auth_user_id is set
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,     -- suspended at the auth level
  last_sends jsonb              -- newest email_log row per sign-in kind: {kind: {sent_at, status}}
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
```

It raises `42501` unless the caller holds an active `site_admin` role (the same check `get_admin_user_list` makes). It reads `auth.users` by `people.auth_user_id`, and `email_log` rows with `related_id = p_person_id` and an `email_type` of `admin_confirmation`, `admin_sign_in_link`, `admin_password_reset` or `admin_invitation`. `REVOKE ALL ... FROM PUBLIC, anon`; `GRANT EXECUTE ... TO authenticated, service_role`. No column on any table changes, so no other role can select the confirmed date. Verify the ACL on the live database (`pg_proc.proacl`) after the push.

**PR 5 (edge functions, its own PR): sends that go to her address and are recorded.**

- `supabase/functions/admin-generate-reset-link/generateResetLinkHandler.ts` takes `personId`, not `targetEmail`. It resolves her address on the server from her auth identity (move `resolveIdentityEmail` from `admin-invite-user/inviteUserHandler.ts` into `supabase/functions/_shared/`), sends the recovery link through Resend, and **stops returning the link**. The site admin never sees or sets a password. Site-admin check and step-up stay.
- `admin-invite-user` records each send (`admin_invitation`, `admin_sign_in_link`, and `admin_confirmation` when the identity is unconfirmed). Both functions write one `email_log` row per send with the write-once helper.
- Repeat guard: before sending, each function reads the newest `email_log` row of that kind for her. Within 10 minutes it sends nothing and returns `already_sent` with the time.
- Files: the two handlers and their tests, the new shared module, `supabase/functions/_shared/resendEmail.ts` only if a helper is needed. Deploy needs the owner's go-ahead.

**PR 6 (MYK9-2559 screens): the Account block and Actions menu.** The Account block shows, for a person with an account: email confirmed (with the date) or not confirmed, last sign-in, suspended or not. With no account it says so. The Actions menu offers: "Resend confirmation" when unconfirmed; "Send Sign-In Link" and "Send password reset" when confirmed; "Send Invitation" with no account. An `already_sent` answer shows "Already sent at 3:42 PM". Changing a signed-in person's email stays unavailable with the existing explanation. Files: new `components/users/UserDetails/useSignInState.ts` and `signInActions.ts`, `components/users/UserDetails/useSendUserInvitation.ts`, `components/users/UserDetails/inviteOutcome.ts`, and `UserDetailsView.tsx`. `UserDetailsView.tsx` is at 500 lines, so the Account section moves to a sibling `accountSection.ts` in the same PR.

## Do nothing, delete, or link instead

- **Do nothing.** "Why can't she sign in" stays a trip to Supabase, and a waiting ticket stays invisible on the dashboard. On a show weekend the owner is the only person who can answer either. Not acceptable for launch.
- **Link instead.** A "View in Supabase" link on the person page was the cheap option. It sends a site admin to a console with every user's data and no step-up, and it does not work from a phone. Decision 5 chose "Show why" on her page.
- **Delete.** MYK9-2556 switches Delete Forever off on Deleted Items (kept in code). PR 3 removes every "Open Admin Help" health button. PR 4 adds no table: the send record is the existing `email_log`, so no second log. `/admin/rbac-test` is handled by MYK9-2564 (development builds only), not here.

## Owner decisions (2026-11-28, in his words)

1. Where Deleted Items lives: **"In the Admin menu"** (MYK9-2556).
2. Delete Forever beside Restore: **"Restore only"** (MYK9-2556). A person can still be deleted for good from Users, behind the password.
3. Waiting tickets and role requests: **"In Needs a look"** (MYK9-2557), show-day tickets first; the list still stores nothing.
4. A health check's next-step button: **"To the fix"** (MYK9-2558), inside his 2026-09-05 rule (MYK9-409).
5. When someone can't sign in: **"Show why"** (MYK9-2559). Resend confirmation, Send Sign-In Link, Send password reset; changing a signed-in person's email stays out.
6. Duplicate people: **"After launch"** (MYK9-2560).

## Left open

- A search box on the Support inbox (finding 6). One ticket exists today.
- `/admin/judges/analytics` has a route and no link. His standing preference is to hide built features, not delete them. (`/admin/rbac-test` is no longer open: MYK9-2564 makes it development-only.)
- Whether the push on a new ticket message reaches his phone. MYK9-2402 covers alerts to his phone.

## Open questions

1. The repeat-guard window for sign-in sends. **Recommendation:** 10 minutes, the same for every kind.
2. Which link "Resend confirmation" sends. **Recommendation:** the magic link `admin-invite-user` already sends to an existing identity, if Phase 0 shows that following it sets `email_confirmed_at`. Otherwise a `signup`-type link from the same function.

## Phase 0: confirm before building

On test fixtures only:

- The Restore dialog, and that restoring a show brings back its trials, classes and entries (MYK9-2556).
- Whether deleted show rows have `deleted_by` filled in (none of the 25 did on 2026-11-28).
- What the Delete Forever dialog says for a club and an entry, before it is switched off.
- The person page's Actions menu: "Send Sign-In Link" with an account, "Send Invitation" with none.
- On a throwaway unconfirmed account: following the re-invite magic link sets `email_confirmed_at` (open question 2).
- Who receives the push when a ticket message arrives.

## Testing phase

- **Unit.** PR 1: names render, id still copyable. PR 3: every emitted key has a target that is a route other than `/admin/help` or an approved runbook URL; stray shows render as links. PR 5: reset sends to her identity address and returns no link; a second send within 10 minutes returns `already_sent`; non-site-admin and missing step-up are refused. PR 6: the Account block's four states and the menu each offers.
- **SQL.** PR 4, assertion-first under `supabase/tests/`: a site admin gets `email_confirmed_at`; a secretary, a club admin and an exhibitor get `42501`; the ACL denies `anon`. It runs in CI only.
- **E2E.** Extend the nearest admin spec rather than add one.
- **Browser, after deploy.** A walk at 1440 and 400 wide as the fixture site admin, comparing page text before and after each click. Targets: restore a deleted show in 2 screens and 3 clicks from the dashboard; a waiting ticket 1 click from the dashboard; "why can't she sign in" answered on her page. On a throwaway fixture account: unconfirmed shows Resend confirmation, confirmed shows Send password reset, and the reset email arrives at her address.
