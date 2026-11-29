# Site admin money: one "Waiting for you" block at the top of Payouts

> **Status:** Active

Linear: MYK9-2538 (the screens), with server sub-issues MYK9-2539, MYK9-2540, MYK9-2541, MYK9-2542 and the owner chore MYK9-2543. Agreed with the owner on 2026-11-27 and 2026-11-28 after a read-only walk of the site admin's money journey. The walk, its 14 findings and the baseline step counts are in MYK9-2538; this plan does not repeat them.

## Where the sub-issues stand (2026-11-28)

| Issue     | What                                                           | State                                                                       |
| --------- | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| MYK9-2540 | Live alerts close themselves (payouts back on, refund decided) | Merged #4541, functions deployed, In Review                                 |
| MYK9-2541 | Nightly Stripe fee retry closes its alert                      | Merged #4544, pushed, secrets set, first run closed 4 alerts; In Review     |
| MYK9-2539 | A site admin can read any club's reconciliation (migration)    | Being built separately (worktree `myk9-2539`)                               |
| MYK9-2542 | Club Payments tab for a site admin: status only                | Being built separately                                                      |
| MYK9-2543 | Owner clears the test alerts and decides the test refund       | Backlog; after Phase 0 and this plan's screens                              |

So this plan covers only the screens MYK9-2538 owns, plus two gaps found while reading the merged work (see PR 4 and PR 0).

## The existing design, and why it is that way

- **Refund approval lives on System health.** `RefundRequestsSection.tsx` says it sits "beside the unresolved alerts that announce them (MYK9-876)" and "extends the existing money-path surface rather than adding an admin page". It is rendered three times in `SystemHealthPage.tsx` (loading, error and loaded states) so a failed health read never hides money. Its INTENT stays: one explicit, confirmed approval per refund, no bulk approve.
- **Payout approval lives on Payouts.** `PayoutApprovalSection.tsx` (MYK9-2171) shows each waiting payout with its figures; `PayoutBrakeCard.tsx` is rendered apart so a failed ledger never hides the brake.
- **"Needs a look" is derived.** `triageSelectors.ts` (INTENT at the top) builds the list from health checks and alerts and stores nothing (`docs/plan-admin-dashboard-data-contract.md` § Triage queue). Every alert's action is "Open system health" because, when it was written, alerts had no link to what they were about.
- **Alerts now say whether they are live.** Since #4541, the "Stripe turned off payouts" and "Refund awaiting approval" alerts carry `detail.lifecycle = 'live'` and `detail.live_subject`. The commit says older open alerts and payout approval reminders were left unclassified on purpose. A refund's alert carries `detail.refund_request_id`.
- **No bulk Resolve** (`OperatorAlertsSection.tsx`, `AlertGroupRow`): one click must never acknowledge several money events. Unchanged.

## Proposed shape: PRs

Each PR is one concern and ships on its own. None adds a migration unless PR 0 is needed.

**PR 0 (only if Phase 0 says so): new sub-issue needed: "Refund queue read names the show, club and exhibitor".** `refund_requests` holds `show_id`, `cart_id` and `entry_payment_link_id`. A cart names its exhibitor (`entry_carts.exhibitor_id`); a payment link names only `entry_ids`, and the test refund's link was deleted. If a PostgREST embed from `useRefundRequests.ts` cannot name the exhibitor for both kinds, add a STABLE site-admin-only read RPC. That is a migration on a money read, so it is its own PR and never joins a batch.

**PR 1 (MYK9-2538): the "Waiting for you" block.**

