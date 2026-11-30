import { describe, it, expect } from 'vitest';
import {
  buildCheckHistories,
  filterChecks,
  statusLabel,
  summarizeCheckFraction,
  summarizeChecks,
  verdictExplanation,
  verdictHeadline,
  HISTORY_STRIP_LENGTH,
} from './checkHistorySelectors';
import type { CheckStatus, HealthCheck, SystemHealthSnapshot } from './systemHealthTypes';

const check = (over: Partial<HealthCheck> = {}): HealthCheck => ({
  key: 'payout_cron',
  label: 'Nightly payout schedule',
  status: 'ok',
  detail: '',
  checkedAt: null,
  verification: 'proven',
  ...over,
});

/** Snapshots are supplied newest-first, matching useSystemHealthSnapshots. */
const snapshot = (day: number, checks: HealthCheck[]): SystemHealthSnapshot => ({
  id: `snap-${day}`,
  createdAt: `2026-07-${String(day).padStart(2, '0')}T07:00:00.000Z`,
  source: 'cron-health-check',
  overallStatus: 'ok',
  checks,
  runDurationMs: 1200,
});

describe('buildCheckHistories', () => {
  it('returns history oldest first, so the strip can draw left to right', () => {
    const [row] = buildCheckHistories([
      snapshot(3, [check({ status: 'fail' })]),
      snapshot(2, [check({ status: 'warn' })]),
      snapshot(1, [check({ status: 'ok' })]),
    ]);

    expect(row.history.map(r => r.status)).toEqual(['ok', 'warn', 'fail']);
    expect(row.history.at(-1)?.at).toContain('2026-07-03');
  });

  it('derives lastPassedAt from the newest ok run, never stores it', () => {
    const [row] = buildCheckHistories([
      snapshot(4, [check({ status: 'fail' })]),
      snapshot(3, [check({ status: 'fail' })]),
      snapshot(2, [check({ status: 'ok' })]),
      snapshot(1, [check({ status: 'ok' })]),
    ]);

    expect(row.lastPassedAt).toBe('2026-07-02T07:00:00.000Z');
  });

  it('lastPassedAt is null when the check has never passed in the window', () => {
    const [row] = buildCheckHistories([
      snapshot(2, [check({ status: 'fail' })]),
      snapshot(1, [check({ status: 'warn' })]),
    ]);
    expect(row.lastPassedAt).toBeNull();
  });

  it('the newest run and the row status cannot disagree', () => {
    const [row] = buildCheckHistories([
      snapshot(2, [check({ status: 'warn' })]),
      snapshot(1, [check({ status: 'ok' })]),
    ]);
    expect(row.history.at(-1)?.status).toBe(row.status);
  });

  it('moves an old passing row into failing when its own window expires', () => {
    const latest = snapshot(4, [
      check({
        checkedAt: '2026-07-04T07:00:00.000Z',
        staleAfterMs: 60 * 60 * 1000,
      }),
    ]);

    const [row] = buildCheckHistories(
      [latest],
      HISTORY_STRIP_LENGTH,
      Date.parse('2026-07-04T09:01:00.000Z')
    );

    expect(row.status).toBe('fail');
    expect(row.history[0]?.status).toBe('fail');
  });

  it('omits a bar for a run that predates the check, rather than inventing one', () => {
    // anon_grants did not exist on day 1 — it must not render as a failed run.
    const [row] = buildCheckHistories([
      snapshot(2, [check({ key: 'anon_grants', status: 'ok' })]),
      snapshot(1, [check({ key: 'payout_cron', status: 'ok' })]),
    ]);
    expect(row.history).toHaveLength(1);
  });

  it('caps the window and takes the NEWEST runs', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      snapshot(20 - i, [check({ status: i === 0 ? 'fail' : 'ok' })])
    );
    const [row] = buildCheckHistories(many);
    expect(row.history).toHaveLength(HISTORY_STRIP_LENGTH);
    expect(row.history.at(-1)?.status).toBe('fail');
  });

  it('is empty for no snapshots, and does not throw', () => {
    expect(buildCheckHistories([])).toEqual([]);
  });

  it('takes the row set from the newest snapshot, not the union of all', () => {
    const rows = buildCheckHistories([
      snapshot(2, [check({ key: 'a' })]),
      snapshot(1, [check({ key: 'a' }), check({ key: 'retired' })]),
    ]);
    expect(rows.map(r => r.key)).toEqual(['a']);
  });
});

describe('summarizeChecks', () => {
  it('splits into failing / amber / passing', () => {
    expect(
      summarizeChecks([{ status: 'fail' }, { status: 'warn' }, { status: 'ok' }, { status: 'ok' }])
    ).toEqual({ failing: 1, unverified: 1, passing: 2, total: 4 });
  });

  it('counts an unknown status as amber, never as passing', () => {
    const s = summarizeChecks([{ status: 'unknown' as CheckStatus }]);
    expect(s.unverified).toBe(1);
    expect(s.passing).toBe(0);
  });

  it('an empty set is all zeroes', () => {
    expect(summarizeChecks([])).toEqual({ failing: 0, unverified: 0, passing: 0, total: 0 });
  });
});

