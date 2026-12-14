import { describe, expect, it } from 'vitest';
import { RUSH_SHOW_ID, RUSH_TRIAL_ID } from './loadEntryRush';
import {
  RUSH_LEDGER_SQL,
  RUSH_RECONCILE_LABELS,
  RUSH_RECONCILE_SQL,
  compareRushLedger,
  parseRushLedger,
  parseRushReconcile,
  rushLineKey,
  rushReconcileViolations,
  type RushLedgerEntry,
} from './loadEntryRushReconcile';

const zeros = RUSH_RECONCILE_LABELS.map(() => '0').join('|');

describe('entry-rush reconciliation invariants', () => {
  it('reads one count per invariant and reports nothing when all are zero', () => {
    expect(rushReconcileViolations(parseRushReconcile(zeros))).toEqual([]);
  });

  it('names each non-zero invariant', () => {
    const fields = RUSH_RECONCILE_LABELS.map(label =>
      label === 'overfilled_classes' || label === 'refunds_short_of_unserved' ? '2' : '0'
    );
    const violations = rushReconcileViolations(parseRushReconcile(fields.join('|')));
    expect(violations).toEqual([
      '2 × a limited class holds more entries than its limit (overfilled_classes).',
      '2 × a queued refund is less than the unserved lines it covers (refunds_short_of_unserved).',
    ]);
  });

  it('refuses a short, empty or non-numeric row instead of reading it as clean', () => {
    expect(() => parseRushReconcile('0|0')).toThrow(/expected 15/);
    expect(() => parseRushReconcile(zeros.replace(/^0/, ''))).toThrow(/unreadable/);
    expect(() => parseRushReconcile(zeros.replace(/^0/, 'x'))).toThrow(/unreadable/);
  });

  it('has one column per label and scopes every query to the rush show or trial', () => {
    const top = RUSH_RECONCILE_SQL.split('\n').filter(line => /^ {2}\(SELECT/.test(line));
    expect(top).toHaveLength(RUSH_RECONCILE_LABELS.length);
    for (const sql of [RUSH_RECONCILE_SQL, RUSH_LEDGER_SQL]) {
      const fromClauses = sql.match(/FROM public\.\w+ \w+/g) ?? [];
      expect(fromClauses.length).toBeGreaterThan(0);
      expect(sql).toContain(RUSH_SHOW_ID);
    }
    expect(RUSH_RECONCILE_SQL).toContain(RUSH_TRIAL_ID);
    expect(RUSH_RECONCILE_SQL).not.toMatch(/\b(DELETE|UPDATE|INSERT)\b/);
    expect(RUSH_LEDGER_SQL).not.toMatch(/\b(DELETE|UPDATE|INSERT)\b/);
  });

  it('counts capacity with the same statuses class_entry_availability counts', () => {
    expect(RUSH_RECONCILE_SQL).toContain(
      `'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested', 'waitlisted'`
    );
  });
});

const DOG = 'a1090000-0000-0000-0034-000000000011';
const LIMITED = 'a1090000-0000-0000-0033-000000000001';
const OPEN = 'a1090000-0000-0000-0033-000000000003';

function paid(lines: [string, string][], sessionId = 'cs_test_a1'): RushLedgerEntry {
  return {
    exhibitorNumber: 1,
    lines: lines.map(([dogId, classId]) => ({ dogId, classId })),
    outcome: { kind: 'paid', sessionId },
  };
}

describe('entry-rush ledger comparison', () => {
  it('parses dispositions and fulfilments', () => {
    const ledger = parseRushLedger(
      `D|${DOG}|${OPEN}|entered\nD|${DOG}|${LIMITED}|waiting\nS|cs_test_a1|true\n`
    );
    expect(ledger.dispositions.get(rushLineKey(DOG, OPEN))).toEqual(['entered']);
    expect(ledger.fulfilments.get('cs_test_a1')).toBe(true);
  });

  it('refuses an unreadable ledger line', () => {
    expect(() => parseRushLedger(`D|${DOG}|${OPEN}|lost`)).toThrow(/unknown disposition/);
    expect(() => parseRushLedger('X|1')).toThrow(/unreadable/);
  });

  it('passes when every claimed line ended in exactly one place and the payment settled', () => {
    const db = parseRushLedger(
      `D|${DOG}|${OPEN}|entered\nD|${DOG}|${LIMITED}|waiting\nS|cs_test_a1|true\nL|cs_test_a1|${DOG}|${OPEN}`
    );
    expect(
      compareRushLedger(
        [
          paid([
            [DOG, OPEN],
            [DOG, LIMITED],
          ]),
        ],
        db
      )
    ).toEqual([]);
  });

  it('finds a lost line, a doubled line and an unsettled payment', () => {
    const db = parseRushLedger(
      `D|${DOG}|${OPEN}|entered\nD|${DOG}|${OPEN}|waiting\nS|cs_test_a1|false\nL|cs_test_a1|${DOG}|${OPEN}`
    );
    const violations = compareRushLedger(
      [
        paid([
          [DOG, OPEN],
          [DOG, LIMITED],
        ]),
      ],
      db
    );
    expect(violations).toEqual([
      'exhibitor 1: paid checkout cs_test_a1 never completed.',
      `exhibitor 1: dog ${DOG} in class ${OPEN} is entered and waiting.`,
      `exhibitor 1: dog ${DOG} in class ${LIMITED} was lost.`,
    ]);
  });

  it('finds a paid checkout the database never fulfilled', () => {
    const db = parseRushLedger(`D|${DOG}|${OPEN}|entered`);
    expect(compareRushLedger([paid([[DOG, OPEN]], 'cs_test_zz')], db)).toEqual([
      'exhibitor 1: paid checkout cs_test_zz has no fulfilment.',
    ]);
  });

  it('does not call a failed flow lost, but still catches its doubles', () => {
    const failed: RushLedgerEntry = {
      exhibitorNumber: 2,
      lines: [
        { dogId: DOG, classId: OPEN },
        { dogId: DOG, classId: LIMITED },
      ],
      outcome: { kind: 'failed', stage: 'submit' },
    };
    const db = parseRushLedger(`D|${DOG}|${OPEN}|entered\nD|${DOG}|${OPEN}|entered`);
    expect(compareRushLedger([failed], db)).toEqual([
      `exhibitor 2: dog ${DOG} in class ${OPEN} is entered and entered.`,
    ]);
  });

  it('accepts a charged line that was refused at fulfilment with a refund queued', () => {
    const db = parseRushLedger(
      `D|${DOG}|${LIMITED}|refund_queued\nS|cs_test_a1|true\nL|cs_test_a1|${DOG}|${LIMITED}`
    );
    expect(compareRushLedger([paid([[DOG, LIMITED]])], db)).toEqual([]);
  });

  it("finds a checkout that paid for another exhibitor's lines", () => {
    const OTHER = 'a1090000-0000-0000-0034-000000000099';
    const db = parseRushLedger(
      `D|${OTHER}|${OPEN}|entered\nD|${DOG}|${OPEN}|entered\nS|cs_test_a1|true\nL|cs_test_a1|${OTHER}|${OPEN}`
    );
    expect(compareRushLedger([paid([[DOG, OPEN]])], db)).toEqual([
      `exhibitor 1: paid checkout cs_test_a1 paid for ${OTHER}|${OPEN}, which they never picked.`,
      `exhibitor 1: ${DOG}|${OPEN} is entered without being paid for.`,
    ]);
  });

  it('finds one checkout claimed by two exhibitors and a waitlist-only line that got entered', () => {
    const db = parseRushLedger(
      `D|${DOG}|${OPEN}|entered\nS|cs_test_a1|true\nL|cs_test_a1|${DOG}|${OPEN}`
    );
    const second = { ...paid([[DOG, OPEN]]), exhibitorNumber: 2 };
    const waitOnly: RushLedgerEntry = {
      exhibitorNumber: 3,
      lines: [{ dogId: DOG, classId: OPEN }],
      outcome: { kind: 'waitlist_only' },
    };
    expect(compareRushLedger([paid([[DOG, OPEN]]), second, waitOnly], db)).toEqual([
      "exhibitor 2: paid checkout cs_test_a1 is also exhibitor 1's.",
      `exhibitor 3: dog ${DOG} in class ${OPEN} is entered with nothing paid.`,
    ]);
  });

  it('finds a settled payment that no ledger claims', () => {
    const db = parseRushLedger(
      `D|${DOG}|${OPEN}|entered\nS|cs_test_a1|true\nL|cs_test_a1|${DOG}|${OPEN}\nS|cs_test_extra|true`
    );
    expect(compareRushLedger([paid([[DOG, OPEN]])], db)).toEqual([
      "fulfilment cs_test_extra is in no runner's ledger.",
    ]);
  });
});
