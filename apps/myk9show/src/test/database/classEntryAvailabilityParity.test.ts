/**
 * MYK9-705 / MYK9-656: `class_entry_availability` restates two predicates it
 * cannot call, so it must keep agreeing with the functions that own them.
 *
 *   - which entries count toward capacity: `evaluate_entry_capacity` (the
 *     submit's decision) and `get_judge_day_capacity_live`;
 *   - what "this class has started" means: `submit_show_entries`.
 *
 * Which statuses hold a spot is one rule, private.spot_holding_entry_statuses()
 * (MYK9-3747): every capacity reader calls it, and the app's set equals it.
 *
 * Each function is read from the LATEST migration that defines it, so a later
 * CREATE OR REPLACE on either side is what gets compared. A status added to the
 * submit's count but not the wizard's would make the wizard say "open" to a
 * class the submit refuses (the MYK9-173 drift), and this fails instead.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SEAT_HOLDING_ENTRY_STATUSES } from '@/utils/waitlistCountSelectors';

const MIGRATIONS_DIR = resolve(__dirname, '../../../../../supabase/migrations');

const migrationFiles = () =>
  readdirSync(MIGRATIONS_DIR)
    .filter(name => name.endsWith('.sql'))
    .sort();

function latestDefinition(fn: string, schema = 'public'): { file: string; body: string } {
  const marker = `CREATE OR REPLACE FUNCTION ${schema}.${fn}(`;
  const files = migrationFiles();
  for (let i = files.length - 1; i >= 0; i -= 1) {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, files[i]!), 'utf8');
    const start = sql.lastIndexOf(marker);
    if (start === -1) continue;
    const bodyOpen = sql.indexOf('$', start);
    const tag = sql.slice(bodyOpen, sql.indexOf('$', bodyOpen + 1) + 1);
    const bodyStart = bodyOpen + tag.length;
    const bodyEnd = sql.indexOf(tag, bodyStart);
    return { file: files[i]!, body: sql.slice(bodyStart, bodyEnd) };
  }
  throw new Error(`no migration defines ${schema}.${fn}`);
}

const RULE_CALL = 'private.spot_holding_entry_statuses()';

/** How many times a body asks the one rule which statuses hold a spot. */
const ruleCalls = (body: string) => body.split(`= ANY (${RULE_CALL})`).length - 1;

/** The statuses the rule returns, sorted, from its latest definition. */
const spotHoldingStatuses = () =>
  [...latestDefinition('spot_holding_entry_statuses', 'private').body.matchAll(/'([^']+)'/g)]
    .map(match => match[1]!)
    .sort();

const compact = (sql: string) => sql.replace(/\s+/g, ' ');

/** The values `entries_entry_status_check` allows, from the LATEST migration that sets it. */
function entryStatusCheckValues(): { file: string; values: string[] } {
  const marker = 'ADD CONSTRAINT entries_entry_status_check CHECK';
  const files = readdirSync(MIGRATIONS_DIR)
    .filter(name => name.endsWith('.sql'))
    .sort();
  for (let i = files.length - 1; i >= 0; i -= 1) {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, files[i]!), 'utf8');
    const start = sql.lastIndexOf(marker);
    if (start === -1) continue;
    const list = sql.slice(sql.indexOf('(', start + marker.length), sql.indexOf(');', start));
    const values = [...list.replace(/--[^\n]*/g, '').matchAll(/'([^']+)'/g)].map(m => m[1]!);
    return { file: files[i]!, values };
  }
  throw new Error('no migration sets entries_entry_status_check');
}

