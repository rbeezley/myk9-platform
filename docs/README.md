# myK9 Documentation Index

This is the single index of **living** documentation. If a doc isn't listed here, it has been
retired to [`archive/`](archive/) (kept for history, not maintained).

## How docs are organized

- **🟡 Active** — a plan or audit whose work is still in progress or not yet started.
- **🔵 Reference** — a living doc meant to persist: ADRs, architecture, role definitions,
  runbooks, design-token source-of-truth, quality-system methodology.
- **`archive/`** — completed plans, dated point-in-time audits/handoffs, and superseded docs.
  Nothing is deleted; everything is recoverable via git history and stays browsable here.

## Anti-rot convention (read before adding a doc)

1. **New plans get a status line** under the title:
   `> **Status:** Active` (or `Complete` / `Abandoned`).
2. **When a plan's work merges**, flip its status to `Complete` and `git mv` it into
   `docs/archive/` (mirror its path), then update this index.
3. **This index is the source of truth** for what's live — add a row when you add a doc,
   remove the row when you archive one. Never let a shipped plan sit in `docs/` unlabeled.
4. **Reference docs stay** until the thing they describe is gone. Design-token READMEs are
   cited as source-of-truth in `apps/myk9show/src/features/*/tokens.ts` — do not archive
   those while the styles ship.

> Plan metadata is checked by `pnpm qa:plans` and fixture tests by `pnpm qa:plans:test`.
> Scope: non-archived top-level `docs/plan-*.md`; nested plans and OpenSpec keep their existing formats.
> [2026-09-05 reconciliation](qa/plan-metadata-reconciliation-2026-09-05.md) records dispositions and evidence gaps.

> Last full reconciliation: 2026-06-14 (see [`archive/plan-docs-cleanup-2026-06-14.md`](archive/plan-docs-cleanup-2026-06-14.md)).
> Reduced docs/ from 563 markdown files to 86 living docs (85 indexed below + this index); 484 retired to `archive/`.
> Second-pass triage 2026-06-14 archived 30 shipped/superseded plans (see [`plan-active-docs-triage-2026-06-14.md`](plan-active-docs-triage-2026-06-14.md)).
> (2026-06-14 follow-up: archived 4 more myK9Q-era reference docs — `SCHEMA-ANALYSIS`, `DATABASE-AUDIT`, `ONLINE-ENTRY-SYSTEM`, and the `2026-05-17-unify-myk9show-myk9q` plan — after the myK9Q app was removed.)
> (2026-07-12 status-column sweep: archived 4 shipped-but-unarchived plans whose bodies already read `Status: Complete` — `plan-dynamic-qa-infrastructure`, `plan-replication-occ-watermark-findings`, `plan-entry-management-layout`, `plan-motion-consistency` — and dropped their index rows.)

---

## Index

### Root — plans & playbooks