- A new `WaitingForYouBlock.tsx` at the top of `/admin/payouts`, with an `id` the links can target (`/admin/payouts#waiting-for-you`). It holds the refund rows and the existing payout approval rows under one heading. Nothing waiting: one line, "Nothing is waiting for your approval."
- The refund section moves; it is not copied. `SystemHealthPage.tsx` drops all three `RefundRequestsSection` renders and shows one line instead: "N waiting for your approval", a link to the block.
- Each refund row names the show, the club, the exhibitor and the amount, and gives the reason in plain words (`refundRequestsPresentation.ts`: no `full_make_whole`, no `pi_…` as the only handle).
- Files: `pages/admin/WaitingForYouBlock.tsx` (new), `pages/admin/RefundRequestsSection.tsx`, `pages/admin/PayoutApprovalSection.tsx`, `pages/admin/PayoutLedgerPage.tsx`, `pages/admin/SystemHealthPage.tsx`, `features/admin-system-health/refundRequestsPresentation.ts`, `features/admin-system-health/useRefundRequests.ts`, and their tests (`PayoutLedgerPage.test.tsx`, `RefundRequestsSection.test.tsx`, `SystemHealthPage.test.tsx`). Paths are under `apps/myk9show/src/`.
- `PayoutLedgerPage.tsx` is already 820 lines. This PR moves `LedgerTable` and its row helpers into a sibling `PayoutLedgerTable.tsx` so the page shrinks, and `pnpm qa:code-quality-ratchet` passes.

**PR 2 (MYK9-2538, batched with MYK9-2557 by surface): the dashboard and alert list.**

- An alert opens the thing it is about: refund and payout alerts open `/admin/payouts#waiting-for-you`; a payouts-off alert opens that club's Payments tab. Others keep their health-check target.
- A waiting refund is one item. An alert whose `detail.refund_request_id` matches a waiting refund is not listed beside it, on the dashboard or on System health.
- A live alert (`detail.lifecycle === 'live'`) shows no Resolve, only the button that opens the thing. One-off alerts keep Resolve.
- Plain words: `alertDetailText.ts` maps known keys and never prints `kind:` or `amount_cents:`.
- One count: "Open alerts", the "Needs a look" count and System health's "N alerts need review" read from one selector, or each label says what it counts. "Nightly payout schedule" (`payout_cron` when unprovable) is not counted against "Checks passing".
- Files: `features/admin-overview/triageSelectors.ts`, `pages/admin/AdminDashboard/NeedsALookSection.tsx`, `pages/admin/AdminDashboard/TodayCounts.tsx`, `pages/admin/OperatorAlertsSection.tsx`, `features/admin-system-health/alertDetailText.ts`, `features/admin-system-health/operatorAlertsSelectors.ts`, `features/admin-system-health/systemHealthSelectors.ts`, and their tests.
- **Sequencing.** MYK9-2557 (tickets and role requests in "Needs a look", under MYK9-2555) changes the same two files. Per the batch-by-surface rule they share one branch and one PR, each issue claimed and closed on its own. MYK9-2529 (club request count) is Done, so it no longer competes. PR 2 starts after PR 1 merges, because its money links target the block PR 1 adds.

**PR 3 (MYK9-2538): the Payouts page tells the truth.**

- "No reconciliation attention items. Everything ties out." shows only when no money alert, waiting refund or missing fee is open (`features/financial/components/PlatformIncomeCard.tsx`, `platformAttention.ts`).
- Each ledger row links to its show (`PayoutLedgerTable.tsx` from PR 1).
- The pulled-entry note (`RefundDecisionAdvisory`) names the show and the club, says it is waiting on the club, and keeps its link for reading. It no longer says "Resolve before payout". Payout rules do not change.
- Files: the three above, `PayoutLedgerPage.tsx`, `PayoutLedgerPage.test.tsx`, `financialSummary.test.ts`.

**PR 4: new sub-issue needed: "A cron-failed alert closes when that job next succeeds, in plain words".** The 2026-11-28 comment on MYK9-2540 added this scope (three open "Waitlist expiration cron failed" alerts), and #4541 did not build it. The same issue should give the payout approval reminder (MYK9-2182 already closes it) and older open alerts `detail.lifecycle`, so PR 2's "no Resolve on live" rule needs no special cases. Edge functions under `apps/myk9show/supabase/functions/` (`_shared/alertAdmin.ts`, `_shared/alertResolve.ts`, `cron-waitlist-expiration/`, `cron-process-payouts/approvalReminders.ts`). Its own PR; `supabase functions deploy` needs the owner's go-ahead.

