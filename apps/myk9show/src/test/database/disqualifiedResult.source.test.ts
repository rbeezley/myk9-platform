import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { latestDefinitions, latestViewDefinition, migrationsDir } from './migrationTextScanners';

// MYK9-1011: a stored Disqualified result. The CHECK constraint is the gate every
// score write passes through, and every server rule that treats 'excused' as
// "accounted for, not qualifying" must treat 'disqualified' the same way. These
// are static SQL contracts over the migration text; the behavioral counterpart
// (supabase/tests/myk9_1011_disqualified_result_test.sql) only runs in CI.

const ORIGINAL_VALUES = ['pending', 'qualified', 'nq', 'absent', 'excused', 'withdrawn'];

function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter(name => name.endsWith('.sql'))
    .sort();
}

function read(file: string): string {
  return readFileSync(resolve(migrationsDir, file), 'utf8');
}

/** The quoted values of the first `result_status IN ( … )` list at/after `from`. */
function resultStatusValues(sql: string, from = 0): string[] {
  const match = /result_status\s+IN\s*\(([^)]*)\)/i.exec(sql.slice(from));
  if (!match) throw new Error('no result_status IN (...) list found');
  return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

describe('entries.result_status CHECK constraint (MYK9-1011)', () => {
  const adders = migrationFiles().filter(file =>
    read(file).includes('ADD CONSTRAINT entries_result_status_check')
  );
  const latest = adders.at(-1)!;
  const sql = read(latest);
  const values = resultStatusValues(sql, sql.indexOf('ADD CONSTRAINT entries_result_status_check'));

  it('is last redefined by the DQ migration', () => {
    expect(latest).toBe('20261011003700_myk9_1011_disqualified_result.sql');
  });

  it('permits exactly the original values plus disqualified', () => {
    expect([...values].sort()).toEqual([...ORIGINAL_VALUES, 'disqualified'].sort());
  });

  it('parser control: the original inline constraint (003) is read as the old list', () => {
    // Without this a parser that returned the new list for every input would pass.
    const original = read('003_entries_and_scoring.sql');
    const at = original.indexOf('result_status TEXT DEFAULT');
    expect(resultStatusValues(original, at).sort()).toEqual([...ORIGINAL_VALUES].sort());
    expect(resultStatusValues(original, at)).not.toContain('disqualified');
  });

  it('drops the old CHECK by definition, not by an assumed auto-generated name', () => {
    expect(sql).toContain("pg_get_constraintdef(c.oid) ILIKE '%result_status%'");
    expect(sql).toContain("c.conrelid = 'public.entries'::regclass");
    expect(sql).toContain("c.contype = 'c'");
    expect(sql.indexOf('DROP CONSTRAINT')).toBeLessThan(sql.indexOf('ADD CONSTRAINT'));
  });

  it('leaves manual_results (historical external results) on its own CHECK', () => {
    expect(sql).not.toMatch(/ALTER TABLE public\.manual_results/);
  });
});

/** private.entry_is_accounted (MYK9-2770): private.* is invisible to latestDefinitions(). */
function accountedHelper(): string {
  const sql = read('20261205222700_myk9_2770_withdrawn_result_settles.sql');
  const start = sql.indexOf('CREATE OR REPLACE FUNCTION private.entry_is_accounted');
  expect(start).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf('$$;', start));
}