| Doc                                                                                                              | Status    | Title                                                                                           |
| ---------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| [DEFERRED-WORK.md](DEFERRED-WORK.md)                                                                             | Reference | Deferred Work Items                                                                             |
| [INTENT.md](INTENT.md)                                                                                           | Reference | myK9 Platform Intent Document                                                                   |
| [admin-mcp-local-setup.md](admin-mcp-local-setup.md)                                                             | Reference | Site-Admin MCP — local setup (read-only diagnostics)                                            |
| [ai-ux-adaptation.md](ai-ux-adaptation.md)                                                                       | Reference | myK9 Adaptation Notes — "4 AI UX Prompts" Guide                                                 |
| [audit-secretary-feature-inventory.md](audit-secretary-feature-inventory.md)                                     | Active    | Secretary Feature Inventory — core, optional, power                                             |
| [plan-incident-status-page.md](plan-incident-status-page.md)                                                     | Active    | Public status page and in-app incident notice (MYK9-2401)                                       |
| [plan-alert-reads-changes-only.md](plan-alert-reads-changes-only.md)                                             | Active    | "You're up" alerts read only what changed (MYK9-3862)                                           |
| [plan-offline-class-complete-warning.md](plan-offline-class-complete-warning.md)                                 | Active    | Offline Mark class complete: no false warning (MYK9-3796)                                       |
| [plan-one-add-entry.md](plan-one-add-entry.md)                                                                   | Active    | One Add entry, with or without internet (MYK9-3666)                                             |
| [plan-task-board.md](plan-task-board.md)                                                                         | Active    | Secretary task board (MYK9-3650)                                                                |
| [plan-akc-fastcat.md](plan-akc-fastcat.md)                                                                       | Active    | AKC Fast CAT support, not started                                                               |
| [codex-review-playbook.md](codex-review-playbook.md)                                                             | Reference | Codex review playbook                                                                           |
| [entitlement-operations.md](entitlement-operations.md)                                                           | Reference | Entitlement Operations                                                                          |
| [feature-audit-2026.md](feature-audit-2026.md)                                                                   | Reference | Feature Audit — Fall 2026                                                                       |
| [ia-review-admin-person-detail.md](ia-review-admin-person-detail.md)                                             | Active    | IA Review: Admin Person Detail + Soft-Delete Lifecycle                                          |
| [ia-review-entry-status-surfaces.md](ia-review-entry-status-surfaces.md)                                         | Active    | IA Review: Entry-Status Surfaces (cross-role)                                                   |
| [ia-review-exhibitor-surface.md](ia-review-exhibitor-surface.md)                                                 | Active    | IA Review: Exhibitor Surface (tab-axis + duplicate front doors)                                 |
| [ia-review-ringside-phone-layout.md](ia-review-ringside-phone-layout.md)                                         | Active    | IA Review: Ringside phone screens (MYK9-1697)                                                   |
| [ia-review-secretary-entry-management.md](ia-review-secretary-entry-management.md)                               | Active    | IA Review: Secretary Entry Management (cognitive-load track)                                    |
| [ia-review-secretary-show-workbench.md](ia-review-secretary-show-workbench.md)                                   | Active    | IA Review: Secretary Show Workbench (deletion list)                                             |
| [improve-audit-2026-06/README.md](improve-audit-2026-06/README.md)                                               | Active    | Improve Audit — June 2026 (remaining plans 003–006)                                             |
| [improve-audit-2026-07/README.md](improve-audit-2026-07/README.md)                                               | Active    | Production-Readiness Bug Audit — July 2026 (5 plans; reconciled vs UX walk)                     |
| [improve-audit-2026-07-11/README.md](improve-audit-2026-07-11/README.md)                                         | Active    | Codebase Health Audit — 2026-07-11 (6 executor plans + backlog)                                 |
| [improve-audit-2026-07-11/007-replication-core-split.md](improve-audit-2026-07-11/007-replication-core-split.md) | Active    | Plan 007 — Replication Core Split (tracked by OpenSpec)                                         |
| [launch-milestone-qa-checklist.md](launch-milestone-qa-checklist.md)                                             | Reference | Launch-Milestone QA Checklist                                                                   |
| [launch/go-live-2026-07-11.md](launch/go-live-2026-07-11.md)                                                     | Active    | Go-Live Gate Review — 2026-07-11                                                                |
| [launch/go-live-2026-07-26.md](launch/go-live-2026-07-26.md)                                                     | Active    | Go-Live Gate Review — 2026-07-26 (delta: CI/advisor drift + owner gates)                        |
| [plan-atomic-conflict-choice.md](plan-atomic-conflict-choice.md)                                                 | Active    | Atomic conflict choice: a choice never lands on a row that changed (MYK9-2357)                  |
| [plan-results-posting-rule.md](plan-results-posting-rule.md)                                                     | Active    | Posting results: one rule for every show (MYK9-2709)                                            |
| [plan-financial-report-ledger.md](plan-financial-report-ledger.md)                                               | Active    | Financial Report: money from the entry form ledger, sections by who paid (MYK9-2710, MYK9-2723) |
| [plan-dog-page-redesign.md](plan-dog-page-redesign.md)                                                           | Active    | Dog page redesign, five phases (MYK9-3358)                                                      |
| [plan-query-speed-tracking.md](plan-query-speed-tracking.md)                                                     | Active    | Query speed card on /admin/health: nightly database snapshots (MYK9-2932)                       |
| [plan-secreterrier-gaps.md](plan-secreterrier-gaps.md)                                                           | Active    | Remove barriers to adopting myK9Show for scent work trials (MYK9-3060)                          |
| [plan-finish-in-show-desk.md](plan-finish-in-show-desk.md)                                                       | Active    | A class finishes on Show Desk; the Results tab becomes Finish (MYK9-2693)                       |
| [plan-clubs-replica-per-account.md](plan-clubs-replica-per-account.md)                                           | Active    | Clubs replica: rows kept per account (MYK9-2168, MYK9-2158)                                     |
| [plan-site-admin-roles-console.md](plan-site-admin-roles-console.md)                                             | Active    | Roles & Permissions: read-only for launch (MYK9-2564)                                           |
| [plan-cart-server-first.md](plan-cart-server-first.md)                                                           | Active    | Cart totals come from the server, not the click order (MYK9-2340)                               |
| [plan-check-in-choice-card.md](plan-check-in-choice-card.md)                                                     | Active    | Show Desk: answer "not checked in" on the class, in place (MYK9-2829)                           |
| [plan-review-entries-choice-card.md](plan-review-entries-choice-card.md)                                         | Active    | Dashboard: answer "N pending entries" in place (MYK9-2833)                                      |
| [plan-waitlist-spot-choice-card.md](plan-waitlist-spot-choice-card.md)                                           | Active    | Show Desk: answer "a spot opened" in place (MYK9-2834)                                          |
| [plan-entry-window-times.md](plan-entry-window-times.md)                                                         | Active    | Real entry opening and closing times (MYK9-2613)                                                |
| [plan-admin-users-ux-fixes-2026-08-18.md](plan-admin-users-ux-fixes-2026-08-18.md)                               | Active    | Admin Users UX Fixes                                                                            |
| [plan-ai-natural-language-access.md](plan-ai-natural-language-access.md)                                         | Active    | AI Natural-Language Access Plan                                                                 |
| [plan-card-money-received.md](plan-card-money-received.md)                                                       | Active    | Card money counts as received on an entry form (MYK9-1637)                                      |
| [plan-class-change-requests.md](plan-class-change-requests.md)                                                   | Active    | Class change requests: the exhibitor asks, the secretary accepts (MYK9-1929)                    |
| [plan-class-fees.md](plan-class-fees.md)                                                                         | Active    | Class fees: the show's fee is the default, a class's own fee wins (MYK9-1931)                   |
| [plan-class-panel-judge.md](plan-class-panel-judge.md)                                                           | Active    | Class Panel Judge Picker and Schedule Bulk Edit                                                 |
| [plan-core-object-ui-consistency.md](plan-core-object-ui-consistency.md)                                         | Active    | Core-Object UI Consistency                                                                      |
| [plan-day-of-changes.md](plan-day-of-changes.md)                                                                 | Active    | Day-of changes: one habit for every change to a dog's entry (MYK9-1940)                         |
| [plan-club-admin-money-and-people.md](plan-club-admin-money-and-people.md)                                       | Active    | Club admin after set-up: money and people (MYK9-1984, MYK9-1985, MYK9-1986)                     |
| [plan-club-first-hour.md](plan-club-first-hour.md)                                                               | Active    | A club's first hour: from "Add your club" to a published show (MYK9-1979)                       |
| [plan-club-members-one-list.md](plan-club-members-one-list.md)                                                   | Active    | Club Members: one list instead of four sub-tabs (MYK9-2364)                                     |
| [plan-entry-lists-signals.md](plan-entry-lists-signals.md)                                                       | Active    | Entry lists: a signal on Show Desk when something is waiting (MYK9-1949)                        |
| [plan-exhibitor-entry-to-paid.md](plan-exhibitor-entry-to-paid.md)                                               | Active    | Exhibitor entry, from the show page to paid (MYK9-1963, MYK9-1964)                              |
| [plan-automatic-email-jobs.md](plan-automatic-email-jobs.md)                                                     | Active    | Automatic email jobs: one queue the server sends itself (MYK9-2124)                             |
| [plan-exhibitor-wait.md](plan-exhibitor-wait.md)                                                                 | Active    | The exhibitor's wait: from paid to show day (MYK9-1998 to MYK9-2001)                            |
| [plan-judge-at-the-ring.md](plan-judge-at-the-ring.md)                                                           | Active    | The judge at the ring: never wrong, never lost, less work than paper (MYK9-2002)                |
| [plan-junior-handler-fee-v2.md](plan-junior-handler-fee-v2.md)                                                   | Active    | Junior handler entry fee — restart plan (MYK9-662 v2)                                           |
| [plan-merge-duplicate-people.md](plan-merge-duplicate-people.md)                                                 | Active    | Admin: merge two records for the same person (MYK9-2560)                                        |
| [plan-merge-queue.md](plan-merge-queue.md)                                                                       | Abandoned | Merge queue: test a PR once against current main (MYK9-2239)                                    |
| [plan-master-detail-lists.md](plan-master-detail-lists.md)                                                       | Active    | Master-Detail Lists — list left, detail right on wide screens                                   |
| [plan-entries-filter-button.md](plan-entries-filter-button.md)                                                   | Active    | Entries Filter Button — one Filter button, searchable multi-select                              |
| [plan-myk9-1508-ringside-acceptance.md](plan-myk9-1508-ringside-acceptance.md)                                   | Active    | Ringside menu acceptance repair (MYK9-1508)                                                     |
| [plan-refused-scores-on-show-desk.md](plan-refused-scores-on-show-desk.md)                                       | Active    | Show Desk: scores a judge's device had refused (MYK9-2017)                                      |
| [plan-reload-own-write.md](plan-reload-own-write.md)                                                             | Active    | A reload right after a score is sent: recognise the judge's own write (MYK9-2371)               |
| [plan-rbac-cache-expiry.md](plan-rbac-cache-expiry.md)                                                           | Active    | Saved permissions expire at the first grant's expiry (MYK9-2667)                                |
| [plan-ringside-phone-layout.md](plan-ringside-phone-layout.md)                                                   | Active    | Ringside phone layout: one top bar, the list first (MYK9-1697)                                  |
| [plan-results-available-email.md](plan-results-available-email.md)                                               | Active    | Results available email: send it by itself (MYK9-2426)                                          |
| [plan-show-closeout.md](plan-show-closeout.md)                                                                   | Active    | Closing out a show: one "Finish the show" list (MYK9-1945)                                      |
| [plan-myk9-1327-atomic-judge-pick.md](plan-myk9-1327-atomic-judge-pick.md)                                       | Active    | Atomic class-judge pick (MYK9-1327, Option C)                                                   |
| [plan-offline-desk-payments-queue.md](plan-offline-desk-payments-queue.md)                                       | Active    | Offline cash and check payments through the upload queue (MYK9-2479)                            |
| [plan-offline-placements.md](plan-offline-placements.md)                                                         | Active    | Offline placements and coin flips: one laptop places a class with no internet (MYK9-3130)       |
| [plan-offline-scale.md](plan-offline-scale.md)                                                                   | Active    | Offline and scale: page and alert now, scope later (MYK9-2252, MYK9-2253)                       |
| [plan-one-rule-one-place.md](plan-one-rule-one-place.md)                                                         | Active    | One rule, one place: four rules that keep coming back as bugs (MYK9-2628)                       |
| [plan-people-directory-on-devices.md](plan-people-directory-on-devices.md)                                       | Active    | People directory on devices: page it, keep sign-out as built, scope later (MYK9-2253)           |
| [plan-one-home-per-class.md](plan-one-home-per-class.md)                                                         | Active    | One home for a class: Show Desk for the secretary, Ringside for the exhibitor (MYK9-1942)       |
| [plan-one-show-page.md](plan-one-show-page.md)                                                                   | Active    | One show page for the exhibitor and the secretary (MYK9-2485)                                   |
| [plan-overview-schedule-hub.md](plan-overview-schedule-hub.md)                                                   | Active    | Overview Schedule as the Secretary's Hub — status, checklist, lighter Setup                     |
| [plan-refund-outcome-email.md](plan-refund-outcome-email.md)                                                     | Active    | The refund-outcome email: denial only, A/B/C for the owner (MYK9-2249)                          |
| [plan-premium-completeness.md](plan-premium-completeness.md)                                                     | Active    | The premium list: complete and correct before anything else (MYK9-1952)                         |
| [plan-premium-free-at-launch.md](plan-premium-free-at-launch.md)                                                 | Active    | Premium is free for everyone at launch: one switch, subscription code kept (MYK9-2598)          |
| [plan-premium-narrative-rebuild.md](plan-premium-narrative-rebuild.md)                                           | Active    | Rebuild a premium narrative from the show's details (MYK9-2280)                                 |
| [plan-print-packets.md](plan-print-packets.md)                                                                   | Active    | Print packets: paperwork by trial, by judge, on paper and as PDF (MYK9-1924)                    |
| [plan-secretary-show-home.md](plan-secretary-show-home.md)                                                       | Active    | Secretary Show Home — one page for Overview, Show Day and Setup                                 |
| [plan-show-day-db-load.md](plan-show-day-db-load.md)                                                             | Active    | Show-day database load: cut per-device reads, then find the Micro ceiling                       |
| [plan-entry-rush-load-test.md](plan-entry-rush-load-test.md)                                                     | Active    | Entry-opening rush load test: fixture, exhibitor driver, workflow (MYK9-3024)                   |
| [plan-entry-results-change-probe.md](plan-entry-results-change-probe.md)                                         | Active    | Entry-results "anything changed?" probe: make it cheap                                          |
| [plan-one-request-sync.md](plan-one-request-sync.md)                                                             | Active    | One "what changed?" request per sync pass (MYK9-3017)                                           |
| [plan-request-scheduler.md](plan-request-scheduler.md)                                                           | Active    | One priority-aware request scheduler per device (MYK9-3224)                                     |
| [plan-startup-sync-bundle.md](plan-startup-sync-bundle.md)                                                       | Active    | Fewer startup requests: class bundle + duplicate-read cleanup (MYK9-3236)                       |
| [plan-replication-sync-reads.md](plan-replication-sync-reads.md)                                                 | Active    | Replication sync: fewer device reads per pass, calmer reconnect (MYK9-2578/2579/2595)           |
| [plan-site-admin-trouble.md](plan-site-admin-trouble.md)                                                         | Active    | Site admin trouble: from alert to fixed (MYK9-2555)                                             |
| [plan-site-admin-money.md](plan-site-admin-money.md)                                                             | Active    | Site admin money: one "Waiting for you" block at the top of Payouts (MYK9-2538)                 |
| [plan-list-toolkit.md](plan-list-toolkit.md)                                                                     | Active    | List Toolkit — shared search, filter and bulk actions                                           |
| [plan-step-up-reauth.md](plan-step-up-reauth.md)                                                                 | Active    | Step-up re-authentication for refunds and role changes (MYK9-1208)                              |
| [plan-myk9-1010-owner-address.md](plan-myk9-1010-owner-address.md)                                               | Active    | MYK9-1010 — Require the owner's address on AKC entries                                          |
| [plan-myk9-110-recovery-rehearsal-2026-09-07.md](plan-myk9-110-recovery-rehearsal-2026-09-07.md)                 | Active    | MYK9-110 cross-project recovery rehearsal — execution plan                                      |
| [plan-myk9-110-backup-activation.md](plan-myk9-110-backup-activation.md)                                         | Active    | MYK9-110 independent backup activation                                                          |
| [plan-docs-site.md](plan-docs-site.md)                                                                           | Active    | Plan: myK9Show Guides — public docs site                                                        |
| [plan-exhibitor-elderly-ux-remediation.md](plan-exhibitor-elderly-ux-remediation.md)                             | Active    | Exhibitor Elderly UX Remediation Plan                                                           |
| [plan-exhibitor-onboarding-remediation.md](plan-exhibitor-onboarding-remediation.md)                             | Active    | Exhibitor Onboarding Remediation Plan                                                           |
| [plan-exhibitor-show-actions.md](plan-exhibitor-show-actions.md)                                                 | Active    | Exhibitor Show Actions — inventory and one actions surface (MYK9-631)                           |
| [plan-fix-nightly-review-2026-07-20.md](plan-fix-nightly-review-2026-07-20.md)                                   | Active    | Plan: Fix nightly review findings                                                               |
| [plan-backlog-batches-2026-09-24.md](plan-backlog-batches-2026-09-24.md)                                         | Active    | Linear backlog in batches 2026-09-24 — overnight, 38 issues into 12 PRs                         |
| [plan-backlog-batches-2026-10-30.md](plan-backlog-batches-2026-10-30.md)                                         | Active    | Linear Todo in batches 2026-10-30 — 38 issues into 18 PRs, two lanes, a review sweep            |
| [plan-hermetic-e2e-fixtures.md](plan-hermetic-e2e-fixtures.md)                                                   | Active    | Hermetic E2E fixtures for the PR-smoke UI specs                                                 |
| [plan-linear-todo-2026-09-05.md](plan-linear-todo-2026-09-05.md)                                                 | Active    | Current Linear Todo implementation plan — 2026-09-05                                            |
| [plan-myk9-110-recovery-rehearsal-2026-09-07.md](plan-myk9-110-recovery-rehearsal-2026-09-07.md)                 | Complete  | MYK9-110 — cross-project recovery rehearsal                                                     |
| [plan-myk9-17-role-journey-visual-qa.md](plan-myk9-17-role-journey-visual-qa.md)                                 | Active    | Plan: MYK9-17 Role-Journey Visual QA Matrix                                                     |
| [plan-myk9-366.md](plan-myk9-366.md)                                                                             | Active    | MYK9-366 — Career show calendar dates                                                           |
| [plan-myk9-369.md](plan-myk9-369.md)                                                                             | Active    | MYK9-369 — registration dog picker search                                                       |
| [plan-myk9-65-class-entry-count-consistency.md](plan-myk9-65-class-entry-count-consistency.md)                   | Active    | MYK9-65: Class Entry Count Consistency                                                          |
| [plan-sidebar-account-footer.md](plan-sidebar-account-footer.md)                                                 | Active    | Sidebar Account Footer Plan                                                                     |
| [plan-sidebar-browse-pane.md](plan-sidebar-browse-pane.md)                                                       | Active    | Sidebar: labeled icon rail and one browse pane (Shows/Dogs/People/Clubs)                        |
| [plan-wave2-cross-role-seam-recovery.md](plan-wave2-cross-role-seam-recovery.md)                                 | Active    | Wave 2 Cross-Role Seam Recovery Implementation Plan                                             |
| [plan-workflow-speedup.md](plan-workflow-speedup.md)                                                             | Active    | Workflow speed-up: fewer cycles, earlier finds, lighter instructions                            |
| [plan-secretary-walk-remediation.md](plan-secretary-walk-remediation.md)                                         | Active    | Secretary task-walk findings — remediation + task-card guide                                    |
| [plan-secretary-access-request.md](plan-secretary-access-request.md)                                             | Active    | Additional access request flow                                                                  |
| [plan-secretary-crud-consolidation.md](plan-secretary-crud-consolidation.md)                                     | Active    | Secretary CRUD consolidation — one way to do each thing                                         |
| [plan-secretary-show-actions.md](plan-secretary-show-actions.md)                                                 | Active    | Secretary Show Actions — inventory and collapse plan (MYK9-630)                                 |
| [plan-operator-phone-alerts.md](plan-operator-phone-alerts.md)                                                   | Active    | Operator phone alerts on a show weekend (MYK9-2402)                                             |
| [plan-ringside-entry-list-redesign.md](plan-ringside-entry-list-redesign.md)                                     | Active    | Ringside entry list redesign (option G)                                                         |
| [plan-f29b-operational-actions-home.md](plan-f29b-operational-actions-home.md)                                   | Active    | F29b — move-up and run order have no reachable surface                                          |
| [plan-ai-support-triage.md](plan-ai-support-triage.md)                                                           | Active    | AI Support Triage — external scheduled agent (design spec)                                      |
| [plan-ai-support-triage-implementation.md](plan-ai-support-triage-implementation.md)                             | Active    | AI Support Triage — implementation plan (9 tasks)                                               |
| [plan-stripe-golive-enforcement.md](plan-stripe-golive-enforcement.md)                                           | Active    | Stripe Go-Live Enforcement — capacity gate + waitlist Phases 7/8                                |
| [plan-stripe-nightly-reconciliation.md](plan-stripe-nightly-reconciliation.md)                                   | Active    | Nightly check of the app's money records against Stripe (MYK9-1957)                             |
| [plan-trial-packet-automation.md](plan-trial-packet-automation.md)                                               | Active    | Trial Packet Automation — per-day unit, Deno renderer, cron (MYK9-228)                          |
| [superpowers/plans/2026-08-23-unified-scoresheet.md](superpowers/plans/2026-08-23-unified-scoresheet.md)         | Active    | Unified check-in sheet + scoresheet — one jsPDF renderer for Reports + packet                   |
| [superpowers/plans/2026-09-14-review-gate-tiers.md](superpowers/plans/2026-09-14-review-gate-tiers.md)           | Active    | Risk-scaled review gate tiers — floor calculator, tiered evidence, owner override               |
| [MYK9-694](superpowers/plans/2026-09-20-myk9-694-premium-publish-recovery.md)                                    | Active    | Private, committed premium publication                                                          |
| [plan-test-account-migration.md](plan-test-account-migration.md)                                                 | Active    | Test Account Migration — test.myk9.com → myk9t.com, prune junk auth users                       |
| [navigation-ia.md](navigation-ia.md)                                                                             | Reference | Navigation & IA Sketch — Fall 2026                                                              |
| [plan-active-docs-triage-2026-06-14.md](plan-active-docs-triage-2026-06-14.md)                                   | Active    | Active-Docs Triage — 2026-06-14                                                                 |
| [plan-anon-grant-rls-tightening.md](plan-anon-grant-rls-tightening.md)                                           | Active    | MYK9-93 — Anon grant & RLS tightening (launch gate)                                             |
| [plan-architecture-deepening.md](plan-architecture-deepening.md)                                                 | Active    | Architecture Deepening Plan                                                                     |
| [plan-ia-admin-person-detail.md](plan-ia-admin-person-detail.md)                                                 | Active    | Admin Person Detail + Soft-Delete Lifecycle Consolidation (4 phases)                            |
| [plan-ia-exhibitor-surface.md](plan-ia-exhibitor-surface.md)                                                     | Active    | Exhibitor Surface IA Remediation (4 phases; Phase A shipped, B–D open)                          |
| [plan-asca-level-c-classes.md](plan-asca-level-c-classes.md)                                                     | Active    | ASCA Level C — seed continuation classes into the wizard template                               |
| [plan-askq-revival.md](plan-askq-revival.md)                                                                     | Active    | AskQ Revival & Simplification (select-then-bundle)                                              |
| [plan-data-access-module-drift.md](plan-data-access-module-drift.md)                                             | Active    | Data Access Module Drift Plan                                                                   |
| [plan-entries-read-consolidation.md](plan-entries-read-consolidation.md)                                         | Active    | Entry-Read Module Consolidation (findings from Plan 004 spike)                                  |
| [plan-show-details-step-extraction/README.md](plan-show-details-step-extraction/README.md)                       | Active    | Show Details Step Extraction (ShowDetailsStep.tsx hotspot follow-up)                            |
| [plan-security-remediation-2026-08-01.md](plan-security-remediation-2026-08-01.md)                               | Active    | Security Findings Remediation — 2026-08-01 (ordered exploitability work)                        |
| [plan-entry-draw-lottery.md](plan-entry-draw-lottery.md)                                                         | Active    | Entry Draw / Lottery — random-draw intake (depends on payment plan)                             |
| [plan-entry-payment-request.md](plan-entry-payment-request.md)                                                   | Active    | Entry Payment, Waitlist & Capacity (links, pay-to-claim, judge-day)                             |
| [plan-exhibitor-early-checkin.md](plan-exhibitor-early-checkin.md)                                               | Active    | Exhibitor early check-in — toggle gate (P1 done) + /at-show fix (P2)                            |
| [plan-google-apple-integrations.md](plan-google-apple-integrations.md)                                           | Active    | Google & Apple integration roadmap — launch set + wallet fast-follow (v3)                       |
| [plan-label-print-calibration.md](plan-label-print-calibration.md)                                               | Active    | Label print calibration — offsets, shared panel, alignment test sheet                           |
| [plan-landing-hero-lcp-prerender.md](plan-landing-hero-lcp-prerender.md)                                         | Active    | Landing-page mobile LCP — prerender + hydrate the hero                                          |
| [plan-launch-execution-lanes.md](plan-launch-execution-lanes.md)                                                 | Active    | Plan: Fall Launch — Execution Lanes (canonical to-do)                                           |
| [plan-linear-backlog-batches.md](plan-linear-backlog-batches.md)                                                 | Active    | Linear Backlog Batch Plan — Todo + Backlog triage into parallel lanes                           |
| [plan-myk9-64-secretary-show-desk-simplification.md](plan-myk9-64-secretary-show-desk-simplification.md)         | Active    | MYK9-64 — Secretary Show Desk simplification (dedupe routes, affordances)                       |
| [plan-myk9-80-podium-completion-celebration.md](plan-myk9-80-podium-completion-celebration.md)                   | Active    | MYK9-80 — At-show podium + class completion celebration                                         |
| [plan-myk9-84-authz-dead-letter.md](plan-myk9-84-authz-dead-letter.md)                                           | Active    | MYK9-84 — Permanent Authorization Dead-Letter Messaging                                         |
| [plan-myk9-100-entry-status-kind.md](plan-myk9-100-entry-status-kind.md)                                         | Active    | MYK9-100 — Preserve entry status kind for honest exhibitor badges                               |
| [plan-myk9-508-reentry.md](plan-myk9-508-reentry.md)                                                             | Active    | MYK9-508 — Resume an unfinished show entry                                                      |
| [plan-myk9-698-bootstrap-structural.md](plan-myk9-698-bootstrap-structural.md)                                   | Active    | MYK9-698 — Worktree bootstrap hardening                                                         |
| [plan-myk9-180-show-email-delivery-history.md](plan-myk9-180-show-email-delivery-history.md)                     | Active    | MYK9-180 — Show email delivery history in Communication History                                 |
| [plan-myk9-269-279-batch.md](plan-myk9-269-279-batch.md)                                                         | Active    | MYK9-269–279 — Accessibility, E2E typecheck, and route cleanup (MYK9-277 deferred)              |
| [plan-operator-docs-portal.md](plan-operator-docs-portal.md)                                                     | Deferred  | Gated Operator Docs Portal — searchable runbooks (deferred 2026-06-27)                          |
| [plan-phase4-seam-render-only.md](plan-phase4-seam-render-only.md)                                               | Active    | Plan: Phase 4 seam render-only read strategy                                                    |
| [plan-pull-management-split.md](plan-pull-management-split.md)                                                   | Active    | Pull Management — separate show-day pull state from refund accounting                           |
| [plan-public-results-release-gate.md](plan-public-results-release-gate.md)                                       | Active    | Plan: Server-side gate for public/anon scored results                                           |
| [plan-quick-wins.md](plan-quick-wins.md)                                                                         | Active    | Quick Wins Batch Plan                                                                           |
| [plan-2026-09-07-quick-wins.md](plan-2026-09-07-quick-wins.md)                                                   | Active    | Quick-wins remediation — MYK9-437, MYK9-439, MYK9-436, MYK9-438, MYK9-435                       |
| [plan-replication-insert-idempotency.md](plan-replication-insert-idempotency.md)                                 | Active    | Replication INSERT retry idempotency — investigation verdict (B)                                |
| [plan-restore-ui-remediation.md](plan-restore-ui-remediation.md)                                                 | Active    | Plan: Fix the Deleted Entities (restore) UI                                                     |
| [plan-result-reveal-share-card.md](plan-result-reveal-share-card.md)                                             | Active    | Plan: Result Reveal + Share Card                                                                |
| [plan-supabase-disk-io-remediation.md](plan-supabase-disk-io-remediation.md)                                     | Active    | Supabase Disk IO write amplification remediation plan                                           |
| [plan-site-admin-mcp-v1.md](plan-site-admin-mcp-v1.md)                                                           | Active    | Site Admin MCP V1 Implementation Plan                                                           |
| [plan-site-admin-new-club.md](plan-site-admin-new-club.md)                                                       | Active    | Site admin: one way to approve a new club (MYK9-2512, MYK9-2513)                                |
| [plan-soft-delete-person-rpc.md](plan-soft-delete-person-rpc.md)                                                 | Active    | Plan: Fix person soft-delete (RLS WITH-CHECK block)                                             |
| [plan-template-authoring-removal.md](plan-template-authoring-removal.md)                                         | Active    | Template Authoring Removal — keep the data model, delete the editor                             |
| [security-audit-2026-07/README.md](security-audit-2026-07/README.md)                                             | Active    | Security Audit Remediation — July 2026 (17 findings; 0 P0/P1; 6 plans)                          |
| [plan-ux-journey-audit.md](plan-ux-journey-audit.md)                                                             | Active    | Plan: UX Journey Audit — Exhibitor & Secretary                                                  |
| [plan-ringside-occ-admission-control.md](plan-ringside-occ-admission-control.md)                                 | Active    | Ringside OCC admission control — MYK9-115 conflict-storm breaker                                |
| [plan-weekly-findings-remediation-2026-07-31.md](plan-weekly-findings-remediation-2026-07-31.md)                 | Active    | Weekly Findings Remediation — 2026-07-31 (3 P0 / 5 P1; phased opsx roadmap)                     |
| [plan-admin-dashboard-data-contract.md](plan-admin-dashboard-data-contract.md)                                   | Active    | Admin dashboard/health redesign — resolved data sources per element                             |
| [plan-ux-journey-phase6.md](plan-ux-journey-phase6.md)                                                           | Active    | Plan: UX Journey Audit — Phase 6 (Remediation Verification)                                     |
| [plan-wave1-exhibitor-entry-payment-trust.md](plan-wave1-exhibitor-entry-payment-trust.md)                       | Active    | Wave 1 Exhibitor Entry And Payment Trust Implementation Plan                                    |
| [plan-workflow-process-consolidation.md](plan-workflow-process-consolidation.md)                                 | Active    | Workflow & process consolidation — PLAYBOOK.md, CLAUDE.md slim, skills audit                    |
| [plan-wave3a-at-show-phone-polish.md](plan-wave3a-at-show-phone-polish.md)                                       | Active    | Wave 3A At-Show Phone Polish Plan                                                               |
| [plan-wave3b-results-my-shows-clarity.md](plan-wave3b-results-my-shows-clarity.md)                               | Active    | Wave 3B Results and My Shows Clarity Plan                                                       |
| [playbook-impeccable-page-improvements.md](playbook-impeccable-page-improvements.md)                             | Reference | Impeccable Page-Improvement Playbook                                                            |
| [reference/impeccable-sweep-log.md](reference/impeccable-sweep-log.md)                                           | Reference | Impeccable sweep log — which page was last swept, when, and by which PR                         |
| [reference/ui-vocabulary.md](reference/ui-vocabulary.md)                                                         | Reference | UI vocabulary — Add + <noun>, one word per action across every role                             |
| [quality-scorecard-iso-25010.md](quality-scorecard-iso-25010.md)                                                 | Active    | Quality Scorecard — ISO/IEC 25010:2023 self-assessment (2026-08-23)                             |
| [rulebooks/README.md](rulebooks/README.md)                                                                       | Reference | Sport & Registry Rulebooks — source reference library                                           |

