import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * TWO files, on purpose.
 *
 * `20260722160000` still owns the SHAPE — the columns, the CHECK constraint and
 * the audit index — and nothing has superseded those. It no longer owns the
 * BEHAVIOUR: MYK9-632 replaced `set_entry_refund_decision` and the reinstate
 * trigger in `20260917214300`, and MYK9-2099 replaced both again in
 * `20261117152900`, MYK9-2249 added the reason and last replaced the trigger
 * (`20261120223700`), and MYK9-2736 widened the RPC's status arm in `20261205062700` (the
 * RPC's latest definition), and a source test that keeps reading the older
 * file certifies a guard that is not what ships. It also stays green while it
 * does so, which is the worst version of that mistake (LESSONS
 * replace-function-latest).
 */
const migrationsDir = resolve(__dirname, '../../../../../supabase/migrations');
const shape = readFileSync(
  resolve(migrationsDir, '20260722160000_add_pull_refund_decisions.sql'),
  'utf8'
);
const behaviour = readFileSync(
  resolve(migrationsDir, '20261205062700_myk9_2736_desk_refund_one_class.sql'),
  'utf8'
);

// MYK9-2249 added the reasoned three-argument RPC; MYK9-2293 dropped the two-argument one, so the
// grants that ship are the three-argument version's.
const reasoned = readFileSync(
  resolve(migrationsDir, '20261120223700_myk9_2249_refund_denied_email.sql'),
  'utf8'
);
// The reinstate trigger was last replaced by MYK9-2249; MYK9-2736 replaced only the RPC, so the
// trigger's assertions read the 2249 file, not `behaviour`.
const trigger = reasoned;
const twoArgDrop = readFileSync(
  resolve(migrationsDir, '20261121193700_myk9_2293_drop_two_arg_refund_decision.sql'),
  'utf8'
);

describe('pull refund decision persistence', () => {
  it('stores a constrained decision and its audit metadata on entries', () => {
    expect(shape).toContain('refund_decision');
    expect(shape).toContain("CHECK (refund_decision IN ('denied'))");
    expect(shape).toContain('refund_decided_at');
    expect(shape).toContain('refund_decided_by');
  });

  // MYK9-2736 (owner, 2026-12-04): a removed class paid at the desk may record "No refund" too, so
  // the arm no longer requires an online payment.
  it('allows only show officials to deny an unresolved paid removal, card or desk', () => {
    expect(behaviour).toContain('public.is_site_admin()');
    expect(behaviour).toContain('public.is_show_secretary(v_show_id)');
    expect(behaviour).toContain('v_club_id IS NOT NULL AND public.is_club_admin(v_club_id)');
    expect(behaviour).not.toContain("COALESCE(v_payment_method, '') <> 'online'");
    expect(behaviour).toContain("COALESCE(v_payment_status, '') <> 'paid'");
    expect(behaviour).toContain('FOR UPDATE OF e');
  });

  // MYK9-2099: the status arm admits a pull, a withdrawal (with or without a
  // reason code, so a secretary removal too) and a no-show: the same rows
  // `refundToDecideRemoval` offers the Deny control for. It COALESCEs, because
  // with a NULL entry_status the NOT IN is NULL and the guard would fall through.
  it('admits pulls, withdrawals, removals and no-shows', () => {
    expect(behaviour).toContain(
      "COALESCE(v_entry_status, '') NOT IN ('scratched', 'withdrawn', 'absent')"
    );
    expect(behaviour).toContain(
      "RAISE EXCEPTION 'entry % is not an unresolved paid pull, withdrawal, removal or no-show'"
    );
    expect(behaviour).toContain('COALESCE(v_refund_amount, 0) > 0');
    // The superseded coded-withdrawal-only arm must not survive in the shipped file.
    expect(behaviour).not.toContain('v_withdrawal_reason_code');
  });

  it('exposes only the guarded RPC to authenticated users', () => {
    expect(reasoned).toContain(
      'REVOKE EXECUTE ON FUNCTION public.set_entry_refund_decision(uuid, text, text) FROM PUBLIC, anon'
    );
    expect(reasoned).toContain(
      'GRANT EXECUTE ON FUNCTION public.set_entry_refund_decision(uuid, text, text)'
    );
    expect(twoArgDrop).toContain(
      'DROP FUNCTION IF EXISTS public.set_entry_refund_decision(uuid, text);'
    );
    // The INSERT arm of the column guard is unchanged and still lives with the
    // trigger's original CREATE.
    expect(shape).toContain('BEFORE INSERT ON public.entries');
    expect(trigger).toContain("IF TG_OP = 'INSERT'");
  });

  // MYK9-632 widened this to withdrawals and MYK9-2099 to no-shows. Behaviour
  // pinned in supabase/tests/withdraw_or_pull_own_entry_test.sql and
  // myk9_2099_refund_decision_removed_absent_test.sql; this only checks the
  // shipped file is the one that says it.
  it('clears a saved denial when any decided removal is reinstated', () => {
    expect(trigger).toContain("old.entry_status IN ('scratched', 'withdrawn', 'absent')");
    expect(trigger).toContain('new.entry_status IS DISTINCT FROM old.entry_status');
    expect(trigger).toContain('new.refund_decision := NULL');
    expect(trigger).toContain('new.refund_decided_at := NULL');
    expect(trigger).toContain('new.refund_decided_by := NULL');
    // The narrow condition must not survive in the shipped file.
    expect(trigger).not.toContain("new.entry_status IS DISTINCT FROM 'scratched'");
  });

  it('adds constraints idempotently and indexes the audit foreign key', () => {
    expect(shape).toContain("WHERE conname = 'entries_refund_decision_check'");
    expect(shape).toContain('entries_refund_decided_by_idx');
    expect(shape).toContain('WHERE refund_decided_by IS NOT NULL');
  });
});
