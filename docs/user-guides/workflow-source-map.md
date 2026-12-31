# Workflow Source Map

Maps user workflows to their canonical routes in myK9Show. The per-route inventory lives in `apps/myk9show/src/features/admin-help/data/pageDirectory.ts` (test-synced to the route registry via `pageDirectory.test.ts`) — this file adds only the layer `pageDirectory.ts` does not have: the mapping from _user outcomes_ to route(s).

**Do not restate per-route data.** Reference routes by path only so staleness is greppable.

---

## Sidebar vs pageDirectory Gap Audit

Routes visible in the sidebar (`unifiedSidebarConfig.ts`) that are **not yet in `pageDirectory.ts`**. These are gaps — add them to `pageDirectory.ts` before they can be documented.

All sidebar-visible routes are now cataloged in `pageDirectory.ts` — there are no remaining gaps. The admin user-management, role-requests, payout-ledger, and people surfaces were cataloged in #1002; the exhibitor and club-admin payment surfaces in #1014 (after re-verifying Exhibitor Guide § Payments and Club Admin Guide § Members / § Payments).

---

## Routes Excluded from Customer Docs

These routes exist in `pageDirectory.ts` but should not appear in customer-facing documentation.

| Route                  | Reason                                         |
| ---------------------- | ---------------------------------------------- |
| `/admin/load-testing`  | `classification: hidden`, dev-only             |
| `/admin/sync`          | Internal telemetry                             |
| `/admin/deleted-items` | Internal admin recovery tool                   |
| `/browse-shows`        | Backwards-compat redirect                      |
| `/my-entries`          | Backwards-compat redirect                      |
| `/registration`        | Legacy redirect to `/shows`                    |
| `/trials/:trialId`     | Legacy path — document the nested path instead |
| `/classes/:classId`    | Legacy path                                    |
| `/judge/dashboard`     | `classification: park`, parked for fall        |
| `/judge/assignments`   | `classification: park`, parked for fall        |
| `/tv/:showId`          | Staff/venue internal tool                      |

The secretary show URLs that MYK9-630 phase 2 renamed, and the Setup and Show Day
tabs that MYK9-957 folded into Overview, are redirects now, kept routable so old
bookmarks and emailed links keep working. Document the tab they land on, never the
redirect:

| Retired route                     | Redirects to                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `/shows/:showId/show-desk`        | `/shows/:showId` (MYK9-957)                                                   |
| `/shows/:showId/show-day`         | `/shows/:showId` (MYK9-957; the cockpit query and `?tool=` carry over)        |
| `/shows/:showId/setup`            | `/shows/:showId`; `?section=classes` opens `?select=classes` (MYK9-957)       |
| `/shows/:showId/entry-management` | `/shows/:showId/entries`                                                      |
| `/shows/:showId/results-control`  | `/shows/:showId/results`                                                      |
| `/shows/:showId/submit-results`   | `/shows/:showId/results?step=submit`                                          |
| `/submit-results`                 | `/shows/:showId/results?step=submit` (via the legacy secretary show redirect) |

---

## Exhibitor Workflows

### 1. Discover and browse shows