Order: Phase 0, then PR 0 if needed, PR 1, PR 2 and PR 3 in any order after PR 1, PR 4 in parallel. MYK9-2543 (owner clean-up) comes last.

## Do nothing, delete, or link instead

- **Do nothing.** The refund stays 1,900px down System health, behind a dashboard link that lands at the top, and Payouts keeps saying "Everything ties out" while money is open. The owner is the only person who can approve; this is the one place a missed item costs a real exhibitor money. Not acceptable for launch.
- **Link instead of move.** A dashboard deep link to `/admin/health#refunds` would fix the scroll alone, and is cheaper. It was weighed and the owner chose one home on Payouts (decision 1). It also leaves refunds and payouts on two pages, which is the duplication the consolidation rule asks us to remove.
- **Delete.** PR 1 deletes the refund section from System health, and PR 2 deletes the duplicate refund alert row. Nothing is copied.

## Owner decisions (in his words)

1. 2026-11-27, where money waiting for his yes lives: **"On Payouts, at the top"**. One block holding refunds and payouts, each naming the show; System health keeps a count that links there; the refund section moves, it is not copied.
2. 2026-11-27, alerts whose cause is still live: **"Yes, clear themselves"**. No Resolve on a live alert; a button opens the thing. One-off alerts keep Resolve.
3. 2026-11-27, the missing Stripe fee: **"Nightly retry"**. Built as MYK9-2541; on 2026-11-28 he chose "option 2", the minimal nightly cron.
4. 2026-11-28, reading a club's money: **"Yes, read any club"** (MYK9-2539).
5. 2026-11-28, a club's Payments tab for him: **"No, status only"** (MYK9-2542).
6. 2026-11-28, a pulled entry with no refund decision: **"Club decides"**. The note names the show and the club; payout rules do not change.

## Open questions

1. A ledger status filter (finding 12). **Recommendation:** do not build it. Row links in PR 3 and the block in PR 1 cover the walk's jobs; add a deep link with a filter only if the after-deploy walk shows a need.

## Phase 0: confirm before building

On Stripe test-mode rows only. The waiting $35.00 test refund and the open test alerts are the examples; MYK9-2543 clears them afterwards.

- Approving a refund, and resolving without refund, each close its alert (#4541 says yes; read the alert row after one test approval).
- Resolving a refund's alert by hand leaves the request pending (finding 3), so PR 2's dedupe is by `refund_request_id`, not by alert state.
- What the payout Approve card, the refund confirm dialog and the brake dialog show. None was seen on the walk.
- Whether `useRefundRequests.ts` can name the exhibitor for both refund kinds with an embed. If not, PR 0.

## Testing phase

- **Unit.** The block: refunds and payouts together, the empty line, plain reason, exhibitor named. System health: the count link, no refund section. Selectors: refund alert deduped, live alert without Resolve, one count shared by the three labels, `payout_cron` unprovable not counted. "Everything ties out" withheld while a money alert is open. Extend `PayoutLedgerPage.test.tsx`, `SystemHealthPage.test.tsx`, `triageSelectors.test.ts` and `OperatorAlertsSection.test.tsx` rather than add files.
- **SQL.** Only if PR 0 lands: an assertion-first test that a site admin reads the refund queue's names and a club admin and an exhibitor do not.
- **E2E.** No e2e test of refund approval exists. Add one against a test-mode fixture refund, extending the nearest admin spec.
- **Browser, after deploy.** A walk at 1440 and 400 wide as the fixture site admin, comparing page text before and after each click. Targets: approve a waiting refund in 2 screens and 3 clicks plus the password, no scroll; approve a waiting payout in 2 screens and 3 clicks plus the password.
