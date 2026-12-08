# Security Audit — 2026-12-08

**Mode:** Diff Review (branch: `claude/project-thread-l9wxka`, MYK9-2885 merge two records for the same person, phase 3)
**Checklist version:** references/checklist.md @ af0968122

Files reviewed: `supabase/migrations/20261208204300_myk9_2885_person_merge_run.sql`,
`supabase/functions/admin-merge-people/{index,mergePeopleHandler,mergeEmail}.ts`,
`apps/myk9show/src/features/personMerge/{useRunMerge.ts,MergePersonSheet.tsx}`, and what they
call: `private.person_merge_blocks` / `person_merge_sign_ins` / `person_merge_column_map`
(20261208171900, 20261208183300), `_shared/http/handler.ts`, `_shared/stepUpReauth.ts`,
`_shared/roleValidity.ts`, `features/step-up/stepUpFetch.ts`.

The skill's inline context commands (current branch, changed files) did not run in this
session, because the folder is not trusted for skill shell commands. The changed-file list
was taken by hand from `git status` instead.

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

### [LOW] SA-001: a site admin can turn merging on before phases 4 and 5

**Category:** RBAC & Privilege Escalation
**Location:** `20261208204300_myk9_2885_person_merge_run.sql` (`platform_settings.person_merge_enabled`)
**Evidence:** `platform_settings` lets a site admin UPDATE the row (policy `platform_settings_update`,
trigger `guard_platform_settings_write`), so the new column is writable by any site admin
through PostgREST, not only by the phase 5 migration.
**Risk:** A site admin could run merges before undo exists. Only site admins, who can already
run every admin action, can do it, and every merge is logged move by move for phase 4's undo.
**Fix:** None needed for now. Phase 5 turns it on by migration. Revisit only if
`platform_settings` gains a client UI that lists every column.
**Auto-fixable:** No

---

## Checked and clean

- **The merge function** (`public.person_merge_run`, SECURITY DEFINER, `search_path ''`):
  EXECUTE is revoked from PUBLIC, anon and authenticated and granted to service_role only.
  It takes the actor as a parameter, which only the edge function supplies, from the verified
  JWT's person. It still checks that the actor is a live site admin with an active, unexpired
  grant. Dynamic SQL names only tables and columns from `private.person_merge_column_map` and
  the catalog, never caller input; the reason is bound as data. Both people rows are locked
  before the blocks are checked again in the same transaction.
- **`private.person_merge_pk`**: EXECUTE is revoked from PUBLIC, anon and authenticated.
- **The edge function**: `handle({ auth: 'jwt' })` verifies the token with `auth.getUser`. The
  role comes from `user_roles` through `applyActiveRoleValidity`, not from JWT claims. The step-up
  check comes after the role check and before any write, and it is pinned by
  `stepUpReauthParity.test.ts` and `roleValidityCoverage.test.ts`. CORS is limited to
  `MYK9SHOW_ORIGINS`. The service key is never returned. A failed RPC logs only its SQLSTATE,
  and the 500 text leaks nothing.
- **The other sign-in**: it is banned (`banned_until`) and its `auth.sessions` are deleted
  inside the merge transaction, so no half state is left where both sign-ins reach one record.
  `postgres` holds DELETE on `auth.sessions` and UPDATE on `auth.users` in production (checked
  read-only on 2026-12-08), and it has BYPASSRLS for the forced-RLS audit tables.
- **The email**: the one interpolated value (the sign-in email) is HTML-escaped. Recipients are
  only the addresses the two records already held.
- **The client**: the sheet trims the reason and caps it at 1000 characters, and the server
  checks it again. Errors shown to the user are the edge function's own refusal text or a
  generic message. No `dangerouslySetInnerHTML` is used.
- **Account takeover path** (inherent to the feature, plan D1/D5): a wrong pair could hand one
  person's roles and dogs to another person's sign-in. This is limited to site admins with a
  fresh password. When both records sign in, the reason must say where the person asked. Both
  addresses are emailed, and the move log allows undo (phase 4).

## Categories Checked

| Category                    | Files Examined | Findings | Skipped                                       |
| --------------------------- | -------------- | -------- | --------------------------------------------- |
| RLS Policy Integrity        | 3              | 0        | —                                             |
| Edge Function Auth          | 6              | 0        | —                                             |
| RBAC & Privilege Escalation | 4              | 1        | —                                             |
| Client Auth Patterns        | 0              | 0        | No changes (no route or auth context changes) |
| Data Exposure               | 4              | 0        | —                                             |
| Payment Security            | 0              | 0        | No changes (no Stripe code; no money moves)   |
| Input Validation            | 4              | 0        | —                                             |

## Previous Audit Comparison

This is the first review of this feature's merge step. The phase 1 and 2 reviews raised no
findings that are still open.