**Outcome:** Exhibitor finds an upcoming show with an open entry window.
**Canonical routes:** `/shows` → `/shows/:id` → `/shows/:showId/trials/:trialId` _(source-map re-verified 2026-10-16)_
**Source-map note:** Re-verified 2026-09-02 after a legacy results bookmark was consolidated to the canonical show list; the guide-facing discovery flow is unchanged.
**Source-map note:** Re-verified 2026-09-13 after public class previews changed their anonymous data boundary; the guide-facing discovery flow is unchanged.
**Source-map note:** Re-verified 2026-09-18 (MYK9-630 phase 2). The six-tab collapse is a MANAGER surface: `resolveShowAudience` sends an exhibitor or anonymous visitor to the same landing and `?tab=` strip as before, so Exhibitor Guide § Discovery — browse, the show card badges, and clicking through to a show's detail page — is unchanged and was re-read against this head.
**Source-map note:** Re-verified 2026-10-16 (MYK9-1227). The Browse tablist (Shows / Dogs / People / Clubs) above these lists is drawn only for staff roles; an exhibitor-only account sees no tabs and the same Find Shows page as before, so Exhibitor Guide § Discovery is unchanged.
**Source-map note:** Re-verified 2026-10-16 (MYK9-1245). Exhibitor-only accounts open My Shows (`/exhibitor/entries`) and My Dogs (`/dogs`) from two separate rail items, with no tabs (MYK9-1287, 2026-10-27, replacing MYK9-1245's single **My Shows** rail item with tabs); Find Shows (`/shows`) is reached from the page header's **Enter a Show**; from `lg` `/exhibitor/entries` is a list of shows with the selected show's entries beside it. Exhibitor Guide § Discovery starts from the public shows list and never names the sidebar, so it is unchanged and was re-read against this head.
**Source-map note:** Re-verified 2026-10-21 (MYK9-1320). The trial page (`/shows/:showId/trials/:trialId`) now redirects a manager to the show Overview with that trial open, and its Financials tab was the Trial financials card on Reports (folded into the Financial Report by MYK9-3831); an exhibitor or anonymous visitor still sees the same read-only Overview and Entries tabs, so Exhibitor Guide § Discovery is unchanged.
**Source-map note:** Re-verified 2026-12-31 (MYK9-3875). Exhibitor-only accounts now have a **Find Shows** (`/shows`) item in the sidebar and phone menu, after My Shows and My Dogs, beside the **Find a show** button on My Shows. Exhibitor Guide § Discovery was updated to name both.
**Docs target:** Exhibitor Guide § Discovery

### 2. Create an account and add a dog

**Outcome:** First-time exhibitor creates an account and registers their dog before entering.
**Canonical routes:** `/sign-up` → `/dogs` → `/dogs/:id` _(source-map re-verified 2026-10-16)_
**Note:** Source-map entry re-verified 2026-08-04 after route definitions moved into the centralized router; the guide-facing account flow is unchanged.
**Source-map note:** Re-verified 2026-09-13 after public class previews changed their anonymous data boundary; the guide-facing account flow is unchanged.
**Source-map note:** Re-verified 2026-10-16 (MYK9-1227). The Browse tablist above `/dogs` is drawn only for staff roles; a first-time exhibitor sees the same My Dogs page as before, so the account flow is unchanged.
**Source-map note:** Re-verified 2026-10-30 (MYK9-1509). The new staff-only ringside dog finder and dog page (under at-show, per show) are not the exhibitor My Dogs pages: they sit under `/at-show`, are redirected away for exhibitors, and `/dogs` and `/dogs/:id` are unchanged, so this guide section is unaffected.
**Source-map note:** Re-verified 2026-10-16 (MYK9-1245). Exhibitor-only accounts open My Shows (`/exhibitor/entries`) and My Dogs (`/dogs`) from two separate rail items, with no tabs (MYK9-1287, 2026-10-27, replacing MYK9-1245's single **My Shows** rail item with tabs); Find Shows (`/shows`) is reached from the page header's **Enter a Show**; from `lg` `/exhibitor/entries` is a list of shows with the selected show's entries beside it. Exhibitor Guide § Account Setup starts from a show detail page; Section 3 reads "Go to **My Dogs** in the navigation" (updated for MYK9-1287), which matches.
**Source-map note:** Re-verified 2026-10-21 (MYK9-1280). `/sign-up` and `/sign-in` now show a signed-in account a short card (who is signed in, Continue or Go to your dashboard, Join a show with a passcode, Sign out) instead of the credential form; `/signup` joins `/login` as an alias that keeps the query string. A first-time exhibitor is signed out, so the guide's account flow is unchanged; the Account Setup section needs no new step.
**Docs target:** Exhibitor Guide § Account Setup, KB: `create-account.md`

### 2a. Manage profile, preferences, and account settings

**Outcome:** Signed-in users update their personal profile, notification preferences, and advanced account settings from one consolidated surface.
**Canonical route:** `/account`
**Docs target:** Exhibitor Guide § Account Setup, KB: Account access

### 3. Enter a show online

**Outcome:** Exhibitor submits an entry and pays via Stripe.
**Canonical routes:** `/shows/:showId/register` → `/cart` → `/checkout/success`
**Source-map note:** Re-verified `/shows/:showId/register` on 2026-09-13 after the unused CalendarPage wrapper was removed; the show-specific wizard and guide-facing entry flow are unchanged.
**Docs target:** Exhibitor Guide § Entry & Payment, KB: `enter-a-show.md`

### 4. Track entry status before the show

**Outcome:** Exhibitor sees whether their entry is Pending, Accepted, or Waitlisted.
**Canonical route:** `/exhibitor/entries`
**Source-map note:** Re-verified 2026-10-16 (MYK9-1245). Exhibitor-only accounts open My Shows (`/exhibitor/entries`) and My Dogs (`/dogs`) from two separate rail items, with no tabs (MYK9-1287, 2026-10-27, replacing MYK9-1245's single **My Shows** rail item with tabs); Find Shows (`/shows`) is reached from the page header's **Enter a Show**; from `lg` `/exhibitor/entries` is a list of shows with the selected show's entries beside it. Entry cards, status badges and filters are the same components; Exhibitor Guide § Pre-Show ("Go to **My Shows** in the navigation") still names a real rail item and was re-read against this head.
**Docs target:** Exhibitor Guide § Pre-Show, KB: `entry-status.md`

### 5. View the run order before show day

**Outcome:** Exhibitor knows when their class runs, their ring, and their armband number.
**Canonical routes:** `/shows/:id` (Classes tab) → `/shows/:showId/trials/:trialId` _(source-map re-verified 2026-09-18)_
**Source-map note:** Re-verified 2026-09-18 (MYK9-630 phase 2). The manager's Classes tab moved into Setup, but the EXHIBITOR's `?tab=classes` strip is untouched, so Exhibitor Guide § Pre-Show ("The Classes tab opens. Tap your class to see the run order.") is still literally true and was re-read against this head.
**Docs target:** Exhibitor Guide § Pre-Show

### 6. Check in on show day

**Outcome:** Exhibitor marks themselves present for a class.
**Canonical route:** `/at-show` (permanent **Show day** sidebar entry for exhibitor-only users; **Ringside** for staff roles) **or** `/at-show/:showId` (via ShowTodayBanner on `/exhibitor/entries`), then the per-entry check-in dialog on the My Shows card _(source-map re-verified 2026-09-14; the dedicated `/exhibitor/check-in/:entryId` route was deleted in MYK9-476)_
**Note:** Re-verified 2026-07-02 for #1088. The bare `/at-show` link resolves the live show at the destination via `RingsideEntryPage`; exhibitor-only navigation labels it **Show day** so the guide should not instruct exhibitors to look for **Ringside** in the sidebar. Staff roles still see **Ringside**. The context-aware ShowTodayBanner on My Shows appears only on show day. As of #949/#950, exhibitor self-check-in is gated on a secretary toggle and routed through the `self_checkin_entry` RPC — guides must not promise self-check-in unconditionally.
**Source-map note:** Re-verified 2026-08-04 after route definitions moved into the centralized router; the guide-facing show-day flow is unchanged.
**Source-map note:** Re-verified 2026-09-27 (MYK9-850). The retired mock-data `/judge/check-in` page was deleted; `judgeRoutes.tsx` now redirects it to `/judge/dashboard` (a judge-only landing page, not `/at-show`/`/at-show/:showId`). Neither `/at-show` nor `/at-show/:showId` changed, and neither gained or lost any inbound reference from this PR — the exhibitor-facing show-day/check-in flow is unaffected. Re-verified 2026-12-08 (MYK9-2878). The judge landing page `/judge/dashboard` was restyled (summary line, stacked Today/Upcoming/Past sections) and the judge rail gained a Home item that opens it. The exhibitor check-in flow and the judge quickstart do not describe this page (the quickstart starts at Ringside), so no guide text or screenshot changed.
**Source-map note:** Re-verified 2026-10-16 (MYK9-1245). Exhibitor-only accounts open My Shows (`/exhibitor/entries`) and My Dogs (`/dogs`) from two separate rail items, with no tabs (MYK9-1287, 2026-10-27, replacing MYK9-1245's single **My Shows** rail item with tabs); Find Shows (`/shows`) is reached from the page header's **Enter a Show**; from `lg` `/exhibitor/entries` is a list of shows with the selected show's entries beside it. The Show Today banner and the per-entry check-in dialog render unchanged on the selected show; Ringside keeps its own rail item. Exhibitor Guide § Show Day is unchanged.
**Docs target:** Exhibitor Guide § Show Day, KB: `check-in.md`

### 7. View results

**Outcome:** Exhibitor sees their dog's placement, Q/NQ, and time after the class is complete.
**Canonical routes:** `/exhibitor/entries` (result badge) → `/shows/:showId/trials/:trialId/classes/:classId/results` _(source-map re-verified 2026-09-13)_
**Source-map note:** Re-verified 2026-09-13 after public class previews changed their anonymous data boundary; the guide-facing results flow is unchanged.
**Source-map note:** Re-verified 2026-10-16 (MYK9-1245). Exhibitor-only accounts open My Shows (`/exhibitor/entries`) and My Dogs (`/dogs`) from two separate rail items, with no tabs (MYK9-1287, 2026-10-27, replacing MYK9-1245's single **My Shows** rail item with tabs); Find Shows (`/shows`) is reached from the page header's **Enter a Show**; `/exhibitor/entries` is one column at every width (MYK9-1447, re-verified on production 2026-10-28): Today, then Upcoming shows with each show's entries inline, then a collapsed **Past shows** section; `?show=<id>` scrolls to that show. The result badge sits on the entry card inside the show's section; Exhibitor Guide § Results is unchanged.
**Docs target:** Exhibitor Guide § Results, KB: `view-results.md`

### 8. Message the show team

**Outcome:** Exhibitor sends a message to the trial secretary for a specific show.
**Canonical route:** `/messages/:showId` (reached via My Shows entry card)
**Docs target:** Exhibitor Guide § Communications

### 9. Manage dog profiles

**Outcome:** Exhibitor adds a dog, updates registration numbers, or views history.
**Canonical routes:** `/dogs` → `/dogs/:id` _(source-map re-verified 2026-10-16)_
**Source-map note:** Re-verified 2026-10-16 (MYK9-1227). The Browse tablist (Shows / Dogs / People / Clubs) above these lists is drawn only for staff roles; an exhibitor-only account sees no tabs and the same My Dogs page as before, so Exhibitor Guide § Dogs is unchanged.
**Source-map note:** Re-verified 2026-10-16 (MYK9-1245). Exhibitor-only accounts open My Shows (`/exhibitor/entries`) and My Dogs (`/dogs`) from two separate rail items, with no tabs (MYK9-1287, 2026-10-27, replacing MYK9-1245's single **My Shows** rail item with tabs); Find Shows (`/shows`) is reached from the page header's **Enter a Show**; from `lg` `/exhibitor/entries` is a list of shows with the selected show's entries beside it. Exhibitor Guide § Dogs: the two dog steps read "Go to **My Dogs** in the navigation" again (MYK9-1287). The page itself is unchanged.
**Source-map note:** Re-verified 2026-10-30 (MYK9-1509). The new staff-only ringside dog finder and dog page (under at-show, per show) are not the exhibitor My Dogs pages: they sit under `/at-show`, are redirected away for exhibitors, and `/dogs` and `/dogs/:id` are unchanged, so this guide section is unaffected.
**Docs target:** Exhibitor Guide § Dogs

### 10. View payments and receipts

**Outcome:** Exhibitor reviews what they paid; the Receipt column links to My Shows where the per-entry receipt lives.
**Canonical route:** `/exhibitor/payments`
**Note:** Cataloged in `pageDirectory.ts`; reachable from the sidebar as **My Payments**.
**Docs target:** Exhibitor Guide § Payments, KB: `my-payments.md`

### 11. View personal analytics

**Outcome:** Exhibitor sees their career stats, Qs, and title progress.
**Canonical route:** `/exhibitor/analytics` (dedicated analytics page; no sidebar shortcut as of #1088)
**Note:** Re-verified 2026-07-02 for #1088. The sidebar **My Stats** shortcut and in-show `my-stats` tab path were removed; the analytics page itself remains reachable from dog activity/show-action links.
**Docs target:** Exhibitor Guide § Stats (lower priority for initial guides)

---

## Secretary Workflows

### 12. Create a show

**Outcome:** Secretary creates a show with trials, classes, judges, and entry dates, and publishes it.
**Canonical route:** `/secretary/create-show/wizard` _(source-map re-verified 2026-09-01)_
**Entry point:** Home → header **Actions → Add show** (the Create group, on every page that has the header launcher; `AppHeader.tsx` hides the launcher on `/onboarding` and drops the header on `/at-show`; the dashboard has no Add Show tile since MYK9-1490); a club's own page (`/clubs/:id`) also offers "Add show for this club" in the header Actions launcher (`clubPageActions.ts`), shown only to viewers the wizard route admits (`CREATE_SHOW_WIZARD_ROLES` in `routes/createShowWizardAccess.ts`: secretary, club admin, site admin) who also hold create permission for that club (`canCreateShowForClub` in `components/clubs/ClubDetails/clubPermissions.ts`)
**Alternate route:** `/shows/new` redirects here for callers using the conventional creation URL.
**Note:** Re-verified 2026-09-30 (MYK9-887/889/890) for `/secretary/create-show/wizard`. Step 1's Host Club field (`HostClubField.tsx`) names the selected club ("Hosting club: …") and offers "Not the right club? Add Club" as the exception; when the user holds no create grant for the chosen club it shows an advisory yellow notice (never blocks Next; the create RPC stays authoritative), silenced for a club just created via the `clubCreated=1` return flag. The route guard is sourced from `CREATE_SHOW_WIZARD_ROLES`, widened 2026-09-30 (MYK9-895) to admit club admins, matching the create RPC's `is_club_admin(club)` arm; after creation `/shows/:id` management already admits them via `useShowManageScope`, but `/secretary/dashboard` and the other `/secretary/*` routes stay secretary/site-admin only. Earlier: re-verified 2026-09-01 after adding the `/shows/new` redirect.
**Source-map note:** Re-verified 2026-10-01 (MYK9-899). The wizard route and its create flow are unchanged; the wizard's `add-classes` mode now also opens at `?showId=&mode=add-classes&trialId=` (class step on the launching trial, Show Details and Trials unreachable) and is where every Add Classes door lands. Secretary Guide § 1/§ 2 re-read against this head; `/secretary/dashboard` (the legacy redirects' not-found fallback) is unchanged.
**Source-map note:** Re-verified 2026-10-20 (MYK9-1297). The wizard route and create flow are unchanged; `/secretary/dashboard` is only the not-found fallback of the new legacy pipeline and class-dashboard redirects (`routes/LegacyPipelineRedirects.tsx`).
**Source-map note:** Re-verified 2026-10-21 (MYK9-1296). The wizard route and create flow are unchanged; the retired `/secretary/settings` page now redirects to `/secretary/dashboard`, which is otherwise unchanged. No guide named the Show Settings page.
**Docs target:** Secretary Guide § Setup, KB: `create-a-show.md`

### 13. Monitor all shows (cross-show triage)

**Outcome:** Secretary sees all active shows and which needs attention.
**Canonical route:** `/secretary/dashboard` (re-verified 2026-07-04 for #1114 route/catalog changes)
**Note:** This remains the cross-show home, while single-show operations stay under `/shows/:showId/*`.
**Source-map note:** Re-verified 2026-09-18 (MYK9-630 phase 2). The dashboard itself is unchanged; its per-show cards now link at `/shows/:id/show-day` instead of `/show-desk`. Secretary Guide § Dashboard ("Before you start") was rewritten against this head to name the six tabs and carries a dated rename note for readers with old bookmarks. The `/shows/:id` token appears here because the cards build that link.
**Source-map note:** Re-verified 2026-10-01 (MYK9-899). The dashboard is unchanged; the only new references are the legacy class-create redirects' not-found fallback to `/secretary/dashboard`.
**Source-map note:** Re-verified 2026-10-03 (MYK9-957). The dashboard is unchanged; its per-show cards link at the show home `/shows/:id` now that Show Day is part of Overview. Secretary Guide § Before you start names the four tabs and carries a dated "Changed, October 2026" note for old bookmarks.
**Source-map note:** Re-verified 2026-10-20 (MYK9-1297, with MYK9-1277 merged). The dashboard route is unchanged; the only new references are the not-found fallback of the legacy pipeline and class-dashboard redirects. MYK9-1277 added a date-and-venue line and per-show class counts to the cards; Secretary Guide § Dashboard does not describe card contents, so no guide text changes.
**Source-map note:** Re-verified 2026-10-21 (MYK9-1296). The dashboard route is unchanged; the only new reference is the redirect from the retired `/secretary/settings` page. Its cards (venue pin, Wi-Fi, withdrawal policy, refund-all) now live in the show's Edit show details panel; no guide described that page.
**Docs target:** Secretary Guide § Dashboard

### 14. Manage a specific show (setup and configuration)

**Outcome:** Secretary or club admin configures trials, classes, officials, and rings after initial creation.
**Canonical route:** `/shows/:showId` (Overview; Select classes is `?select=classes`)
**Source-map note:** Re-verified 2026-10-03 (MYK9-957). Setup is deleted: trials and classes are added, edited and deleted from the Overview schedule, and the per-class judge dropdown and bulk class actions live in Overview → Select classes. `/shows/:id/setup` redirects there. Secretary Guide § 1–2 and Club Admin Guide § 2 were updated to match.

**Source-map note:** 2026-10-21 (MYK9-1317). Overview has no button row: Add Trial and Select classes are rows in the header Actions menu (Select classes links to `?select=classes` from any show tab), and paper scoring is on the focused class.
**Source-map note:** Re-verified 2026-10-01 (MYK9-899). Add Classes (Setup → Classes, the trial page) now opens the show wizard's `add-classes` mode; the retired Class Creation page and Add Classes panel no longer exist, and their old URLs redirect. Secretary Guide § 2 gained the matching step.
**Source-map note:** Re-verified 2026-10-01 (MYK9-924). Class Management is merged into `/shows/:id/setup` (Classes section): the per-class judge dropdown and bulk class status live there now, and the old `/shows/:id/classes/:trialId` URL redirects to it. Secretary Guide § Setup (Change a class's judge) and § 2 were updated to match.
**Docs target:** Secretary Guide § Setup, Club Admin Guide § 2 — Your Club's Shows

### 15. Review and approve entries

**Outcome:** Secretary or club admin approves, rejects, or waitlists pending entries; records mail-in payment.
**Canonical route:** `/shows/:showId/entries`
**Docs target:** Secretary Guide § Entry Management, Club Admin Guide § 2 — Your Club's Shows, KB: `approve-entries.md`

### 16. Communicate with exhibitors

**Outcome:** Secretary sends announcements, entry confirmations, or targeted messages.
**Canonical route:** `/secretary/messages`
**Entry point:** Message Center (bell icon, top bar)
**Docs target:** Secretary Guide § Communications

### 17. Run the show desk on show day

**Outcome:** Secretary or club admin handles check-in, scratches, and move-ups from one page; late entry and paper scoring are secretary-only.
**Canonical route:** `/shows/:showId` (Show Desk, called Overview before November 2026; its tools are rows in the header **Actions** launcher, and `filterShowDeskTools` in `pages/secretary/showDeskToolSwitches.ts` hides Self check-in, Access codes and Volunteers while their **This show uses…** switch in Edit show → Venue, rules & features is off)
**Entry point:** The show's Show Desk tab, or Secretary Dashboard when show is live today
**Source-map note:** Re-verified 2026-10-03 (MYK9-957). The Show Day tab is folded into Overview; `/shows/:id/show-day` redirects to the home and keeps its day, filter, focus and `?tool=`. The guides now say **Overview → Tools** and **Overview → click the class**.

**Source-map note:** 2026-10-21 (MYK9-1262). The Tools button is gone: each show tool is a row in the header Actions menu (Show day / Show logistics) and opens in its own panel. The guides now say **Overview → Actions**.

**Source-map note:** 2026-12-04 (MYK9-2758, after MYK9-2754 and MYK9-2764). The header Actions dropdown and the separate Search field are one launcher (`HeaderActions.tsx`, `CommandPalette.tsx`): **Actions** (or Ctrl K / ⌘K) opens one panel to search or pick a task, under the same group headings, which stay when you type. The guides keep **Actions → _task_** as shorthand for "open Actions, choose _task_" and drop the group level from paths (**Entry Forms → Actions → Pulls**). Action labels are sentence case (**Add show**, **Add trial**, **Add dog**). Light/dark mode is in the account menu at every width, and the AskQ button is labelled **Help**. The exhibitor My Shows card keeps its own **Actions** menu (`MyShowActionsMenu.tsx`); that one is not the launcher.
**Source-map note:** 2026-12-05 (MYK9-2768). The show home tab is **Show Desk** in the guides (`showManagementSections.ts`), and the club admin tab table lists **Details**. A tool whose **This show uses…** switch is off has no Actions row at all (it is not greyed); a new show starts with Volunteers off (`shows.uses_volunteers` default false).
**Docs target:** Secretary Guide § Show Day, Club Admin Guide § 2 — Your Club's Shows, KB: `handle-a-scratch.md`, `handle-move-up.md`

### 18. Generate reports

**Outcome:** Secretary or club admin prints scoresheets, check-in sheets, result labels, and run orders.
**Canonical route:** `/shows/:showId/reports`
**Docs target:** Secretary Guide § Reports, Club Admin Guide § 2 — Your Club's Shows

### 19. Verify and release results

**Outcome:** Secretary or club admin confirms all class results are complete and releases them to exhibitors.
**Canonical route:** `/shows/:showId/results`
**Docs target:** Secretary Guide § Closeout, Club Admin Guide § 2 — Your Club's Shows

### 20. Submit results to AKC/UKC

**Outcome:** Secretary or club admin downloads the electronic submission file and emails it to the registry.
**Canonical route:** `/shows/:showId/results?step=submit`
**Docs target:** Secretary Guide § Closeout, Club Admin Guide § 2 — Your Club's Shows, KB: `submit-akc-results.md`

---

## Secretary Canonical Surface Decisions

### Tasks

**Decision:** Personal task work belongs on the secretary dashboard; per-show task work belongs in each show's Tasks and notes tool (Overview → Actions), not a standalone `/secretary/tasks` page.
**Canonical routes:** `/secretary/dashboard`, `/shows/:showId` (Actions → Tasks and notes, `?tool=tasks-notes`; was `/show-day` before MYK9-957)
**Why this does not duplicate another page:** The dashboard and Show Desk already own the two distinct task scopes, so the legacy route is only a compatibility redirect.
**Source-map note:** Re-verified 2026-10-01 (MYK9-899). The task decision is unchanged; `/secretary/dashboard` is only the not-found fallback of the legacy class-create redirects.
**Source-map note:** Re-verified 2026-10-20 (MYK9-1297). The task decision is unchanged; `/secretary/dashboard` is only the not-found fallback of the legacy pipeline and class-dashboard redirects.
**Source-map note:** Re-verified 2026-10-21 (MYK9-1296). The task decision is unchanged; `/secretary/dashboard` is also the target of the retired `/secretary/settings` redirect.

### Waitlist

**Decision:** Waitlist work belongs in Entry Management, not a standalone `/secretary/waitlist/:showId` page.
**Canonical route:** `/shows/:showId/entries`
**Why this does not duplicate another page:** Entry Management already owns entry review states and exception queues.

### Volunteers

**Decision:** Keep `/secretary/volunteers` as the canonical volunteer scheduling page through launch unless Setup grows a dedicated personnel panel.
**Canonical route:** `/secretary/volunteers`
**Why this does not duplicate another page:** Show Setup may link to this page, but does not reimplement volunteer assignment.

---

## Club Admin / Treasurer Workflows

### 21. Set up club payment account (Stripe Express onboarding)

**Outcome:** Club treasurer connects the club to receive show payouts via Stripe.
**Canonical route:** `/club-admin/payments`
**Note:** Cataloged in `pageDirectory.ts`; reachable from the sidebar as **Payments**.
**Docs target:** Club Admin Guide § Payments, KB: `stripe-onboarding.md`
**Related:** `docs/operations/stripe-treasurer-guide.md` (already written)

### 22. View show payouts

**Outcome:** Treasurer sees, per show, what was collected, refunded and paid, and when the payout is sent.
**Canonical route:** `/club-admin/payments`
**Note:** Same surface as § 21, cataloged in `pageDirectory.ts` (Payouts tab of **Payments**).
**Docs target:** Club Admin Guide § Payouts

### 23. Manage club members

**Outcome:** Club admin views or updates club membership and access.
**Canonical route:** `/club-admin/members`
**Note:** Cataloged in `pageDirectory.ts`; reachable from the sidebar as **Members**.
**Docs target:** Club Admin Guide § Members

### 24. Review and update the club profile

**Outcome:** Club admin reviews and updates club name, AKC/UKC numbers, address, and contacts.
**Canonical route:** `/clubs/:id` _(source-map re-verified 2026-09-13)_
**Note:** Cataloged in `pageDirectory.ts` as Club Detail; reachable from the sidebar as **Club Profile**.
**Source-map note:** Re-verified 2026-09-13 after public class previews changed their anonymous data boundary; the guide-facing club-profile flow is unchanged.
**Docs target:** Club Admin Guide § Club Profile Setup

---

## Admin Workflows (internal; not customer-facing)

These exist in `pageDirectory.ts` for the Help page and are documented here for completeness, but they do not feed customer-facing guides.

| Workflow                     | Route(s)                                          |
| ---------------------------- | ------------------------------------------------- |
| System overview              | `/admin/dashboard`                                |
| User management              | `/admin/users`                                    |
| Role assignment              | `/admin/permissions` → `/admin/permissions/users` |
| Role requests                | `/admin/role-requests`                            |
| Payout ledger + platform fee | `/admin/payouts`                                  |
| Templates                    | `/admin/templates`                                |
| App health                   | `/admin/health` → `/admin/sync`                   |
| Support troubleshooting      | `/admin/support`                                  |
| Deleted item recovery        | `/admin/deleted-items`                            |

---

## Duplicate / Overlap Audit

Workflows where the same user outcome appears at more than one route. Document only the **canonical** route; note the alternative.

| Outcome                                  | Canonical route                                                       | Alternative                                                                                     | Note                                                                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browse shows                             | `/shows`                                                              | `/browse-shows`                                                                                 | `/browse-shows` is a redirect; the calendar view is on `/shows`                                                                                      |
| Show detail                              | `/shows/:id`                                                          | `/trials/:trialId`, `/classes/:classId`                                                         | Legacy paths are redirects — document `/shows/:id` nested paths only                                                                                 |
| Trial details                            | `/shows/:showId/trials/:trialId`                                      | `/trials/:trialId`                                                                              | Public, read-only view. A manager is redirected to `/shows/:id?anchor=:trialId` (Overview, trial open); trial fees are on Reports → Financial Report |
| Class details                            | `/shows/:showId/trials/:trialId/classes/:classId`                     | `/classes/:classId`                                                                             | Document the nested path only                                                                                                                        |
| Entry list (exhibitor)                   | `/exhibitor/entries`                                                  | `/my-entries`                                                                                   | `/my-entries` is a redirect — document `/exhibitor/entries` only                                                                                     |
| Show day entry point                     | ShowTodayBanner on `/exhibitor/entries`                               | _(none)_                                                                                        | `/exhibitor/show-day` was deleted (MYK9-476) — document the banner CTA only                                                                          |
| Profile/settings                         | `/account`                                                            | `/profile`, `/settings`, `/preferences`                                                         | `/account` is the consolidated surface — document the single destination only                                                                        |
| Show sections (secretary and club admin) | `/shows/:id` four tabs (Overview, `/entries`, `/results`, `/reports`) | `/setup`, `/show-day`, `/show-desk`, `/entry-management`, `/results-control`, `/submit-results` | MYK9-630 phase 2 renamed, MYK9-957 folded Setup and Show Day into Overview; the old URLs redirect. Document the tabs only                            |