describe('server rules that treat excused as accounted-for also cover disqualified', () => {
  const definitions = latestDefinitions();

  it('refresh_class_scoring_state counts a DQ as accounted for', () => {
    const fn = definitions.get('refresh_class_scoring_state')!;
    // Redefined by MYK9-1230 (manual classes are placed), then MYK9-2770, which reads the one SQL
    // statement of "accounted for" (private.entry_is_accounted, whose set names disqualified).
    // MYK9-3341 writes that helper's body inline here, so it is not called once per row.
    expect(fn.file).toBe('20261230063700_myk9_3748_waitlisted_not_expected.sql');
    expect(fn.body).toMatch(
      /lower\(btrim\(coalesce\(result_status, ''\)\)\)\s+IN \('absent', 'excused', 'disqualified', 'withdrawn'\)/
    );
    expect(accountedHelper()).toContain("IN ('absent', 'excused', 'disqualified', 'withdrawn')");
  });

  it('refresh_class_scoring_state keeps its definer settings and non-deleted scope', () => {
    const fn = definitions.get('refresh_class_scoring_state')!;
    expect(fn.body).toContain('SECURITY DEFINER');
    expect(fn.body).toContain("SET search_path = ''");
    expect(fn.body).toMatch(/WHERE class_id = p_class_id\s+AND deleted_at IS NULL/);
  });

  it('handle_entry_scoring_state_change does not reopen a class for a DQ', () => {
    const fn = definitions.get('handle_entry_scoring_state_change')!;
    expect(fn.file).toBe('20261230063700_myk9_3748_waitlisted_not_expected.sql');
    // Reopens only on accounted -> owed a run, by the shared rule (MYK9-2770).
    expect(fn.body).toContain('AND private.entry_is_accounted(OLD.is_scored, OLD.result_status)');
    expect(fn.body).toContain(
      'AND NOT private.entry_is_accounted(NEW.is_scored, NEW.result_status) THEN'
    );
  });

  // The waiting-queue rule (entry_queue_places_for_classes, MYK9-1578) reads
  // private.run_order_line_state since MYK9-2631. A DQ's place in line is pinned
  // behaviourally, not by migration text: the `dq` row of
  // supabase/tests/myk9_2631_run_order_sql_readers_test.sql, run in CI. The
  // exhibitor's RPC must keep delegating to that one rule.
  it('get_my_entry_queue_places reads the shared queue rule', () => {
    const fn = definitions.get('get_my_entry_queue_places')!;
    expect(fn.body).toContain('public.entry_queue_places_for_classes(');
  });

  it('get_own_entitlement_context counts a DQ as a scored result', () => {
    const fn = definitions.get('get_own_entitlement_context')!;
    // Re-created by MYK9-3438 (judge scope only); the DQ list is unchanged.
    expect(fn.file).toBe('20261223204300_myk9_3438_judge_assignment_same_show.sql');
    expect(fn.body).toContain(
      "e.result_status IN ('qualified', 'nq', 'absent', 'excused', 'disqualified', 'withdrawn')"
    );
  });

  it('a DQ never gets a placement: the ranker admits only qualified results', () => {
    const ranker = definitions.get('recalculate_class_placements')!;
    expect(ranker.body).toContain("e2.result_status = 'qualified'");
    expect(ranker.body).not.toContain('disqualified');
    // Not re-created by the DQ migration; the latest definition is the MYK9-3790
    // held ribbon (after MYK9-2005's time check), which keeps the qualified-only filter.
    expect(ranker.file).toBe('20261230073700_myk9_3790_hold_ribbon_of_pulled_dog.sql');
  });

  it('a DQ blocks dog deletion like any other recorded result', () => {
    // private.* functions are invisible to latestDefinitions(), so read the file.
    const sql = read('20260926174500_myk9_822_blocking_entries_rpc.sql');
    const start = sql.indexOf('CREATE OR REPLACE FUNCTION private.count_dog_blocking_entries');
    expect(start).toBeGreaterThan(-1);
    expect(sql.slice(start, start + 700)).toContain("e.result_status <> 'pending'");
  });
});

describe('result_text on every results view reads DQ for a disqualified entry', () => {
  it('view_public_entry_results (anon) must not fall through to pending', () => {
    const view = latestViewDefinition('view_public_entry_results');
    expect(view.file).toBe('20261011003700_myk9_1011_disqualified_result.sql');
    expect(view.body).toContain("e.result_status = 'disqualified'::text THEN 'DQ'::text");
    expect(view.body).toContain('WITH (security_invoker = false)');
  });

  it('view_authenticated_entry_results keeps owner-run and gains the DQ arm', () => {
    const view = latestViewDefinition('view_authenticated_entry_results');
    // MYK9-1162 re-emitted this view (appending awaiting_registration_number)
    // from the 1011 body, MYK9-1326 rebuilt it again without promo_code_id,
    // MYK9-1369 hoisted is_show_exhibitor out of the per-row lateral, and
    // MYK9-1473 appended placement_tie/placement_tiebreak, MYK9-1476 added the
    // caller access epoch and MYK9-1637 appended card_paid and MYK9-1757 appended check_in_pulled_by and MYK9-2068 appended area5_time_seconds/element_time_seconds and MYK9-2786 appended is_finished and MYK9-2770 reads the shared accounted rule there and MYK9-3260 wrote that rule and the held check inline and MYK9-3333 reads the class's own results stamp and MYK9-3336 reads the joined class, trial and dog, and MYK9-3440 masks the run stamps and MYK9-3567 appended left_before_acceptance and MYK9-3684 stopped holding ASCA entries and MYK9-3828 appended dog_alert_behavior and MYK9-3916 opens the NQ reason to the dog's own people, so the DQ arm below
    // must survive every rebuild.
    expect(view.file).toBe('20270102015300_myk9_3916_own_nq_reason.sql');
    expect(view.body).toContain('AS awaiting_registration_number');
    expect(view.body).toContain('AS is_finished');
    expect(view.body).toContain(
      "(access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'disqualified' THEN 'DQ'"
    );
    expect(view.body).toContain('WITH (security_invoker = false)');
  });

  it('view_entry_with_results carries security_invoker = true inline', () => {
    const view = latestViewDefinition('view_entry_with_results');
    // MYK9-1326 rebuilt it from the 1011 body without promo_code_id.
    expect(view.file).toBe('20261022131700_myk9_1326_drop_entries_promo_code_id.sql');
    expect(view.body).toContain('WITH (security_invoker = true)');
    expect(view.body).toContain("e.result_status = 'disqualified' THEN 'DQ'");
    expect(view.body).not.toMatch(/SELECT\s+e\.\*/);
  });
});
