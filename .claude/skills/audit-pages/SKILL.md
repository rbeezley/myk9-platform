---
name: audit-pages
description: 'Use when auditing myK9Show pages for console errors, network errors, or broken UI after a refactor, before a release, or when the "Audit all pages" todo is active. Covers all roles: secretary, exhibitor, admin, judge, club-admin, public.'
---

# Audit Pages for Console and Network Errors

Systematically visit every route in myK9Show, capture errors, fix what's addressable inline, and log the rest as Linear issues (team **MyK9-platform**).

This file is shared by Claude Code and Codex (`.agents/skills/audit-pages` is a symlink to it).

Before starting, read:

- `docs/INTENT.md` for role intent.
- `docs/qa/assets.md` for current QA assets and recommended commands.
- `docs/qa/e2e-suite-map.md` to connect route failures to existing Playwright coverage.
- `docs/qa/findings.md` for the reusable finding template.

## Scoping the Audit

**Full audit** — run all role groups in order. Use before a release or after a broad refactor.

**Partial audit** — if only specific areas changed, audit only the affected role group(s). Example: secretary routes changed → only run the Secretary group. State the scope in the output report.

## Setup

1. Start the dev server if not running: `pnpm dev:show` (localhost:5173)
2. Tools: the harness's in-app browser. In Claude Code: `preview_start` (opens the pane on the dev server), then `navigate`, `read_console_messages`, `read_network_requests`, `read_page`, `resize_window`, `find` / `form_input` / `computer`. In Codex: its browser-control skill's equivalents. `playwright-cli` works in either.
3. Log in as the role you're auditing before walking that role's routes (see credentials below)

**Credentials — canonical accounts only:**

Use these `@myk9t.com` accounts. They replaced the old `e2e-*@test.myk9.com` set on
2026-08-23: `test.myk9.com` has no MX record, so mail to it hard-bounced off a third
party's server. Every account below has a real, deliverable mailbox. Confirmed in
`apps/myk9show/src/test/e2e/helpers/testUsers.ts` (role wrappers use the env-backed
canonical accounts).

| Role       | Email                 | `TEST_USERS` key                                       |
| ---------- | --------------------- | ------------------------------------------------------ |
| Exhibitor  | `exhibitor@myk9t.com` | `DEMO_EXHIBITOR` (protected demo account, seeded dogs) |
| Secretary  | `secretary@myk9t.com` | `SECRETARY`                                            |
| Judge      | `judge@myk9t.com`     | `JUDGE`                                                |
| Club admin | `clubadmin@myk9t.com` | `CLUB_ADMIN`                                           |
| Admin      | `testadmin@myk9t.com` | `SITE_ADMIN`                                           |

Passwords live in `.env.local` (all e2e accounts share one secret), not `.env`; CI reads them from secrets.

**Sign-in flow (SmartSignInPage, one form).** The email field and the password field are on screen together from the start (MYK9-853); there is no Continue step for an email. Log in in this order:

1. Fill the `credential-input` field with the email
2. Fill the `password-input` field with the password
3. Click the `sign-in-button` and wait for navigation off `/sign-in`

`continue-button` appears only when the credential field holds a passcode (it swaps with `sign-in-button`); role accounts never use it.

## Known Noise (do not re-log)

These pre-existing issues fire on every page load and should be **ignored** during audits:

| Error                                                       | Status                                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `Maximum update depth exceeded` (~258 occurrences per load) | Open bug — tracked in Linear (team **MyK9-platform**) "App-Wide Render Loop" |

Add new confirmed-pre-existing errors here as discovered.

## Per-Page Checklist

For each route:

1. Navigate to the URL
2. Read console messages — flag `error` entries (excluding known noise above); note `warning` entries as lower priority
3. Read network requests — flag any 4xx or 5xx responses
4. Read the page (accessibility snapshot) — confirm the page renders (not blank, not error boundary, **and data actually loaded** — a skeleton that never resolves is a bug)
5. Resize the viewport to 375px width — confirm layout doesn't break at mobile
6. Check `docs/qa/e2e-suite-map.md` for the nearest existing spec and note whether this route is covered by `pr-smoke`, `nightly`, `feature-audit`, `manual-debug`, or no spec.