describe('filterChecks', () => {
  const checks = [
    check({ key: 'f', status: 'fail' }),
    check({ key: 'w', status: 'warn' }),
    check({ key: 'u', status: 'unknown' }),
    check({ key: 'o', status: 'ok' }),
  ];

  it('the amber tab catches unknown as well as warn', () => {
    expect(filterChecks(checks, 'warn').map(c => c.key)).toEqual(['w', 'u']);
  });

  it('tab counts equal the rows each tab shows', () => {
    const s = summarizeChecks(checks);
    expect(filterChecks(checks, 'fail')).toHaveLength(s.failing);
    expect(filterChecks(checks, 'warn')).toHaveLength(s.unverified);
    expect(filterChecks(checks, 'ok')).toHaveLength(s.passing);
    expect(filterChecks(checks, 'all')).toHaveLength(s.total);
  });
});

describe('statusLabel', () => {
  it('only says Unverified when the check genuinely cannot prove', () => {
    expect(statusLabel('warn', 'unprovable')).toBe('Unverified');
    expect(statusLabel('warn', 'proven')).toBe('Needs a look');
  });

  it('passes and failures are unambiguous', () => {
    expect(statusLabel('ok', 'proven')).toBe('OK');
    expect(statusLabel('fail', 'proven')).toBe('Fail');
  });
});

