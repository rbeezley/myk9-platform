// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3771: `entries.entry_status` says where an entry stands. Nine of its words say something
 * another column already holds (money, show day, or nothing), and are to be retired after March
 * 2027. Until then this stops new code from writing them. The database still accepts them.
 *
 * To fix a failure: write the lifecycle word (`submitted`, `confirmed`, ...) and record the other
 * fact where it lives (`payment_status`, `check_in_status`, `is_scored`, `result_status`).
 *
 * TypeScript is read as a syntax tree: a literal in the value given to entry status. A word held in
 * a constant or returned by a function is not seen. SQL is not parsed: a new migration that writes
 * entries and quotes a retired word anywhere must be looked at and listed in REVIEWED_MIGRATIONS.
 */
const REPO = resolve(__dirname, '../../../../..');

const RETIRED = new Set(
  'no-status draft paid checked-in at-gate in-ring competing completed absent'.split(' ')
);

const TS_ROOTS = [
  'apps/myk9show/src',
  'apps/myk9show/supabase/functions',
  'supabase/functions',
  'packages',
];

/** Writers that predate the guard. Lower a count when one goes; never add a real writer. */
const EXISTING_TS_WRITES: Record<string, number> = {
  // A check-in word in a UI field that happens to be named entryStatus.
  'apps/myk9show/src/hooks/queries/useShowDayData.ts': 1,
  // Real writers.
  'apps/myk9show/supabase/functions/_shared/entryFromCartItem.ts': 1,
};

/** Migrations up to this one are applied history. */
const LAST_EXISTING_MIGRATION = '20261229231700';

/** Later migrations checked by hand: their retired word is not written to entry_status. */
const REVIEWED_MIGRATIONS: readonly string[] = [
  // `v_entry_status` there holds a payment status ('paid'), passed to the payment cascade.
  '20261229234700_myk9_3759_part_paid_refund_keeps_debt.sql',
  // 'paid' there is a payment_status test and the function's return value.
  '20261230021700_myk9_3746_close_waitlist_offer_atomic.sql',
  // Retired words there are only read in filters; a move copies the entry's own status.
  '20261230043700_myk9_3749_dead_entries_allow_reentry.sql',
  // Retired words there are the spot-holding list and copied filters; nothing new writes one.
  '20261230051700_myk9_3747_spot_holding_rule.sql',
  // Retired words there are read in filters; the one write is result_status = 'absent'.
  '20261230063700_myk9_3748_waitlisted_not_expected.sql',
  // `clear_flagged_pull` writes check_in_status ('completed', 'no-status'), never entry_status.
  '20261230073700_myk9_3790_hold_ribbon_of_pulled_dog.sql',
  // Re-created entry writers: they still write 'confirmed', 'submitted' and 'pending-payment';
  // retired words there are payment statuses and the spot-holding filters.
  '20261230151700_myk9_3803_mail_ins_use_held_spots.sql',
  // Re-creates the 3759 desk money core: `v_entry_status` still holds a payment status.
  '20261230211300_myk9_3772_refund_retry_key.sql',
  // Re-creates it again (Codex PR 6231): the same `v_entry_status`.
  '20261230234100_myk9_3772_refund_retry_notes.sql',
  // Retired words there are check_in_status reads and one check_in_status write; the move-back
  // restores the entry's own status or 'confirmed'.
  '20261230214700_myk9_3826_ukc_class_mix.sql',
  // Re-creates the armband trigger: retired words there are read in the re-acceptance list and
  // the backfill's filter; nothing writes entry_status.
  '20261230234300_myk9_3834_offer_entry_armband.sql',
  // Updates only entries.club_refunded_amount. The quoted words are payment and payout states in
  // the reads it re-creates (the entry views, financial_report_forms, club_show_payout_figures).
  '20270101051700_myk9_2303_club_settled_refunds.sql',
];

const STATUS_NAMES = new Set(['entry_status', 'entryStatus']);
/** Any function named as writing an entry or lifecycle status, so a new wrapper is covered. */
const WRITE_CALL =
  /^(bulkUpdateStatus|(bulkUpdate|update|set|change)\w*(Entry|Lifecycle)Status(WithAudit)?)$/;

/** The literals an expression can evaluate to. Conditions and comparisons are not values. */
function literals(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isConditionalExpression(node)) {
    return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return literals(node.expression);
  }
  if (ts.isSatisfiesExpression(node)) return literals(node.expression);
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return literals(node.right);
    if (
      operator === ts.SyntaxKind.BarBarToken ||
      operator === ts.SyntaxKind.QuestionQuestionToken
    ) {
      return [...literals(node.left), ...literals(node.right)];
    }
  }
  return [];
}

const nameOf = (node: ts.Node): string =>
  ts.isPropertyAccessExpression(node)
    ? node.name.text
    : ts.isIdentifier(node) || ts.isStringLiteralLike(node)
      ? node.text
      : '';

