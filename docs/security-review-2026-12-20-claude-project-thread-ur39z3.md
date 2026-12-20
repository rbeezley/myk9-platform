# Security Audit — 2026-12-20

**Mode:** Diff Review (branch: `claude/project-thread-ur39z3`, MYK9-3244)
**Checklist version:** references/checklist.md @ 23e18bb4

Scope: `supabase/migrations/20261220014700_myk9_3244_replication_class_bundle.sql`, its behavioral test, the test-runner registration, and a contract test. The skill's inline context commands did not run in this session (folder not trusted), so the changed-file list was taken from `git diff --name-only origin/main...HEAD` by hand.

## Summary

| Severity  | Count |
| --------- | ----- |
| CRITICAL  | 0     |
| HIGH      | 0     |
| MEDIUM    | 0     |
| LOW       | 1     |
| **Total** | **1** |

Auto-fixable: 0 of 1 findings

## Findings

### [LOW] SA-001: one call can ask for a large read

**Category:** RBAC & Privilege Escalation (resource use)
**Location:** `replication_class_bundle`, rows mode
**Evidence:** rows mode reads every trial and class the caller can see, plus lookups, in one statement. `p_max_rows` is clamped to 1..5000 and checked with a count before any row is built, so the answer is bounded; the statement timeout for `authenticated` still applies.
**Risk:** none beyond what the same user can already do with the per-table PostgREST reads it replaces. Noted only because it is one statement instead of several.
**Fix:** none needed. Keep the clamp.
**Auto-fixable:** No

## What was checked (no finding)

- **SECURITY INVOKER, `SET search_path = ''`, STABLE.** Every read runs under the caller's RLS and column grants; no definer escalation. Pinned by test A1, and test M1 proves a definer variant would leak class 302 to an outsider while the real function does not.
- **Column grants on prod (read-only check, 2026-12-20).** `authenticated` lacks SELECT on `classes.num_hides`, `classes.results_verified_fingerprint`, `judge_assignments.fee` and `judge_assignments.notes`. The function selects none of them: classes come from an explicit column list (pinned to `CLASS_AUTHENTICATED_COLUMNS` by `classBundleColumns.test.ts`), judge assignments only `id, person_id, status` (filter on `class_id`, granted). `trials`, the three visibility tables, `sport_class_rules` and `sport_templates` have full SELECT for `authenticated`, so `to_jsonb(t)` on trials returns only what a PostgREST `select=*` returns. All eight tables have RLS enabled and forced.
- **Judge names and official hide counts** come from `get_shows_judges` and `get_shows_class_hide_counts`, called exactly as the client calls them, with their own per-show checks.
- **Grants.** `REVOKE ALL ... FROM PUBLIC, anon`; `GRANT EXECUTE ... TO authenticated, service_role`. Test R2 proves anon gets 42501.
- **Inputs.** Exclusion arrays only narrow the result; mode is checked (22023 on unknown); no dynamic SQL.
- **Parity.** Tests P1 (secretary, outsider, judge, exhibitor) and X1 compare every row, column and lookup with the per-table reads under the same caller; a REST parity script against the local stack found 0 differences.
- No tables, policies or edge functions changed. No client `.ts` source in this diff beyond a test.

## Categories Checked

| Category                    | Files Examined | Findings | Skipped    |
| --------------------------- | -------------- | -------- | ---------- |
| RLS Policy Integrity        | 2              | 0        | —          |
| Edge Function Auth          | 0              | 0        | No changes |
| RBAC & Privilege Escalation | 2              | 1 (LOW)  | —          |
| Client Auth Patterns        | 0              | 0        | No changes |
| Data Exposure               | 3              | 0        | —          |
| Payment Security            | 0              | 0        | No changes |
| Input Validation            | 2              | 0        | —          |

## Previous Audit Comparison

Diff review of a new function; no earlier review of it exists.