describe('class_entry_availability parity', () => {
  const availability = latestDefinition('class_entry_availability');
  const evaluate = latestDefinition('evaluate_entry_capacity');
  const judgeDay = latestDefinition('get_judge_day_capacity_live');
  const submit = latestDefinition('submit_show_entries');

  it('reads each function from its latest defining migration', () => {
    expect(availability.file >= '20260925004700').toBe(true);
    expect(evaluate.file >= '20260712210000').toBe(true);
    expect(submit.file >= '20260918211700').toBe(true);
  });

  it.each([
    ['class_entry_availability', 'public'],
    ['evaluate_entry_capacity', 'public'],
    ['get_judge_day_capacity_live', 'public'],
    ['show_entry_total_remaining', 'public'],
    ['trial_entry_total_remaining', 'public'],
    ['promote_waitlist_entry_internal', 'public'],
    ['notify_mail_in_waitlist_head', 'public'],
    ['check_class_availability', 'public'],
    ['entries_server_capacity_override', 'private'],
  ])('%s asks the one spot-holding rule', (fn, schema) => {
    const { body } = latestDefinition(fn, schema);
    expect(ruleCalls(body)).toBe(1);
    expect(body).not.toContain("'pending-payment', 'move-up-requested'");
    expect(body).not.toContain("'competing', 'in-ring'");
  });

  it('spells the spot-holding list in no migration after the rule', () => {
    const rule = latestDefinition('spot_holding_entry_statuses', 'private').file;
    const copies = migrationFiles().filter(
      name =>
        name > rule &&
        /'competing'(::text)?,\s*'in-ring'(::text)?,\s*'pending-payment'/.test(
          readFileSync(resolve(MIGRATIONS_DIR, name), 'utf8')
        )
    );
    expect(copies).toEqual([]);
  });

  // MYK9-3355: a show's total entry limit is counted in ONE helper, show_entry_total_reached,
  // which the submit (under its show lock) and the wait-list offer read. The class verdict
  // (class_entry_availability) stays the class's own, so a class change, which keeps its show
  // spot, is never refused by the show; the two client reads carry show_remaining beside it.
  it("counts the show total with the submit's statuses and holds, in one helper every reader calls", () => {
    const total = latestDefinition('show_entry_total_remaining');
    expect(compact(latestDefinition('show_entry_total_reached').body)).toContain(
      'public.show_entry_total_remaining(p_show_id, p_exclude_auth_user_id, p_count_holds) <= 0'
    );
    expect(compact(total.body)).toContain(
      'public.held_spot_count( ARRAY(SELECT sc.id FROM show_classes sc), p_exclude_auth_user_id )'
    );
    expect(compact(evaluate.body)).toContain(
      'IF NOT v_is_full AND public.show_entry_total_reached(resolved_show_id) THEN v_is_full := true;'
    );
    expect(availability.body).not.toContain('show_entry_total');
    // The entry draw reads 'Class is full' as "not drawn in"; the show total must use those words.
    expect(compact(latestDefinition('promote_waitlist_entry_internal').body)).toContain(
      "IF public.show_entry_total_reached(v_show_id) THEN RAISE EXCEPTION 'Class is full';"
    );
    // The wizard and the cart read the show's spots left beside the class verdict.
    for (const read of ['get_show_class_availability', 'get_show_class_judge_day_availability']) {
      expect(compact(latestDefinition(read).body)).toContain(
        'SELECT public.show_entry_total_remaining(p_show_id, auth.uid()) AS show_remaining'
      );
    }
  });

  // MYK9-3355: every offer path takes the show's capacity lock BEFORE any class lock, as
  // evaluate_entry_capacity does (show, then class), so the show-total check is serialized and
  // two paths can never wait on each other's locks in opposite order.
  it('locks the show before any class in every wait-list offer path', () => {
    const showLock = "'showcapacity:' ||";
    for (const [fn, classLock] of [
      ['promote_waitlist_entry_internal', 'hashtext(v_wl.class_id::text)'],
      ['promote_waitlist_entry_from_cron', 'hashtext(v_wl.class_id::text)'],
    ] as const) {
      const body = latestDefinition(fn).body;
      expect(body.indexOf(showLock)).toBeGreaterThan(-1);
      expect(body.indexOf(showLock)).toBeLessThan(body.indexOf(classLock));
    }
    const evaluateBody = evaluate.body;
    expect(evaluateBody.indexOf(showLock)).toBeLessThan(
      evaluateBody.indexOf('hashtext(p_class_id::text)')
    );
  });

  // MYK9-753: the class -> judge-day mapping lives in ONE helper,
  // class_judge_day_capacity, which the wizard's verdict and the cart's
  // per-day read both call. The arithmetic stays in get_judge_day_capacity_live.
  it('reads judge-day capacity through class_judge_day_capacity, which calls get_judge_day_capacity_live', () => {
    const helper = latestDefinition('class_judge_day_capacity');
    expect(compact(availability.body)).toContain(
      'public.class_judge_day_capacity(p_class_ids, p_exclude_auth_user_id, p_count_holds)'
    );
    expect(compact(availability.body)).not.toContain('get_judge_day_capacity_live');
    expect(compact(helper.body)).toContain('public.get_judge_day_capacity_live(');
    expect(helper.body).toContain('COALESCE(jd.available_spots, 0)');
  });

  it("maps a class to exactly evaluate_entry_capacity's judge days", () => {
    const helper = compact(latestDefinition('class_judge_day_capacity').body);
    const evaluateBody = compact(evaluate.body);
    // evaluate_entry_capacity's loop: confirmed, named judges of the class in its show.
    expect(evaluateBody).toContain("AND ja.status = 'confirmed' AND ja.person_id IS NOT NULL");
    expect(evaluateBody).toContain(
      'get_judge_day_capacity_live(v_judge_id, resolved_show_id, v_trial_date)'
    );
    expect(helper).toContain(
      "ON ja.class_id = c.id AND ja.show_id = t.show_id AND ja.status = 'confirmed' AND ja.person_id IS NOT NULL"
    );
    expect(helper).toContain(
      'get_judge_day_capacity_live( d.person_id, d.show_id, d.trial_date, p_exclude_auth_user_id, p_count_holds )'
    );
  });

  // MYK9-1012: a spot a cart holds at Pay is taken. Every count the submit,
  // the judge day, the wizard/cart verdict and the wait-list offer decide on
  // adds held_spot_count; a count that forgot it would let two exhibitors pay
  // for one spot (behavioral proof: supabase/tests/myk9_1012_hold_spots_at_pay_test.sql).
  it('adds held spots to every capacity count', () => {
    const held = /public\.held_spot_count\(/g;
    expect(compact(evaluate.body)).toContain(
      'v_class_count := v_class_count + public.held_spot_count(ARRAY[p_class_id]);'
    );
    expect(compact(judgeDay.body)).toContain(
      'IF p_count_holds THEN v_confirmed := v_confirmed + public.held_spot_count(v_class_ids, p_exclude_auth_user_id); END IF;'
    );
    expect(compact(availability.body)).toContain(
      '+ CASE WHEN p_count_holds THEN public.held_spot_count(ARRAY[r.id], p_exclude_auth_user_id) ELSE 0 END AS entry_count'
    );
    expect(latestDefinition('promote_waitlist_entry_internal').body.match(held)).toHaveLength(1);
    // Only expired-or-released holds stop counting.
    expect(compact(latestDefinition('held_spot_count').body)).toContain(
      'AND h.released_at IS NULL AND h.expires_at > now()'
    );
  });

  it("leaves only the caller's own holds out of the client reads", () => {
    const wizardRead = compact(latestDefinition('get_show_class_availability').body);
    const cartRead = compact(latestDefinition('get_show_class_judge_day_availability').body);
    expect(wizardRead).toContain('WHERE t.show_id = p_show_id ), auth.uid() ) a');
    expect(cartRead).toContain(
      'class_entry_availability(ARRAY(SELECT id FROM show_classes), auth.uid()) a'
    );
    expect(cartRead).toContain(
      'class_judge_day_capacity(ARRAY(SELECT id FROM show_classes), auth.uid()) d'
    );
    // Owner 2026-10-05: only the cart reconcile decides on entries alone.
    expect(compact(latestDefinition('reconcile_cart_closed_classes').body)).toMatch(
      /class_entry_availability\( ARRAY\(.*?\), auth\.uid\(\), (?:-- [^\n]*? )*false \) a/
    );
    expect(wizardRead).not.toContain('false');
    expect(cartRead).not.toMatch(/auth\.uid\(\), false/);
    // The submit counts every hold: no exclusion reaches it.
    expect(compact(evaluate.body)).toContain(
      'get_judge_day_capacity_live(v_judge_id, resolved_show_id, v_trial_date)'
    );
  });

  it("gates the cart's per-day read on the wizard read's show visibility", () => {
    const visibility = (body: string) =>
      compact(body).match(/s\.deleted_at IS NULL AND \(.*?is_show_official\(p_show_id\) \)/)?.[0];
    const wizard = visibility(latestDefinition('get_show_class_availability').body);
    expect(wizard).toBeDefined();
    expect(visibility(latestDefinition('get_show_class_judge_day_availability').body)).toBe(wizard);
  });

  it('refuses a paid line on the same closure verdict, checked before any wait-list write', () => {
    const paid = compact(latestDefinition('create_online_paid_entry').body);
    const closure = paid.indexOf('public.class_entry_availability(ARRAY[p_class_id])');
    expect(closure).toBeGreaterThan(-1);
    expect(paid).toContain("IF v_block IN ('cancelled', 'started', 'finished') THEN");
    expect(closure).toBeLessThan(paid.indexOf('public.evaluate_entry_capacity('));
  });

  it('treats a class as started exactly when submit_show_entries refuses it as running', () => {
    const started = '(e.is_in_ring IS TRUE OR e.is_scored IS TRUE)';
    expect(compact(submit.body)).toContain(started);
    expect(compact(availability.body)).toContain(started);
  });

  // MYK9-754: every client seat count (the Waitlist tab's "Entered", both
  // move-up capacity guards) reads SEAT_HOLDING_ENTRY_STATUSES. If it drifts
  // from the server's count, a move-up or promote is offered into a class the
  // server calls full.
  it("pins the client's seat-holding status set to the server's rule", () => {
    expect(spotHoldingStatuses()).toHaveLength(9);
    expect([...SEAT_HOLDING_ENTRY_STATUSES].sort()).toEqual(spotHoldingStatuses());
  });

  it('only counts statuses the entries CHECK constraint allows', () => {
    const check = entryStatusCheckValues();
    // Positive control: the latest constraint, and a list that parsed.
    expect(check.file >= '20260924094300').toBe(true);
    expect(check.values).toContain('pending-payment');
    expect(check.values).toContain('waitlisted'); // MYK9-2846
    for (const status of SEAT_HOLDING_ENTRY_STATUSES) {
      expect(check.values).toContain(status);
    }
  });

  // MYK9-3672: the same for a trial's own limit, counted in trial_entry_total_remaining.
  it("counts the trial total with the submit's statuses and holds, in one helper every reader calls", () => {
    const total = latestDefinition('trial_entry_total_remaining');
    expect(compact(total.body)).toContain('public.held_spot_count(');
    expect(compact(evaluate.body)).toContain('public.trial_entry_total_reached(');
    expect(compact(latestDefinition('promote_waitlist_entry_internal').body)).toMatch(
      /IF public\.trial_entry_total_reached\([^;]*THEN RAISE EXCEPTION 'Class is full';/
    );
    for (const read of ['get_show_class_availability', 'get_show_class_judge_day_availability']) {
      expect(compact(latestDefinition(read).body)).toContain('public.trial_entry_total_remaining(');
    }
  });
});
