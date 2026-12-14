import { describe, expect, it } from 'vitest';
import type { WizardClassItem } from '../ClassSelectionStep.helpers';
import {
  buildLimitGrid,
  classLimitAboveJudgeLimit,
  collectJudgeDays,
  copyTrialLimits,
  countEmptyLimits,
  fillEmptyLimits,
  judgeDayKey,
  liveJudgeDayLimits,
  ownClassLimit,
  parseLimitInput,
  type LimitTrial,
} from '../wizardLimits';

const cls = (
  element: string,
  level: string,
  section: string,
  maxEntries?: number,
  judgeId?: string
): WizardClassItem => ({
  templateId: 't',
  judgeId,
  customizations: {
    element,
    level,
    section,
    className: [element, level, section].filter(Boolean).join(' '),
    ...(maxEntries !== undefined ? { maxEntries } : {}),
  },
});

const trial = (id: string, trialDate: string, classes: WizardClassItem[]): LimitTrial => ({
  id,
  trialDate,
  classes,
});

describe('parseLimitInput', () => {
  it('reads blank, a whole number, and refuses everything else beside the field', () => {
    expect(parseLimitInput('  ')).toEqual({ kind: 'blank' });
    expect(parseLimitInput('25')).toEqual({ kind: 'set', value: 25 });
    for (const bad of ['0', '-3', '2.5', '1e3', '12a', '100001']) {
      expect(parseLimitInput(bad).kind).toBe('error');
    }
  });
});

describe('ownClassLimit', () => {
  it('is the class limit, or undefined for blank, zero or unreadable', () => {
    expect(ownClassLimit({ maxEntries: 20 })).toBe(20);
    expect(ownClassLimit({ maxEntries: 0 })).toBeUndefined();
    expect(ownClassLimit({ maxEntries: null })).toBeUndefined();
    expect(ownClassLimit({ maxEntries: 'x' })).toBeUndefined();
    expect(ownClassLimit(undefined)).toBeUndefined();
  });
});

describe('buildLimitGrid', () => {
  it('puts elements in rows and levels with sections in rank-ordered columns', () => {
    const grid = buildLimitGrid(
      trial('a', '2026-02-19', [
        cls('Container', 'Master', ''),
        cls('Container', 'Novice', 'B'),
        cls('Container', 'Novice', 'A', 30),
        cls('Detective', '', '', 25),
      ])
    );
    expect(grid.columns).toEqual(['Novice A', 'Novice B', 'Master', 'Class']);
    expect(grid.rows.map(row => row.element)).toEqual(['Container', 'Detective']);
    const container = grid.rows[0]!.cells;
    expect(container.map(cell => cell?.limit)).toEqual([30, undefined, undefined, undefined]);
    expect(container[3]).toBeNull();
    expect(grid.rows[1]!.cells[3]?.limit).toBe(25);
  });
});

describe('fill and copy', () => {
  const fri = trial('fri', '2026-02-19', [
    cls('Buried', 'Advanced', '', 20),
    cls('Buried', 'Master', ''),
  ]);
  const sat = trial('sat', '2026-02-20', [
    cls('Buried', 'Advanced', '', 15),
    cls('Buried', 'Master', ''),
    cls('Interior', 'Master', ''),
  ]);

  it('fills only the empty limits and leaves existing ones', () => {
    expect(countEmptyLimits([fri, sat])).toBe(3);
    const changed = fillEmptyLimits([fri, sat], 12);
    const fri2 = changed
      .find(c => c.id === 'fri')!
      .classes.map(c => ownClassLimit(c.customizations));
    const sat2 = changed
      .find(c => c.id === 'sat')!
      .classes.map(c => ownClassLimit(c.customizations));
    expect(fri2).toEqual([20, 12]);
    expect(sat2).toEqual([15, 12, 12]);
  });

  it("copies a trial's limits to matching classes only and counts what changed", () => {
    const { changed, count } = copyTrialLimits([fri, sat], 'fri');
    expect(count).toBe(1);
    const sat2 = changed
      .find(c => c.id === 'sat')!
      .classes.map(c => ownClassLimit(c.customizations));
    expect(sat2).toEqual([20, undefined, undefined]);
    expect(changed.find(c => c.id === 'fri')).toBeUndefined();
  });

  it('copying clears a limit the source does not have for the same class', () => {
    const src = trial('a', '2026-02-19', [cls('Buried', 'Advanced', '')]);
    const dst = trial('b', '2026-02-20', [cls('Buried', 'Advanced', '', 9)]);
    const { changed, count } = copyTrialLimits([src, dst], 'a');
    expect(count).toBe(1);
    expect(ownClassLimit(changed[0]!.classes[0]!.customizations)).toBeUndefined();
  });
});

describe('judge days', () => {
  const trials = [
    trial('a', '2026-02-19', [cls('Buried', 'Master', '', undefined, 'j1')]),
    trial('b', '2026-02-20', [
      cls('Buried', 'Master', '', undefined, 'j1'),
      cls('Interior', 'Master', '', undefined, 'j2'),
    ]),
    trial('c', '', [cls('Buried', 'Master', '', undefined, 'j3')]),
  ];

  it('lists each scheduled judge and day once, skipping undated trials and unassigned classes', () => {
    expect(collectJudgeDays(trials)).toEqual([
      { judgeId: 'j1', date: '2026-02-19' },
      { judgeId: 'j1', date: '2026-02-20' },
      { judgeId: 'j2', date: '2026-02-20' },
    ]);
  });

  it('drops a limit whose judge-day no longer exists (a moved trial)', () => {
    const live = liveJudgeDayLimits(
      { [judgeDayKey('j1', '2026-02-19')]: 120, [judgeDayKey('j1', '2026-03-01')]: 50 },
      trials
    );
    expect(live).toEqual({ [judgeDayKey('j1', '2026-02-19')]: 120 });
  });

  it("warns only when a class limit is above its judge's daily limit", () => {
    expect(classLimitAboveJudgeLimit(20, 15)).toBe(true);
    expect(classLimitAboveJudgeLimit(10, 15)).toBe(false);
    expect(classLimitAboveJudgeLimit(20, undefined)).toBe(false);
    expect(classLimitAboveJudgeLimit(undefined, 15)).toBe(false);
  });
});