describe('verdict', () => {
  const s = (over: Partial<ReturnType<typeof summarizeChecks>> = {}) => ({
    failing: 0,
    unverified: 0,
    passing: 6,
    total: 6,
    ...over,
  });

  it('leads with the answer, in words', () => {
    expect(verdictHeadline(s({ failing: 1 }), false, false)).toBe('One check is failing');
    expect(verdictHeadline(s({ failing: 2 }), false, false)).toBe('Two checks are failing');
    expect(verdictHeadline(s(), false, false)).toBe("Everything's running");
  });

  it('does not claim everything is running when something is unproven', () => {
    expect(verdictHeadline(s({ unverified: 1, passing: 5 }), false, false)).toBe(
      'Nothing is failing, but not everything is proven'
    );
  });

  it('staleness outranks the counts — the page cannot answer "now"', () => {
    expect(verdictHeadline(s({ failing: 3 }), true, false)).toContain('too old');
    expect(verdictExplanation(s(), true, false)).toContain('would not appear here');
  });

  // Codex review of PR #1557: the snapshot CHECK allows an empty checks array,
  // and deriveEffectiveStatus only calls a MISSING snapshot empty. A fresh run
  // that evaluated nothing must not read as a clean bill of health.
  it('a fresh run that recorded zero checks is silence, not health', () => {
    const none = s({ passing: 0, total: 0 });
    expect(verdictHeadline(none, false, false)).toBe('The last run recorded no checks at all');
    expect(verdictExplanation(none, false, false)).toContain('without evaluating anything');
    expect(verdictHeadline(none, false, false)).not.toContain("Everything's running");
  });

  it('an empty board says so rather than reading as healthy', () => {
    expect(verdictHeadline(s({ passing: 0, total: 0 }), false, true)).toContain(
      'ever been recorded'
    );
    expect(verdictExplanation(s({ passing: 0, total: 0 }), false, true)).toContain('never written');
  });

  it('the explanation mentions the unproven remainder alongside failures', () => {
    expect(
      verdictExplanation(s({ failing: 1, unverified: 2, passing: 3 }), false, false)
    ).toContain('Two more cannot prove either way');
  });
  // The board carried two status systems that never referenced each other: the
  // verdict read "Everything's running" beside ten unresolved Error alerts.
  describe('unresolved operator alerts', () => {
    const a = (unresolved: number, needingReview: number) => ({ unresolved, needingReview });

    it('an error-severity alert blocks the all-clear headline', () => {
      expect(verdictHeadline(s(), false, false, a(8, 8))).toBe(
        'Nothing is failing, but 8 error alerts need review'
      );
      expect(verdictHeadline(s(), false, false, a(1, 1))).toBe(
        'Nothing is failing, but 1 error alert needs review'
      );
    });

    it('leaves the all-clear standing for warn/info-only alerts', () => {
      expect(verdictHeadline(s(), false, false, a(3, 0))).toBe("Everything's running");
    });

    it('failing checks still outrank alerts in the headline', () => {
      expect(verdictHeadline(s({ failing: 2 }), false, false, a(5, 5))).toBe(
        'Two checks are failing'
      );
    });

    it('staleness still outranks alerts', () => {
      expect(verdictHeadline(s(), true, false, a(5, 5))).toContain('too old');
    });

    it('names the unresolved count in the explanation whatever the severity', () => {
      expect(verdictExplanation(s(), false, false, a(3, 0))).toContain(
        '3 operator alerts are unresolved'
      );
      expect(verdictExplanation(s(), false, false, a(1, 1))).toContain(
        '1 operator alert is unresolved'
      );
    });

    it('says why the count is lower when alerts were left out for an open refund request', () => {
      expect(verdictExplanation(s(), false, false, a(2, 0), null, 1)).toContain(
        '2 operator alerts are unresolved, not counting 1 shown as an open refund request.'
      );
      expect(verdictExplanation(s(), false, false, a(1, 0), null, 2)).toContain(
        '1 operator alert is unresolved, not counting 2 shown as open refund requests.'
      );
      expect(verdictExplanation(s(), false, false, a(2, 0), null, 0)).toContain(
        '2 operator alerts are unresolved'
      );
      expect(verdictExplanation(s(), false, false, a(2, 0), null, 0)).not.toContain('not counting');
    });

    it('says nothing about alerts when the count is zero or unknown', () => {
      expect(verdictExplanation(s(), false, false, a(0, 0))).not.toContain('operator alert');
      // null = the alerts query is loading or failed. The board must not invent
      // a count, and must not flash a claim it cannot back.
      expect(verdictExplanation(s(), false, false, null)).not.toContain('operator alert');
    });

    // Unknown is not zero. Withholding the all-clear here is what stops a failed
    // refetch from turning a standing "2 alerts need review" back into good news.
    it('withholds the all-clear when the alert state is unknown', () => {
      expect(verdictHeadline(s(), false, false, null)).toBe(
        'Nothing is failing, but the alerts list is unavailable'
      );
      expect(verdictHeadline(s(), false, false, null)).not.toBe("Everything's running");
    });

    // The distinction the null branch depends on: a caller that passes no
    // summary at all is not claiming ignorance, it is not weighing alerts.
    it('separates unknown (null) from not-considered (undefined)', () => {
      expect(verdictHeadline(s(), false, false, undefined)).toBe("Everything's running");
    });

    it('keeps the pre-alert behaviour when no alert summary is passed at all', () => {
      expect(verdictHeadline(s(), false, false)).toBe("Everything's running");
      expect(verdictExplanation(s(), false, false)).toBe('All 6 checks passed on the last run.');
    });
  });

  describe('open refund requests', () => {
    it('withholds the all-clear while a refund waits for approval', () => {
      expect(verdictHeadline(s(), false, false, { unresolved: 0, needingReview: 0 }, 1)).toBe(
        'Nothing is failing, but 1 refund request is open'
      );
      expect(verdictHeadline(s(), false, false, { unresolved: 0, needingReview: 0 }, 3)).toBe(
        'Nothing is failing, but 3 refund requests are open'
      );
      expect(
        verdictExplanation(s(), false, false, { unresolved: 0, needingReview: 0 }, 1)
      ).toContain('1 refund request is open.');
    });

    it('is still the all-clear with no refunds and no alerts', () => {
      expect(verdictHeadline(s(), false, false, { unresolved: 0, needingReview: 0 }, 0)).toBe(
        "Everything's running"
      );
    });

    it('does not claim a refund count it does not have', () => {
      expect(verdictHeadline(s(), false, false, { unresolved: 0, needingReview: 0 }, null)).toBe(
        "Everything's running"
      );
    });

    it('an alert still outranks the refund line in the headline', () => {
      expect(verdictHeadline(s(), false, false, { unresolved: 1, needingReview: 1 }, 2)).toBe(
        'Nothing is failing, but 1 error alert needs review'
      );
    });
  });
});

describe('summarizeCheckFraction', () => {
  it('leaves an unverifiable check out of both sides and counts it separately', () => {
    expect(
      summarizeCheckFraction([
        { status: 'ok', verification: 'proven' },
        { status: 'ok', verification: 'proven' },
        { status: 'warn', verification: 'unprovable' },
      ])
    ).toEqual({ passing: 2, total: 2, cannotVerify: 1 });
  });

  it('shows no shortfall when only the unverifiable check is amber', () => {
    const { passing, total } = summarizeCheckFraction([
      ...Array.from({ length: 11 }, () => ({
        status: 'ok' as const,
        verification: 'proven' as const,
      })),
      { status: 'warn', verification: 'unprovable' },
    ]);
    expect(`${passing}/${total}`).toBe('11/11');
  });

  it('keeps a failing unverifiable check in the fraction', () => {
    expect(
      summarizeCheckFraction([
        { status: 'ok', verification: 'proven' },
        { status: 'fail', verification: 'unprovable' },
      ])
    ).toEqual({ passing: 1, total: 2, cannotVerify: 0 });
  });

  it('still counts a proven amber check against the total', () => {
    expect(
      summarizeCheckFraction([
        { status: 'ok', verification: 'proven' },
        { status: 'warn', verification: 'proven' },
      ])
    ).toEqual({ passing: 1, total: 2, cannotVerify: 0 });
  });
});
