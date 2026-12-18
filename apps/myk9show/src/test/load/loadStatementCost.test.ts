import { describe, expect, it } from 'vitest';
import type { StatementDelta } from './loadEvaluation';
import {
  attachStatementText,
  parseStatementTexts,
  renderDatabaseCost,
  statementTextSql,
  statementTotals,
  WITHHELD_STATEMENT_TEXT,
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
    });
  });
});

describe('statement text', () => {
  it('only accepts bigint ids into SQL', () => {
    expect(statementTextSql(['-123', '456'])).toContain('IN (-123, 456)');
    expect(() => statementTextSql(['1) OR (1=1'])).toThrow('bigint');
  });

  it('never asks for raw text: DML only, comments stripped, this database only (public artifacts)', () => {
    const sql = statementTextSql(['1']);
    expect(sql).toContain('(select|insert|update|delete|with)');
    expect(sql).toContain(WITHHELD_STATEMENT_TEXT);
    expect(sql).toContain("'/\\*.*?\\*/'");
    expect(sql).toContain('current_database()');
    expect(() => statementTextSql([])).toThrow('No statement ids');
  });

  it('keeps a pipe inside the text and the first text per id', () => {
    const texts = parseStatementTexts('7|SELECT a | b FROM t\n7|other\n\n8|SELECT 1\n');
    expect(texts.get('7')).toBe('SELECT a | b FROM t');
    expect(texts.get('8')).toBe('SELECT 1');
  });

  it('leaves a statement without text untouched', () => {
    const [withText, without] = attachStatementText(
      [delta('7', 1, 1), delta('9', 1, 1)],
      new Map([['7', 'SELECT 1']])
    );
    expect(withText.query).toBe('SELECT 1');
    expect(without).not.toHaveProperty('query');
  });
});

describe('renderDatabaseCost', () => {
  const platform = {
    statementTotals: { statements: 3, calls: 40, totalExecTimeMs: 2_000 },
    statementDeltas: [
      { ...delta('1', 30, 1_500), query: 'SELECT * FROM dogs | x' },
      { ...delta('2', 5, 300), query: 'SELECT queryid FROM pg_stat_statements' },
      delta('3', 5, 200),
    ],
  };

  it('reports database time per session and a ranked table', () => {
    const text = renderDatabaseCost({ platform, sessions: 4, windowMs: 120_000 });
    expect(text).toContain('Total database time: 2 s over 40 calls (3 distinct statements)');
    expect(text).toContain(
      'Database time per session: 500 ms (250 ms per session per minute over 2 min)'
    );
    expect(text).toContain('| 1 | 30 | 50 | 1500 | 75% | 375 | SELECT * FROM dogs \\| x |');
    expect(text).toContain('(harness) SELECT queryid FROM pg_stat_statements');
    expect(text).toContain('id 3');
  });

  it('leaves out a per-minute rate over a window too short to mean anything', () => {
    const text = renderDatabaseCost({ platform, sessions: 4, windowMs: 2_000 });
    expect(text).toContain('Database time per session: 500 ms');
    expect(text).not.toContain('per session per minute');
  });

  it('says so when there are no totals or no sessions', () => {
    expect(renderDatabaseCost({ platform: undefined, sessions: 4 })).toContain('Unavailable');
    expect(renderDatabaseCost({ platform, sessions: 0 })).toContain('not available (no sessions)');
  });
});