/** The expressions this node writes into an entry status. */
function writtenValues(node: ts.Node): ts.Expression[] {
  if (ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) {
    return STATUS_NAMES.has(nameOf(node.name)) && node.initializer ? [node.initializer] : [];
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return STATUS_NAMES.has(nameOf(node.left)) ? [node.right] : [];
  }
  if (ts.isCallExpression(node) && WRITE_CALL.test(nameOf(node.expression))) {
    const [first, second] = node.arguments;
    // updateEntryStatus({ id, status }) or updateEntryStatus(id, status, reason)
    if (first && ts.isObjectLiteralExpression(first)) {
      return first.properties.flatMap(property =>
        ts.isPropertyAssignment(property) && /^(status|newStatus)$/.test(nameOf(property.name))
          ? [property.initializer]
          : []
      );
    }
    return second ? [second] : [];
  }
  return [];
}

function countTs(source: string, fileName = 'x.tsx'): number {
  let writes = 0;
  const visit = (node: ts.Node): void => {
    writes += writtenValues(node).filter(value =>
      literals(value).some(word => RETIRED.has(word))
    ).length;
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true));
  return writes;
}

/** A migration to look at: it writes entries and quotes a retired word. */
function sqlNeedsReview(source: string): boolean {
  // Comments and identifier quoting (public."entries") are dropped before matching.
  const sql = source.replace(/\/\*[\s\S]*?\*\/|--.*$/gm, '').replace(/"/g, '');
  const writesEntries =
    /insert\s+into\s+(public\.)?entries\b|update\s+(public\.)?entries\b|entry_status\s*:=/i;
  const quoted = [...sql.matchAll(/'([a-z-]+)'/gi)].map(match => match[1] ?? '');
  return writesEntries.test(sql) && quoted.some(word => RETIRED.has(word));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    if (['node_modules', 'dist', 'test', '__tests__', 'test-utils'].includes(item.name)) return [];
    const path = join(dir, item.name);
    if (item.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(item.name) && !/\.(test|spec)\.tsx?$/.test(item.name) ? [path] : [];
  });
}

describe('no new writer of a retired entry status word (MYK9-3771)', () => {
  it.each([
    "const row = { entry_status: 'paid' };",
    "entry.entryStatus = 'completed';",
    "const row = { entry_status: isPaid ? 'paid' : 'submitted' };",
    "const row = { entryStatus: input.status ?? 'draft' };",
    "await updateEntryStatus(entry.id, 'absent', reason);",
    "await updateEntryStatus({ id, status: 'completed', userId });",
    "await setEntryLifecycleStatus({ entryId, status: 'paid' });",
    "await updateEntryStatusWithAudit({ id, status: 'completed', userId });",
  ])('counts the write in %s', source => {
    expect(countTs(source)).toBe(1);
  });

  it.each([
    "if (entry.entry_status === 'paid') return;",
    "const row = { entry_status: pay === 'paid' ? 'confirmed' : 'submitted' };",
    "const row = { entry_status: ['paid'].includes(pay) ? 'confirmed' : 'submitted' };",
    "await updateEntryStatus(entry.id, 'confirmed', 'paid');",
    "await updateCheckInStatus(entry.id, 'checked-in');",
    'interface Row { entry_status: string | null }',
  ])('leaves %s alone', source => {
    expect(countTs(source)).toBe(0);
  });

  it.each([
    "INSERT INTO public.entries (entry_status) VALUES ('submitted'), ('paid');",
    "INSERT INTO entries (id, entry_status) SELECT id, 'draft' FROM x;",
    "v_entry_status := 'paid';",
    'UPDATE public."entries" SET entry_status = \'paid\';',
    "UPDATE entries SET updated_at = now(), entry_status = 'completed';",
  ])('asks for a look at %s', sql => {
    expect(sqlNeedsReview(sql)).toBe(true);
  });

  it('ignores a migration that only reads entries', () => {
    expect(sqlNeedsReview("SELECT 1 FROM entries WHERE entry_status = 'paid';")).toBe(false);
  });

  it('app, package and function code adds none', () => {
    const found: Record<string, number> = {};
    for (const file of TS_ROOTS.flatMap(root => sourceFiles(resolve(REPO, root)))) {
      const source = readFileSync(file, 'utf8');
      if (!/entry_?status|lifecyclestatus|bulkUpdateStatus/i.test(source)) continue;
      const writes = countTs(source, file);
      if (writes > 0) found[relative(REPO, file).replace(/\\/g, '/')] = writes;
    }
    expect(found).toEqual(EXISTING_TS_WRITES);
  });

  it('new migrations add none without a look', () => {
    const dir = resolve(REPO, 'supabase/migrations');
    const flagged = readdirSync(dir)
      .filter(name => /^\d{14}_.*\.sql$/.test(name) && name.slice(0, 14) > LAST_EXISTING_MIGRATION)
      .filter(name => !REVIEWED_MIGRATIONS.includes(name))
      .filter(name => sqlNeedsReview(readFileSync(join(dir, name), 'utf8')));
    expect(flagged).toEqual([]);
  });
});