### plans/ — feature & phase plans

| Doc                                                                                                          | Status    | Title                                                                          |
| ------------------------------------------------------------------------------------------------------------ | --------- | ------------------------------------------------------------------------------ |
| [plans/2026-06-12-user-documentation-support-plan.md](plans/2026-06-12-user-documentation-support-plan.md)   | Active    | User Documentation and Support Materials Implementation Plan                   |
| [plans/2026-07-16-nightly-review-fixes.md](plans/2026-07-16-nightly-review-fixes.md)                         | Active    | Nightly Review Fixes — 2026-07-16                                              |
| [plans/2026-09-05-myk9-381-result-merge.md](plans/2026-09-05-myk9-381-result-merge.md)                       | Complete  | MYK9-381 canonical result merge, scoped refresh, and deployed closure evidence |
| [plans/design_handoff_premiums/README.md](plans/design_handoff_premiums/README.md)                           | Reference | Handoff: Premium List Designs (myK9Show)                                       |
| [plans/qa/2026-05-12-nightly-e2e-repair-batches.md](plans/qa/2026-05-12-nightly-e2e-repair-batches.md)       | Active    | Nightly E2E Repair Batches                                                     |
| [plans/qa/2026-05-12-proactive-quality-system-plan.md](plans/qa/2026-05-12-proactive-quality-system-plan.md) | Reference | Proactive Quality System Plan                                                  |
| [plans/strategy/2026-04-11-north-star-fall-2026.md](plans/strategy/2026-04-11-north-star-fall-2026.md)       | Reference | Plan: Stabilize myK9 Platform Toward a Solid Fall 2026 Launch                  |

