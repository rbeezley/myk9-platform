# Security Audit — 2026-12-08

**Mode:** Diff Review (branch: `claude/project-thread-lic0fb`, MYK9-1955 / MYK9-1954)
**Checklist version:** references/checklist.md @ 70039ca5

The skill's inline context commands did not run in this cloud session (folder not trusted); the changed-file list was taken with `git diff --name-only origin/main...HEAD` instead.

## Summary

| Severity  | Count |
| --------- | ----- |
| CRITICAL  | 0     |
| HIGH      | 0     |
| MEDIUM    | 0     |
| LOW       | 0     |
| **Total** | **0** |

Auto-fixable: 0 of 0 findings

## Findings

None. What was checked, with evidence:

- **Order of checks unchanged** (`stripe-connect-onboard/index.ts`): JWT (`auth.getUser`) → body parse → `is_club_admin` evaluated as the caller → step-up password check → only then the club read and any Stripe call. A stranger or a site admin who is not the club's admin is refused before the new code runs.
- **New input `has_ein`** (`onboardRequest.ts`): strictly `true`/`false`/absent, anything else is a 400. It only chooses the pre-filled entity type, which the treasurer confirms and can change on Stripe's pages; it grants nothing.
- **Club read for pre-fill** uses the service client, but only for the `club_id` the caller was just authorized for, and only `name, website`. A failed read sends no pre-fill; it never widens access.
- **Secret key**: sent only in the `Authorization` header of a fetch to the hard-coded `https://api.stripe.com/v2/core/accounts`. Never logged or returned.
- **Error text** (`createClubAccount.ts`): `StripeV2Error` carries the HTTP status in its message and Stripe's code on a field; the caller logs status and code only, and the client still gets one of the three safe codes from `classifyOnboardError` (tests pin a capability refusal to `onboarding_failed`).
- **Website pre-fill** (`normalizeClubWebsite`): only http(s) with a dotted host and no embedded credentials is sent; anything else is dropped. A `url_invalid` refusal retries once without it.
- **PII**: the signed-in treasurer's own email goes to Stripe as the account's contact email (Stripe requires one for a recipient account, and the treasurer enters it there anyway). No date of birth, address or SSN is collected in the app.
- **Payment security**: capabilities requested are `stripe_transfers` only; responsibilities are `application` for losses and fees (owner decision on MYK9-1955, never `stripe`). No amounts or prices come from the client. The payout job and webhook are untouched.
- **Client** (`ConnectBankChecklist.tsx`, `useClubStripeAccount.ts`): no Stripe import, no secrets, no `dangerouslySetInnerHTML`; it only adds `has_ein` to the existing edge-function call.

## Categories Checked

| Category                    | Files Examined | Findings | Skipped                  |
| --------------------------- | -------------- | -------- | ------------------------ |
| RLS Policy Integrity        | 0              | 0        | No migration changes     |
| Edge Function Auth          | 6              | 0        | —                        |
| RBAC & Privilege Escalation | 1              | 0        | —                        |
| Client Auth Patterns        | 0              | 0        | No auth or route changes |
| Data Exposure               | 8              | 0        | —                        |
| Payment Security            | 6              | 0        | —                        |
| Input Validation            | 8              | 0        | —                        |

## Previous Audit Comparison

Diff review of new code only; no earlier review of this branch.
