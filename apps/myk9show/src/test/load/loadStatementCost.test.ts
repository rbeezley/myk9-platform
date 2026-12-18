import { describe, expect, it } from 'vitest';
import type { StatementDelta } from './loadEvaluation';
import {
  attachStatementLabels,
  parseStatementLabels,
  renderDatabaseCost,
  statementLabelSql,
  statementTotals,
} from './loadStatementCost';

const delta = (queryId: string, calls: number, totalExecTimeMs: number): StatementDelta => ({
  queryId,
  calls,
  rows: 0,
  totalExecTimeMs,
  meanExecTimeMs: totalExecTimeMs / calls,
});

describe('statementTotals', () => {
  it('sums every statement that ran, not only the top ones, and ignores idle ones', () => {
    const baseline = new Map([
      ['1', { calls: 10, rows: 0, totalExecTimeMs: 100 }],
      ['2', { calls: 5, rows: 0, totalExecTimeMs: 50 }],
    ]);
    const final = new Map([
      ['1', { calls: 14, rows: 0, totalExecTimeMs: 140 }],
      ['2', { calls: 5, rows: 0, totalExecTimeMs: 50 }],
      ['3', { calls: 2, rows: 0, totalExecTimeMs: 7 }],
    ]);
    expect(statementTotals(baseline, final)).toEqual({
      statements: 2,
      calls: 6,
      totalExecTimeMs: 47,
      incomparableStatements: 0,
    });
  });

  it('flags a reset or evicted counter instead of clamping it to zero', () => {
    const baseline = new Map([
      ['1', { calls: 10, rows: 0, totalExecTimeMs: 100 }],
      ['2', { calls: 5, rows: 0, totalExecTimeMs: 50 }],
      ['3', { calls: 5, rows: 0, totalExecTimeMs: 50 }],
    ]);
    const final = new Map([
      ['1', { calls: 3, rows: 0, totalExecTimeMs: 30 }],
      ['3', { calls: 6, rows: 0, totalExecTimeMs: 60 }],
    ]);
    expect(statementTotals(baseline, final).incomparableStatements).toBe(2);
  });
});

describe('statement labels', () => {
  it('only accepts bigint ids into SQL', () => {
    expect(statementLabelSql(['-123', '456'])).toContain('IN (-123, 456)');
    expect(() => statementLabelSql(['1) OR (1=1'])).toThrow('bigint');
    expect(() => statementLabelSql([])).toThrow('No statement ids');
  });

  it('builds the label from fixed words and catalog names, never the statement text', () => {
    const sql = statementLabelSql(['1']);
    // Everything the SELECT list can return: a fixed command word, or a catalog name.
    expect(sql).toContain("THEN 'SELECT'");
    expect(sql).toContain("ELSE 'OTHER'");
    expect(sql).toContain('c.relname::text AS name');
    expect(sql).toContain('p.proname::text');
    // The statement text appears only on the matching side of a comparison.
    const selectList = sql.slice(
      sql.indexOf('SELECT s.queryid'),
      sql.indexOf('FROM pg_stat_statements')
    );
    for (const match of selectList.matchAll(/s\.query\b/g)) {
      const around = selectList.slice(match.index - 1, match.index + 40);
      expect(around).toMatch(/s\.query ~\*/);
    }
    expect(sql).not.toMatch(/left\(\s*s\.query|substr|regexp_replace/i);
    expect(sql).toContain('current_database()');
  });

  it('reads id and label, first label per id', () => {
    const labels = parseStatementLabels('7|SELECT dogs\n7|other\n\n8|OTHER\n');
    expect(labels.get('7')).toBe('SELECT dogs');
    expect(labels.get('8')).toBe('OTHER');
  });

  it('leaves a statement without a label untouched', () => {
    const [labelled, without] = attachStatementLabels(
      [delta('7', 1, 1), delta('9', 1, 1)],
      new Map([['7', 'SELECT dogs']])
    );
    expect(labelled.label).toBe('SELECT dogs');
    expect(without).not.toHaveProperty('label');
  });
});

describe('renderDatabaseCost', () => {
  const platform = {
    statementTotals: {
      statements: 3,
      calls: 40,
      totalExecTimeMs: 2_000,
      incomparableStatements: 0,
    },
    statementDeltas: [{ ...delta('1', 30, 1_500), label: 'SELECT dogs | x' }, delta('3', 5, 200)],
  };

  it('reports database time per session and a ranked table', () => {
    const text = renderDatabaseCost({ platform, sessions: 4, windowMs: 120_000 });
    expect(text).toContain('Total database time: 2 s over 40 calls (3 distinct statements)');
    expect(text).toContain(
      'Database time per session: 500 ms (250 ms per session per minute over 2 min)'
    );
    expect(text).toContain('| 1 | 30 | 50 | 1500 | 75% | 375 | SELECT dogs \\| x |');
    expect(text).toContain('id 3');
  });

  it('marks an invalid comparison when counters were reset', () => {
    const reset = {
      ...platform,
      statementTotals: { ...platform.statementTotals, incomparableStatements: 2 },
    };
    expect(renderDatabaseCost({ platform: reset, sessions: 4 })).toContain(
      'INVALID COMPARISON: 2 statement(s)'
    );
  });

  it('leaves out a per-minute rate over a window too short to mean anything, or an unknown one', () => {
    for (const windowMs of [2_000, undefined]) {
      const text = renderDatabaseCost({ platform, sessions: 4, windowMs });
      expect(text).toContain('Database time per session: 500 ms');
      expect(text).not.toContain('per session per minute');
    }
  });

  it('says so when there are no totals or no sessions', () => {
    expect(renderDatabaseCost({ platform: undefined, sessions: 4 })).toContain('Unavailable');
    expect(renderDatabaseCost({ platform, sessions: 0 })).toContain('not available (no sessions)');
  });
});
