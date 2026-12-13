# Security audit — 2026-12-11

**Mode** — Repository-wide static screening with targeted manual review of client diagnostics on main at `331fac49ac`. Checklist revision `04be609371`.

## Summary

| Severity | Count |
| -------- | ----: |
| Critical |     0 |
| High     |     1 |
| Medium   |     2 |
| Low      |     0 |
| Total    |     3 |

Start with startup analytics. Every initial page view goes through this code, including authentication callbacks. The other two paths require errors. External delivery depends on runtime configuration. No production data was accessed or incident established.

## Findings

### SA-001 · High · [MYK9-2949](https://linear.app/myk9-platform/issue/MYK9-2949/keep-sign-in-and-recovery-urls-out-of-page-view-logs-and-analytics)

**Keep sign-in and recovery URLs out of page-view logs and analytics**

Category — Data exposure. Auto-fixable — No. Verify retention and diagnostic behavior across transports.

The startup page view can retain authentication link data even on a successful visit. In apps/myk9show/src/main.tsx:21 the MonitoringService singleton loads before React runs the callback. services/MonitoringService.ts:443–524,754 records location.href and referrer, passes page properties to logger.logUserAction and sends metric properties to any configured analytics integrations. Other events also inherit the full URL. supabase/functions/send-auth-email/actionUrl.ts:24 adds token_hash to the callback. services/LoggingService.ts:216–235,287–296,396–419,447–453 persists INFO metadata in myk9show_logs in production. The outer remote URL filter does not sanitize the entries.

This creates unnecessary copies of sensitive links on shared devices. Token validity after use and external collection were not assessed.

**Acceptance criteria**

- Use a safe route name or template before creating metrics and local log properties. Omit raw referrers, query strings, fragments and nested redirects. Ensure caller properties cannot restore them.
- Remove previously retained sensitive browser logs without clearing offline show data.
- Test startup, navigation and ordinary events with synthetic callback values, production logging and mocked analytics. Assert the serialized payloads and local storage contain no markers. Keep page counts and callback behavior intact.

### SA-002 · Medium · [MYK9-2950](https://linear.app/myk9-platform/issue/MYK9-2950/remove-raw-page-and-request-urls-from-browser-error-reports)

**Remove raw page and request URLs from browser error reports**

Category — Data exposure. Auto-fixable — No. Verify retention and diagnostic behavior across transports.

In apps/myk9show/src/App.tsx:182–183,212 the app installs both handlers. services/error/GlobalErrorHandler.ts:115,151,178,200–268 captures location.href and failed request URLs, then forwards the details to LoggingService. services/LoggingService.ts:181–194,216–235,396–419 serializes entries with metadata intact. safeLogUrl only handles the outer remote URL. components/common/ErrorBoundary.tsx:64–89 independently saves the last ten reports with raw href to errorBoundaryLogs.

A render or network failure while sensitive URL data is present can leave it in browser diagnostics. Remote logging is conditional. Sentry filtering does not cover either storage write.

**Acceptance criteria**

- Apply the same safe URL handling to page and request fields before recording errors, including relative URLs and nested fields. Keep status, method, error ID and useful route context.
- Scrub or retire existing affected records, preserving offline user data.
- Test a render failure, rejected fetch and non-OK response with synthetic query and fragment values. Verify both storage keys and mocked remote payloads exclude those values.

### SA-003 · Medium · [MYK9-2951](https://linear.app/myk9-platform/issue/MYK9-2951/omit-invitee-email-addresses-from-admin-invitation-failure-logs)

**Omit invitee email addresses from admin invitation failure logs**

Category — Data exposure. Auto-fixable — No. Verify retention and diagnostic behavior across transports.

In apps/myk9show/src/components/admin/users/CreateUserDialog.tsx:165–195 both a failed invocation and a refused delivery reach logger.error with validatedData.email. The dialog is mounted by pages/admin/UserManagementPage.tsx:460. services/LoggingService.ts:216–235,287–296,396–419 writes that metadata to myk9show_logs (up to 1,000 entries) and can forward it to a configured production endpoint. A failed delivery leaves a person's contact address in the operator’s browser diagnostics.

**Acceptance criteria**

- Remove the address from diagnostics. Keep a non-sensitive outcome code and the existing operator guidance.
- Cover invocation failure and refusal with a synthetic email. Verify the address is absent from serialized logs including exception text and stack, and the operator still sees the correct recovery action.

## Coverage

Counts represent files matching screening terms. Categories overlap. Zero additional findings does not establish coverage of every control.

| Category                     | Screening and selected checks                                                                            | Findings |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- | -------: |
| Row-level security           | 238 policy or RLS matches among 908 SQL migrations                                                       |        0 |
| Edge function authentication | 55 entry points across both function trees had auth or verification references                           |        0 |
| Role and permission checks   | 649 migrations mentioning role tables, admin checks or definer functions                                 |        0 |
| Client authentication        | 51 files referencing route guards, auth hooks or permissions. Traced callback handling                   |        0 |
| Data exposure                | 378 files referencing logging, location or local storage. Traced browser diagnostics                     |        3 |
| Payment security             | 16 Stripe-related entry points. Sampled webhook verification, customer lookup and checkout pricing       |        0 |
| Input validation             | 103 files referencing HTML rendering, uploads, search parameters or Zod. Checked legal page sanitization |        0 |

The SQL and edge scans were pattern inventories. Effective grants, every authorization branch, live configuration, dependency history and runtime security were outside this review.

## Verification and previous audit

All 99 existing tests passed across LoggingService, MonitoringService, GlobalErrorHandler.logLoop, ErrorBoundary and CreateUserDialog. The LoggingService callback test at lines 542–554 checks the outer URL. It does not establish that nested entries are clean.

All three findings are new relative to the October 31 report. Its sole finding, MYK9-1588, is Done in Linear. The corresponding migration calls `require_recent_reauth()` at line 107. Deployment was not checked.