### adr/ — architecture decision records

| Doc                                                                                            | Status    | Title                                                                             |
| ---------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------- |
| [adr/001-monorepo-pnpm-turborepo.md](adr/001-monorepo-pnpm-turborepo.md)                       | Reference | ADR-001: Monorepo with pnpm and Turborepo                                         |
| [adr/002-base-ui-over-radix.md](adr/002-base-ui-over-radix.md)                                 | Reference | ADR-002: Base UI (via shadcn/ui) over Radix Primitives                            |
| [adr/003-zustand-state-management.md](adr/003-zustand-state-management.md)                     | Reference | ADR-003: Zustand for State Management                                             |
| [adr/004-offline-first-indexeddb.md](adr/004-offline-first-indexeddb.md)                       | Reference | ADR-004: Offline-First Architecture with IndexedDB                                |
| [adr/005-dual-ui-strategy.md](adr/005-dual-ui-strategy.md)                                     | Reference | ADR-005: Dual UI Strategy -- Tailwind/shadcn for myK9Show, Semantic CSS for myK9Q |
| [adr/006-package-boundaries.md](adr/006-package-boundaries.md)                                 | Reference | ADR-006: Package Boundaries and Dependency Graph                                  |
| [adr/007-supabase-backend.md](adr/007-supabase-backend.md)                                     | Reference | ADR-007: Supabase as Unified Backend                                              |
| [adr/008-entity-module-export-shape.md](adr/008-entity-module-export-shape.md)                 | Reference | ADR-008: Canonical Entity-Module Export Shape (Flat Named Functions)              |
| [adr/009-online-only-data-access-exceptions.md](adr/009-online-only-data-access-exceptions.md) | Reference | ADR-009: Online-Only Data Access Exceptions                                       |
| [adr/README.md](adr/README.md)                                                                 | Reference | Architecture Decision Records                                                     |

