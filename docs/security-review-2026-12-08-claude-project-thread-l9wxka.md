# Security Audit — 2026-12-08

**Mode:** Diff Review (branch: `claude/project-thread-l9wxka`, MYK9-2886 undo a person merge)
**Checklist version:** references/checklist.md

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

### [LOW] SA-001: Undo runs while the merge switch is off

**Category:** RBAC & Privilege Escalation
**Location:** `supabase/migrations/20261208231900_myk9_2886_person_merge_undo.sql` (`person_merge_undo`)
**Evidence:** `person_merge_undo` does not read `platform_settings.person_merge_enabled`.
**Risk:** None beyond a site admin's own reach. A site admin with a fresh step-up can undo an
existing merge while merging is switched off. That is deliberate: a bad merge must always be
reversible. Undo only replays rows that are unchanged since the merge.
**Fix:** None. Recorded in the plan as a technical call.
**Auto-fixable:** No

## What was checked

- `person_merge_undo` is `SECURITY DEFINER` with `search_path ''`. EXECUTE is revoked from
  PUBLIC, anon and authenticated and granted to service_role only (asserted in
  `supabase/tests/myk9_2886_person_merge_undo_test.sql`). The function re-checks that the actor
  is a live, active site admin, whatever the edge function did.
- `admin-merge-people` (`action: 'undo'`) runs the same caller lookup, `applyActiveRoleValidity`
  site-admin check and `stepUpRefusal` before the undo branch. The undo branch adds no
  unauthenticated path. Inputs are a UUID and a 1–1000 character reason.
- Dynamic SQL in the replay takes table and column names from `person_merge_moves`. Only the
  merge and undo functions (service role) write that table, and RLS gives clients read-only
  access for site admins. Names go through `format('%I')`, and values are bound with `USING`.
- The ban on the other sign-in is lifted only while it still holds the merge's far-future ban.
  A ban an admin set later stays.
- `trg_block_restore_of_merged_person` refuses to clear `deleted_at` on a record that still has
  `merged_into_id`. The ordinary `restore_person` path therefore cannot bring back a merged
  record that points at another person. Undo clears both in one statement.
- Client: `useLiveMergeOf` reads `person_merges` under its existing site-admin RLS policy. The
  "Undo merge…" action is offered only to site admins.

## Categories Checked

| Category                    | Files Examined | Findings | Skipped                       |
| --------------------------- | -------------- | -------- | ----------------------------- |
| RLS Policy Integrity        | 1              | 0        | —                             |
| Edge Function Auth          | 2              | 0        | —                             |
| RBAC & Privilege Escalation | 2              | 1        | —                             |
| Client Auth Patterns        | 3              | 0        | —                             |
| Data Exposure               | 4              | 0        | —                             |
| Payment Security            | 0              | 0        | No Stripe or payment changes  |
| Input Validation            | 3              | 0        | —                             |

## Previous Audit Comparison

The phase 3 review on this branch had one LOW finding: a site admin can flip the merge switch.
It is unchanged. SA-001 above is new.
