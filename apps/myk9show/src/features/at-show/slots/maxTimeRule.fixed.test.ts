/**
 * MYK9-2858: Set Max Time is offered only where a judge can set the time. A time the
 * rulebook fixes is read from the rule cached on the class for its current element and level.
 */
import { describe, it, expect } from 'vitest';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { hasRulebookFixedTime } from './maxTimeRule';

const cls = (fields: Record<string, unknown>) => fields as unknown as ReplicatedClass;

describe('hasRulebookFixedTime', () => {
  it('is true for a current fixed rule', () => {
    expect(
      hasRulebookFixedTime(
        cls({
          element: 'Container',
          level: 'Novice',
          timeLimitRule: { fixed: 180, forElement: 'Container', forLevel: 'Novice' },
        })
      )
    ).toBe(true);
  });

  it('is true when the saved time already matches, false when a different one is saved', () => {
    const rule = { fixed: 180, forElement: 'Container', forLevel: 'Novice' };
    const base = { element: 'Container', level: 'Novice', timeLimitRule: rule };
    expect(hasRulebookFixedTime(cls({ ...base, timeLimitSeconds: 180 }))).toBe(true);
    expect(hasRulebookFixedTime(cls({ ...base, timeLimitSeconds: 300 }))).toBe(false);
  });

  it('is false for a judge-set range', () => {
    expect(
      hasRulebookFixedTime(
        cls({
          element: 'Interior',
          level: 'Excellent',
          timeLimitRule: { min: 60, max: 240, forElement: 'Interior', forLevel: 'Excellent' },
        })
      )
    ).toBe(false);
  });

  it('is false for a fixed rule cached for another level, and for no class or no rule', () => {
    expect(
      hasRulebookFixedTime(
        cls({
          element: 'Container',
          level: 'Advanced',
          timeLimitRule: { fixed: 180, forElement: 'Container', forLevel: 'Novice' },
        })
      )
    ).toBe(false);
    expect(hasRulebookFixedTime(cls({ element: 'Container', level: 'Novice' }))).toBe(false);
    expect(hasRulebookFixedTime(null)).toBe(false);
  });
});