### architecture/ — system references

| Doc                                                                      | Status    | Title                                    |
| ------------------------------------------------------------------------ | --------- | ---------------------------------------- |
| [architecture/API.md](architecture/API.md)                               | Reference | API Reference -- Supabase Edge Functions |
| [architecture/ARCHITECTURE.md](architecture/ARCHITECTURE.md)             | Reference | Architecture                             |
| [architecture/PUSH-NOTIFICATIONS.md](architecture/PUSH-NOTIFICATIONS.md) | Reference | Push Notifications — Operations Guide    |
| [architecture/VERCEL-SETUP.md](architecture/VERCEL-SETUP.md)             | Reference | Vercel Deployment Setup                  |

### audits/ — active audits

| Doc                                                                                                              | Status    | Title                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [audits/2026-06-28-overnight-launch-readiness-sweep.md](audits/2026-06-28-overnight-launch-readiness-sweep.md)   | Active    | Overnight Launch-Readiness Sweep                                                                                                               |
| [audits/registry-entry-rules-audit-2026-12-15.md](audits/registry-entry-rules-audit-2026-12-15.md)               | Reference | Registry entry rules audit: opening, closing, waitlist, day-of entry, premium (MYK9-3061)                                                      |
| [audits/2026-07-01-show-creation-wizard-ux.md](audits/2026-07-01-show-creation-wizard-ux.md)                     | Active    | UX Findings — Show Creation Wizard                                                                                                             |
| [audits/2026-07-01-secretary-journey-ux-audit.md](audits/2026-07-01-secretary-journey-ux-audit.md)               | Active    | UX Audit — Secretary Journey Walkthrough                                                                                                       |
| [audits/2026-11-06-show-desk-ux-audit.md](audits/2026-11-06-show-desk-ux-audit.md)                               | Active    | UX Audit — Show Desk (task coverage, MYK9-1727)                                                                                                |
| [audits/2026-07-08-replication-offline-scoring.md](audits/2026-07-08-replication-offline-scoring.md)             | Active    | Replication Layer Audit — Offline Scoring Durability                                                                                           |
| [audits/2026-07-01-ui-verification-matrix.md](audits/2026-07-01-ui-verification-matrix.md)                       | Active    | UI Verification Matrix — Theme × Viewport × A11y (+ [icon-button appendix](audits/2026-07-01-ui-verification-matrix-appendix-icon-buttons.md)) |
| [audits/2026-06-code-quality/08-config-flag-debt.md](audits/2026-06-code-quality/08-config-flag-debt.md)         | Active    | 08 Config And Flag Debt                                                                                                                        |
| [audits/2026-06-code-quality/09-phase-2-verification.md](audits/2026-06-code-quality/09-phase-2-verification.md) | Active    | 09 Phase 2 Verification                                                                                                                        |
| [audits/2026-06-code-quality/README.md](audits/2026-06-code-quality/README.md)                                   | Reference | Code-Quality Audit Run                                                                                                                         |
| [audits/2026-06-code-quality/SUMMARY.md](audits/2026-06-code-quality/SUMMARY.md)                                 | Active    | Code-Quality Audit Summary                                                                                                                     |
| [audits/2026-06-proactive-qa/db-advisors.md](audits/2026-06-proactive-qa/db-advisors.md)                         | Active    | Database Drift Checks — 2026-06-12                                                                                                             |
| [audits/2026-06-ux-journeys/00-recon.md](audits/2026-06-ux-journeys/00-recon.md)                                 | Reference | UX Journey Audit Recon                                                                                                                         |
| [audits/2026-06-ux-journeys/01-exhibitor-journey.md](audits/2026-06-ux-journeys/01-exhibitor-journey.md)         | Active    | UX Audit: Exhibitor Journey                                                                                                                    |
| [audits/2026-06-ux-journeys/02-secretary-journey.md](audits/2026-06-ux-journeys/02-secretary-journey.md)         | Active    | UX Audit: Secretary Journey                                                                                                                    |
| [audits/2026-06-ux-journeys/03-cross-role-seams.md](audits/2026-06-ux-journeys/03-cross-role-seams.md)           | Active    | UX Audit: Cross-Role Seams                                                                                                                     |
| [audits/2026-06-ux-journeys/SUMMARY.md](audits/2026-06-ux-journeys/SUMMARY.md)                                   | Active    | UX Journey Audit Summary                                                                                                                       |
| [audits/REVIEW.md](audits/REVIEW.md)                                                                             | Reference | Code Review Guidelines                                                                                                                         |