**Fix inline** if the cause is obvious and isolated (wrong column name, missing null check, stale import).

**Log as TODO** if the fix requires investigation, touches multiple files, or is non-trivial:

```
- **Fix [page] [symptom]** — **Problem:** [what's wrong]. **Files:** [paths]. **Solution:** [hints].
```

Also log confirmed durable issues in `docs/qa/findings.md` using the shared template. Use Linear (team **MyK9-platform**) for sprint/task tracking and `docs/qa/findings.md` for reusable QA evidence and proof requirements.

## Route Inventory

The route list is not kept in this skill. Read it where it is kept:

- `apps/myk9show/src/features/admin-help/data/pageDirectory.ts`: every registered page with its roles, status and links. `pageDirectory.test.ts` fails when a route is added without an entry, so it is the current list. Filter it by role to get a role group.
- `docs/user-guides/workflow-source-map.md`: user outcomes mapped to routes, and the routes that are redirects or internal.

Walk each role's entries from `pageDirectory.ts`. An entry with `status` other than `working`, or a redirect, is noted, not audited as a page. Use `docs/qa/e2e-suite-map.md` for the nearest test.

The directory is exhaustive over registered routes, not over the app. Routed pages it lacks (`/account`, `/secretary/register/:showId`, `/secretary/volunteers`, `/judge/stats`, `/admin/onboarding`, `/terms` and others at the time of writing) are found by reading the router: list every `path=` in `apps/myk9show/src/router.tsx` (the root router declares `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/pricing-page`, `/onboarding` and `/at-show` itself) and in `apps/myk9show/src/routes/*Routes.tsx`, subtract the directory's paths, and audit what remains under the role that reaches it. Do not keep a copy of that list here. A route whose element is `<Navigate>` or a `*Redirect` component is a redirect, not a page to audit.

### Signed-out group

Audit this group with no session (a fresh browser profile or after signing out), not by filtering the directory by role. The deliberate anonymous routes are `ANONYMOUS_PUBLIC_ROUTE_POLICY` in `apps/myk9show/src/routes/anonymousAccessBoundary.ts` (show and club discovery, released public results, `/tv/:showId`, sign-in, sign-up, legal and help pages), pinned by `anonymousAccessBoundary.test.ts`; read the list there and do not copy it here. Also visit `/at-show` (it renders the sign-in interface for anonymous visitors by design, so check the show-day entry experience), `/forgot-password`, `/reset-password` and `/pricing-page` from `router.tsx`, which are open to guests. Then open one route from each role group that is not on the anonymous list (for example `/exhibitor/entries`, `/secretary/...`, `/judge/...`, `/admin/dashboard`) and confirm it redirects to `/sign-in` rather than rendering data or an error. Do not pick a route from the anonymous list for this check: those render for guests on purpose.

For parameterised routes (`:id`, `:showId`, `:trialId`, `:classId`), use real IDs from the dev database. Skip if no data exists; note it as "no data to test". If a route you meet is missing from both the directory and the list above, record that as a finding.

## Output Format

After completing each role group, report:

```
Secretary audit — 23 routes (full) | or: (partial — secretary group only)
  Errors:   3 pages with console errors (logged as TODOs)
  Network:  2 pages with 4xx responses (1 fixed inline, 1 logged)
  Skeleton: 1 page with data never loading (logged)
  Mobile:   1 layout break at 375px (logged)
  Clean:    16
```

Log all new TODOs as Linear issues (team **MyK9-platform**), tagged so they group under the audit run — e.g. include `Page Audit Findings — YYYY-MM-DD` in the issue title or a shared label.

For each confirmed issue, append a finding to `docs/qa/findings.md` with:

- `Detected by: audit-pages`
- `Suite category:` from `docs/qa/e2e-suite-map.md`, or `none`
- `Proof required:` exact route replay, Playwright spec, or manual browser step needed before closing

## Rules

- Work one role group at a time; commit TODO additions before switching roles
- Do NOT fix bugs on hidden/parked features — log them and move on
- Do NOT wander into unrelated refactors; this is observation only
- A page showing "permission denied" for the wrong role is not a bug — skip it
- Console warnings are lower priority than errors; note but don't block on them
- If known noise (render loop etc.) is the _only_ error on a page, mark it clean
