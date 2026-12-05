# Security Audit — 2026-12-05

**Mode:** Diff Review (branch: `claude/project-thread-8rc6ak`, MYK9-2632)
**Checklist version:** references/checklist.md @ 49bb9c36

## Summary

| Severity  | Count |
| --------- | ----- |
| CRITICAL  | 0     |
| HIGH      | 0     |
| MEDIUM    | 0     |
| LOW       | 1     |
| **Total** | **1** |

Auto-fixable: 0 of 1 findings

The change narrows three money checks (the payment RPC predicate, the payment-status trigger and the enrollment money-column trigger) that asked "is this person a secretary anywhere?" to "a club-wide secretary of this show's club" (`public.is_show_operator`), makes `is_show_office_manager` an alias of `can_manage_show`, and swaps `show_payments_select`'s per-row call for the same set computed once.

## Findings

### [LOW] SA-001: the set form of "staff on this show" is a second copy of the rule

**Category:** 3. RBAC & Privilege Escalation
**Location:** `public.entry_enrollment_select_show_ids()` (20261128235700), now also read by `show_payments_select`
**Evidence:** the function restates `is_site_admin() OR is_show_club_admin(s.id) OR is_trial_secretary(s.club_id)` as a `UNION` over the caller's `user_roles` rows, for speed. `can_manage_show` is the one scalar rule.
**Risk:** none today; the two answer the same set (checked arm by arm in 20261128235700, and the MYK9-2632 SQL test reads the ledger through the policy as staff and as another club's secretary). A future edit to one and not the other would let them drift.
**Fix:** none in this PR. Rule 3's guard (plan Testing section) should pin the two together if a later phase edits either.
**Auto-fixable:** No

## Categories Checked

- **1. RLS Policy Integrity.** `show_payments_select` keeps `TO authenticated`, the site-admin arm and the same admitted set; a NULL `show_id` is admitted by neither form. No new table.
- **3. RBAC & Privilege Escalation.** Every new or changed predicate is `SECURITY DEFINER`, `search_path = ''` (the trigger keeps its `public, pg_temp` and qualifies the new call), reads `auth.uid()` through the existing helpers, and honours `is_active` and `expires_at`. Nothing widens: `is_show_office_manager` gives the same answer as before (its body equalled `can_manage_show`'s); `can_record_show_payment` and the payment-status trigger only narrow. `private.can_administer_club` is unchanged by owner decision. Moving a form to another show (a `show_id` change, status change or not) needs the operator right on both shows; code with no signed-in caller (migrations, seeds) is exempt, and an anonymous request has no UPDATE path on enrollments. The money-column guard keeps its postgres-session, service_role and site-admin bypasses (verified as an `authenticator` session locally: another club's secretary is refused, the show's secretary is admitted). Grants: `is_show_operator` EXECUTE to authenticated and service_role only; the two replaced public functions restate their live ACLs.
- **5. Data Exposure.** The trigger's refusal is a plain sentence with code 42501 and HINT `payment_status_not_allowed`; no table or column names.
- **7. Input Validation.** No new inputs; the client change is a predicate over the signed-in user's own role scopes.
- **2, 4, 6.** No edge function, route guard or Stripe file changed.