### qa/ — quality system

| Doc                                                                      | Status    | Title                                |
| ------------------------------------------------------------------------ | --------- | ------------------------------------ |
| [qa/assets.md](qa/assets.md)                                             | Reference | QA Asset Inventory                   |
| [qa/audit-boundary.md](qa/audit-boundary.md)                             | Reference | Audit Boundary Cursor                |
| [qa/discovery-workflow.md](qa/discovery-workflow.md)                     | Reference | QA Discovery Workflow                |
| [qa/e2e-suite-map.md](qa/e2e-suite-map.md)                               | Reference | E2E Suite Map                        |
| [qa/findings.md](qa/findings.md)                                         | Active    | QA Findings Registry                 |
| [qa/measurement-sweep-2026-08-31.md](qa/measurement-sweep-2026-08-31.md) | Reference | Route Measurement Sweep — 2026-08-31 |
| [qa/nightly-history.md](qa/nightly-history.md)                           | Reference | Nightly QA History                   |
| [qa/quality-score.md](qa/quality-score.md)                               | Reference | myK9 Quality Score                   |
| [qa/quality-scorecard.md](qa/quality-scorecard.md)                       | Reference | QA Quality Scorecard                 |

### design/ — design specs & handoffs

| Doc                                                                                                                                | Status    | Title                                     |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------- |
| [design/claude_code_handoff/design_handoff_banner/README.md](design/claude_code_handoff/design_handoff_banner/README.md)           | Reference | Banner Style — Design Handoff             |
| [design/claude_code_handoff/design_handoff_field_guide/README.md](design/claude_code_handoff/design_handoff_field_guide/README.md) | Reference | Field Guide Style — Design Handoff        |
| [design/claude_code_handoff/design_handoff_gazette/README.md](design/claude_code_handoff/design_handoff_gazette/README.md)         | Reference | Gazette Style — Design Handoff            |
| [design/claude_code_handoff/design_handoff_magazine/README.md](design/claude_code_handoff/design_handoff_magazine/README.md)       | Reference | Magazine Style — Design Handoff           |
| [design/claude_code_handoff/design_handoff_monogram/README.md](design/claude_code_handoff/design_handoff_monogram/README.md)       | Reference | Monogram Style — Design Handoff           |
| [design/claude_code_handoff/design_handoff_poster/README.md](design/claude_code_handoff/design_handoff_poster/README.md)           | Reference | Poster Style — Design Handoff             |
| [design/specs/PRD.md](design/specs/PRD.md)                                                                                         | Reference | PRD: myK9 Platform                        |
| [design/specs/UX-spec.md](design/specs/UX-spec.md)                                                                                 | Reference | UX Specification: myK9 Platform           |
| [design/specs/crm-ux-inspiration.md](design/specs/crm-ux-inspiration.md)                                                           | Reference | CRM/SaaS UX Inspiration for myK9 Platform |
| [design/specs/premium-website-checklist.md](design/specs/premium-website-checklist.md)                                             | Reference | Premium Website Checklist                 |
| [design/specs/premium-website-how-to.md](design/specs/premium-website-how-to.md)                                                   | Reference | design/specs/premium-website-how-to.md    |

