/** MYK9-1102: every scoring route reads the class rule's 30-second warning. */
import { describe, it, expect } from 'vitest';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { classAreaTimeSeconds, classScoringRules, classTimerMode } from './classScoringRules';
import {
  classRequirementsFromClass,
  classTimeDisplay,
  setMaxTimeText,
} from '@/features/at-show/slots/classRequirementsFromClass';

const base = { id: 'c', name: 'HD Master', element: 'Handler Discrimination', level: 'Master' };

describe('classScoringRules max time (MYK9-2362)', () => {
  const rule = (extra: object) => ({
    ...base,
    element: 'Container',
    level: 'Novice',
    timeLimitRule: { forElement: 'Container', forLevel: 'Novice', ...extra },
  });

  it('a fixed-rule class with no saved time runs the rule time, in every area', () => {
    const cls = { ...rule({ fixed: 120 }), areaCount: 2 } as ReplicatedClass;
    const rules = classScoringRules(cls);
    expect(rules.maxTimeSeconds).toBe(120);
    expect(rules.areaMaxTimeSeconds).toEqual([120, 120]);
    expect(setMaxTimeText(cls, false)).toBe('2:00');
  });

  it('a range-rule class with no saved time keeps no limit', () => {
    const cls = rule({ min: 60, max: 180 }) as ReplicatedClass;
    expect(classScoringRules(cls).maxTimeSeconds).toBe(0);
    expect(setMaxTimeText(cls, false)).toBe('Not set');
  });

  it('a rulebook-fixed time beats an older, longer saved time, in scoring and in every display (MYK9-2864)', () => {
    const cls = {
      ...rule({ fixed: 120 }),
      timeLimitSeconds: 180,
      timeLimitArea2Seconds: 150,
      timeLimitArea3Seconds: 200,
      areaCount: 3,
    } as ReplicatedClass;
    const rules = classScoringRules(cls);
    expect(rules.maxTimeSeconds).toBe(120);
    expect(rules.areaMaxTimeSeconds).toEqual([120, 120, 120]);
    expect(setMaxTimeText(cls, false)).toBe('2:00');
    expect(setMaxTimeText(cls, true)).toBe('Area 1 2:00 · Area 2 2:00 · Area 3 2:00');
    expect(classTimeDisplay(cls, true, 'AKC').saved).toBe(false);
    expect(classAreaTimeSeconds(cls)).toEqual({ area1: 120, area2: 120, area3: 120 });
  });

  it('a saved time shorter than the rulebook time still wins (a UKC show may post a lower one)', () => {
    const cls = {
      ...rule({ fixed: 120 }),
      timeLimitSeconds: 90,
      timeLimitArea2Seconds: 150,
      areaCount: 2,
    } as ReplicatedClass;
    expect(classScoringRules(cls).areaMaxTimeSeconds).toEqual([90, 120]);
    expect(setMaxTimeText(cls, true)).toBe('Area 1 1:30 · Area 2 2:00');
    expect(classTimeDisplay(cls, true, 'AKC').saved).toBe(true);
    expect(classAreaTimeSeconds({ ...cls, areaCount: 1 } as ReplicatedClass)).toEqual({
      area1: 90,
      area2: undefined,
      area3: undefined,
    });
  });

  it('a judge-set class keeps its saved times unchanged', () => {
    const cls = {
      ...rule({ min: 60, max: 300 }),
      timeLimitSeconds: 90,
      timeLimitArea2Seconds: 150,
      areaCount: 2,
    } as ReplicatedClass;
    expect(classScoringRules(cls).areaMaxTimeSeconds).toEqual([90, 150]);
    expect(setMaxTimeText(cls, true)).toBe('Area 1 1:30 · Area 2 2:30');
    expect(classTimeDisplay(cls, true, 'AKC').saved).toBe(true);
  });

  it('a stale rule (class changed level) no longer overrides the saved time', () => {
    const cls = {
      ...base,
      timeLimitSeconds: 90,
      timeLimitRule: { fixed: 120, forElement: base.element, forLevel: 'Novice' },
    } as ReplicatedClass;
    expect(classScoringRules(cls).maxTimeSeconds).toBe(90);
  });

  it('ignores a fixed time cached for another element or level', () => {
    const cls = {
      ...base,
      timeLimitRule: { fixed: 120, forElement: 'Interior', forLevel: 'Master' },
    } as ReplicatedClass;
    expect(classScoringRules(cls).maxTimeSeconds).toBe(0);
  });
});

describe('classScoringRules', () => {
  it("uses the current rule's warning, even where the level would say otherwise", () => {
    const cls = {
      ...base,
      timeLimitRule: { thirtySecondWarning: true, forElement: base.element, forLevel: base.level },
    } as ReplicatedClass;
    expect(classScoringRules(cls).thirtySecondWarning).toBe(true);
  });

  it('ignores a rule cached for another element or level', () => {
    const cls = {
      ...base,
      timeLimitRule: { thirtySecondWarning: true, forElement: 'Interior', forLevel: 'Master' },
    } as ReplicatedClass;
    expect(classScoringRules(cls).thirtySecondWarning).toBeUndefined();
  });

  describe('timer mode (MYK9-2016): the sheet and the class info panel read one answer', () => {
    const display = {
      hideFixed: null,
      hideMin: null,
      hideMax: null,
      hidesKnown: true,
      distractionMin: null,
      distractionMax: null,
      areaCount: 1,
      hasBlank: false,
      odors: [],
    };
    const withRule = (ruleMode: string, classMode: string | undefined) =>
      ({
        ...base,
        timerMode: classMode,
        timeLimitRule: {
          forElement: base.element,
          forLevel: base.level,
          display: { ...display, timerMode: ruleMode },
        },
      }) as ReplicatedClass;

    it("reads the current rule's mode over the class's copy", () => {
      const cls = withRule('dual', 'single');
      expect(classScoringRules(cls).timerMode).toBe('dual');
      expect(classRequirementsFromClass(cls, 'UKC').timer_mode).toBe('dual');
    });

    it("falls back to the class's own mode with no current rule", () => {
      const cls = {
        ...base,
        timerMode: 'dual',
        timeLimitRule: { forElement: 'Interior', forLevel: 'Master', display: undefined },
      } as ReplicatedClass;
      expect(classTimerMode(cls)).toBe('dual');
      expect(classScoringRules(cls).timerMode).toBe('dual');
      expect(classRequirementsFromClass(cls, 'UKC').timer_mode).toBe('dual');
    });

    it('is single when neither says', () => {
      const cls = { ...base } as ReplicatedClass;
      expect(classScoringRules(cls).timerMode).toBe('single');
      expect(classRequirementsFromClass(cls, 'UKC').timer_mode).toBe('single');
    });
  });
});