### design_handoff_heritage/

| Doc                                                                                                    | Status    | Title                                                   |
| ------------------------------------------------------------------------------------------------------ | --------- | ------------------------------------------------------- |
| [design_handoff_heritage/Multi-Registry Scoping.md](design_handoff_heritage/Multi-Registry Scoping.md) | Active    | Multi-Registry Support — Scoping Document               |
| [design_handoff_heritage/README.md](design_handoff_heritage/README.md)                                 | Reference | Handoff: Heritage Style — Public Trial Pages (myK9Show) |

### goals/ — launch readiness

| Doc                                                                                            | Status    | Title                                                                            |
| ---------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------- |
| [goals/business-model-assessment.md](goals/business-model-assessment.md)                       | Reference | Business Model Assessment — viability, club-count targets, risks, expense review |
| [goals/fall-2026-launch-readiness-scorecard.md](goals/fall-2026-launch-readiness-scorecard.md) | Active    | Fall 2026 Launch Readiness Scorecard                                             |
| [goals/fall-2026-launch-readiness.md](goals/fall-2026-launch-readiness.md)                     | Active    | Fall 2026 Launch Readiness Goal                                                  |

### handoffs/

| Doc | Status | Title |
| --- | ------ | ----- |

### roles/ — role definitions

| Doc                                                                                                        | Status    | Title                                         |
| ---------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------- |
| [roles/admin.md](roles/admin.md)                                                                           | Reference | Role: Site Admin                              |
| [roles/club-admin.md](roles/club-admin.md)                                                                 | Reference | Role: Club Admin                              |
| [roles/exhibitor.md](roles/exhibitor.md)                                                                   | Reference | Role: Exhibitor                               |
| [roles/judge.md](roles/judge.md)                                                                           | Reference | Role: Judge (stub — deferred for fall 2026)   |
| [roles/secretary.md](roles/secretary.md)                                                                   | Reference | Role: Secretary                               |
| [roles/secretary-responsibility-coverage.md](roles/secretary-responsibility-coverage.md)                   | Active    | Secretary Responsibility Coverage Matrix      |
| [roles/secretary-responsibility-verification-plan.md](roles/secretary-responsibility-verification-plan.md) | Active    | Secretary Responsibility Verification Plan    |
| [roles/judge-responsibility-coverage.md](roles/judge-responsibility-coverage.md)                           | Active    | Judge Responsibility Coverage Matrix          |
| [roles/judge-responsibility-verification-plan.md](roles/judge-responsibility-verification-plan.md)         | Active    | Judge Responsibility Verification Plan        |
| [roles/steward.md](roles/steward.md)                                                                       | Reference | Role: Steward (stub — deferred for fall 2026) |

### testing/ — golden-path checklists

| Doc                                                                                      | Status    | Title                            |
| ---------------------------------------------------------------------------------------- | --------- | -------------------------------- |
| [testing/exhibitor-golden-path-checklist.md](testing/exhibitor-golden-path-checklist.md) | Reference | Exhibitor Golden Path Checklist  |
| [testing/exhibitor-walk-seed.md](testing/exhibitor-walk-seed.md)                         | Reference | Exhibitor Walk — Test Seed State |
| [testing/secretary-golden-path-checklist.md](testing/secretary-golden-path-checklist.md) | Reference | Secretary Golden Path Checklist  |
| [testing/secretary-walk-seed.md](testing/secretary-walk-seed.md)                         | Reference | Secretary Walk — Test Seed State |

### journeys/ — role journeys

| Doc                                            | Status    | Title             |
| ---------------------------------------------- | --------- | ----------------- |
| [journeys/exhibitor.md](journeys/exhibitor.md) | Reference | Exhibitor Journey |
| [journeys/secretary.md](journeys/secretary.md) | Reference | Secretary Journey |

### operations/ — runbooks

| Doc                                                                                                      | Status    | Title                                                                              |
| -------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------- |
| [operations/START-HERE.md](operations/START-HERE.md)                                                     | Reference | START HERE — symptom-first router for operating + troubleshooting issues           |
| [operations/go-live-runbook.md](operations/go-live-runbook.md)                                           | Active    | Go-Live Runbook — the single ordered, gated launch-day document                    |
| [operations/edge-function-drift-audit-2026-07-12.md](operations/edge-function-drift-audit-2026-07-12.md) | Active    | Edge Function Drift Audit — deployed-source recovery and legacy-sender disposition |
| [operations/launch-integrations-deploy.md](operations/launch-integrations-deploy.md)                     | Active    | Launch Integrations Deploy — L1–L6 (auth, wallets, maps, push, calendar, SMS)      |
| [operations/sms-10dlc-registration.md](operations/sms-10dlc-registration.md)                             | Active    | SMS Provider & 10DLC Registration — Twilio choice + A2P campaign filing (L6)       |
| [operations/unit-economics.md](operations/unit-economics.md)                                             | Reference | Unit Economics & Break-Even — net per entry, cost base, break-even volume          |
| [operations/stripe-platform-setup.md](operations/stripe-platform-setup.md)                               | Reference | Stripe Platform Setup — Operator Runbook (Richard)                                 |
| [operations/stripe-treasurer-guide.md](operations/stripe-treasurer-guide.md)                             | Reference | Stripe Treasurer Guide — Club payout onboarding (share with treasurers)            |
| [operations/mock-show-test-sheet.md](operations/mock-show-test-sheet.md)                                 | Reference | Mock Show Test Sheet — one page of tasks for a secretary testing a mock show       |
| [operations/supabase-auth-email.md](operations/supabase-auth-email.md)                                   | Reference | Supabase Auth Email — Resend, Rate Limits & Manual Confirmation                    |
| [operations/scheduled-audits-claude.md](operations/scheduled-audits-claude.md)                           | Reference | Scheduled Audits — Claude Code task prompts paired against the Codex nightly set   |
| [operations/cloud-agent-workflow.md](operations/cloud-agent-workflow.md)                                 | Reference | Cloud Agent Workflow — setup, preflight, branch prefixes and the PR handoff ledger |
| [operations/scheduled-task-walks.md](operations/scheduled-task-walks.md)                                 | Reference | Scheduled Task Walks — secretary, exhibitor + role-intent walk prompts             |

### future/ — parked backlog

| Doc                                                        | Status    | Title                               |
| ---------------------------------------------------------- | --------- | ----------------------------------- |
| [future/club-admin.md](future/club-admin.md)               | Reference | Parked: Club Admin Future Features  |
| [future/exhibitor-premium.md](future/exhibitor-premium.md) | Reference | Shipped: Exhibitor Premium Features |

### research/

| Doc                                                                | Status    | Title                                            |
| ------------------------------------------------------------------ | --------- | ------------------------------------------------ |
| [research/remotion-evaluation.md](research/remotion-evaluation.md) | Reference | Remotion Evaluation for myK9Show Tutorial Videos |

### designs/

| Doc                                                            | Status    | Title                                        |
| -------------------------------------------------------------- | --------- | -------------------------------------------- |
| [designs/claude-inspiration.md](designs/claude-inspiration.md) | Reference | Design System Inspired by Claude (Anthropic) |
