import { describe, it, expect } from 'vitest';
import { applyAllLabel, applyAllScope, planCopy } from './ClassSelectionStep.copyPlan';
import type { ElementGroup, LevelInfo } from './ClassSelectionStep.types';

const level = (classId: string, over: Partial<LevelInfo> = {}): LevelInfo => ({
  classId,
  level: 'Novice',
  section: undefined,
  displayLabel: 'Novice',
  isSelected: false,
  isAlreadyEntered: false,
  ...over,
});

const group = (element: string, levels: LevelInfo[], fee = 30): ElementGroup => ({
  element,
  fee,
  levels,
  isSingleClass: false,
});

const trials = (entries: Record<string, ElementGroup[]>) => new Map(Object.entries(entries));

describe('planCopy (MYK9-3092)', () => {
  it('copies a selected class to the matching element, level and division', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [
          group('Interior', [
            level('a1', { section: 'A', displayLabel: 'Novice A', isSelected: true }),
          ]),
        ],
        t2: [
          group('Interior', [
            level('b1', { section: 'B', displayLabel: 'Novice B' }),
            level('a2', { section: 'A', displayLabel: 'Novice A' }),
          ]),
        ],
      }),
    });
    expect(plan.additions.map(a => a.classId)).toEqual(['a2']);
    expect(plan.skipped).toEqual([]);
  });

  it('does not match a different element or level', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { isSelected: true })])],
        t2: [
          group('Exterior', [level('b1')]),
          group('Interior', [level('b2', { level: 'Advanced', displayLabel: 'Advanced' })]),
        ],
      }),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped).toMatchObject([{ kind: 'not-offered', trialId: 't2' }]);
  });

  it('does not match a missing division to a different one', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { section: 'A', isSelected: true })])],
        t2: [group('Interior', [level('b1', { section: 'B' })])],
      }),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped[0]?.kind).toBe('not-offered');
  });

  it('leaves classes already selected in the target alone and counts them', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { isSelected: true })])],
        t2: [group('Interior', [level('b1', { isSelected: true })])],
      }),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped).toEqual([]);
    expect(plan.alreadySelected).toBe(1);
  });

  it('skips closed, full, ineligible and already-entered classes with the reason', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [
          group('Interior', [level('a1', { isSelected: true })]),
          group('Exterior', [level('a2', { isSelected: true })]),
          group('Container', [level('a3', { isSelected: true })]),
          group('Buried', [level('a4', { isSelected: true })]),
          group('Vehicle', [level('a5', { isSelected: true })]),
        ],
        t2: [
          group('Interior', [
            level('b1', { isClassClosed: true, classClosedReason: 'This class has started' }),
          ]),
          group('Exterior', [
            level('b2', { isFull: true, allowsWaitlist: false, fullReason: 'Full today.' }),
          ]),
          group('Container', [
            level('b3', {
              isRegistrationBlocked: true,
              registrationGuidance: 'Add a registration number.',
            }),
          ]),
          group('Buried', [level('b4', { isAlreadyEntered: true })]),
          group('Vehicle', [level('b5', { isFull: true, allowsWaitlist: true })]),
        ],
      }),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped.map(s => [s.label, s.kind, s.reason])).toEqual([
      ['Interior Novice', 'closed', 'This class has started'],
      ['Exterior Novice', 'full', 'Full today.'],
      ['Container Novice', 'ineligible', 'Add a registration number.'],
      ['Buried Novice', 'already-entered', 'Already entered.'],
      ['Vehicle Novice', 'full', 'Full. Join the waitlist from the class list if you want a spot.'],
    ]);
  });

  it('applies one source to every other trial and never to itself', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t1', 't2', 't3'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { isSelected: true })])],
        t2: [group('Interior', [level('b1')], 25)],
        t3: [group('Interior', [level('c1')])],
      }),
    });
    expect(plan.additions).toMatchObject([
      { trialId: 't2', classId: 'b1', fee: 25 },
      { trialId: 't3', classId: 'c1' },
    ]);
  });

  it("charges the target class's own fee, not the show's (MYK9-3160)", () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2', 't3'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { isSelected: true })])],
        t2: [group('Interior', [level('b1', { fee: 42 })])],
        t3: [group('Interior', [level('c1')])],
      }),
    });
    expect(plan.additions).toMatchObject([
      { trialId: 't2', classId: 'b1', fee: 42 },
      { trialId: 't3', classId: 'c1', fee: 30 },
    ]);
  });

  it('copies a class the dog is already entered in as a source', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { isAlreadyEntered: true })])],
        t2: [group('Interior', [level('b1')])],
      }),
    });
    expect(plan.additions.map(a => a.classId)).toEqual(['b1']);
  });

  it('refuses to guess between twin classes it cannot tell apart', () => {
    const twins = [
      level('b1', { displayLabel: 'Advanced' }),
      level('b2', { displayLabel: 'Advanced' }),
    ];
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { displayLabel: 'Advanced', isSelected: true })])],
        t2: [group('Interior', twins)],
      }),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped[0]?.kind).toBe('ambiguous');
  });

  it('uses the disambiguated label to pick the right twin', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [
          group('Interior', [
            level('a1', {
              level: 'Advanced',
              displayLabel: 'Advanced Preliminary',
              isSelected: true,
            }),
          ]),
        ],
        t2: [
          group('Interior', [
            level('b1', { level: 'Advanced', displayLabel: 'Advanced' }),
            level('b2', { level: 'Advanced', displayLabel: 'Advanced Preliminary' }),
          ]),
        ],
      }),
    });
    expect(plan.additions.map(a => a.classId)).toEqual(['b2']);
  });

  it('matches element, level and division regardless of case and spacing', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('interior', [level('a1', { level: ' novice ', isSelected: true })])],
        t2: [group('Interior', [level('b1')])],
      }),
    });
    expect(plan.additions.map(a => a.classId)).toEqual(['b1']);
  });

  it('does not drop a named twin onto the one plain class another trial offers', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [
          group('Interior', [
            level('a1', {
              level: 'Advanced',
              displayLabel: 'Advanced Preliminary',
              isSelected: true,
            }),
            level('a2', { level: 'Advanced', displayLabel: 'Advanced' }),
          ]),
        ],
        t2: [group('Interior', [level('b1', { level: 'Advanced', displayLabel: 'Advanced' })])],
      }),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped[0]?.kind).toBe('ambiguous');
  });

  it('adds a target class once when two source classes resolve to it', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [
          group('Interior', [
            level('a1', { isSelected: true }),
            level('a2', { displayLabel: 'novice', isSelected: true }),
          ]),
        ],
        t2: [group('Interior', [level('b1')])],
      }),
    });
    expect(plan.additions.map(a => a.classId)).toEqual(['b1']);
  });

  it('reports a not-offered class once and counts a shared selected target once', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2', 't3'],
      groupsByTrial: trials({
        t1: [
          group('Interior', [
            level('a1', { isSelected: true }),
            level('a2', { displayLabel: 'Novice', isSelected: true }),
          ]),
        ],
        t2: [group('Exterior', [level('x1')])],
        t3: [group('Interior', [level('c1', { isSelected: true })])],
      }),
    });
    expect(plan.skipped).toHaveLength(1);
    expect(plan.alreadySelected).toBe(1);
  });

  it('says several identical classes match, not that the name differs', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1', { isSelected: true })])],
        t2: [group('Interior', [level('b1'), level('b2')])],
      }),
    });
    expect(plan.skipped[0]?.reason).toBe('More than one class here matches, so pick it yourself.');
  });

  it('copies nothing when the source holds nothing', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: trials({
        t1: [group('Interior', [level('a1')])],
        t2: [group('Interior', [level('b1')])],
      }),
    });
    expect(plan).toEqual({ additions: [], skipped: [], alreadySelected: 0 });
  });
});

describe('Apply to all trials scope (MYK9-3149)', () => {
  const held = () =>
    trials({
      t1: [
        group('Interior', [
          level('i-nov', { section: 'B', displayLabel: 'Novice B', isAlreadyEntered: true }),
        ]),
        group('Buried', [
          level('b-mas', { level: 'Master', displayLabel: 'Master', isSelected: true }),
        ]),
      ],
      t2: [
        group('Interior', [level('i-nov2', { section: 'B', displayLabel: 'Novice B' })]),
        group('Buried', [level('b-mas2', { level: 'Master', displayLabel: 'Master' })]),
      ],
    });

  it('copies only the picks made now, not classes already entered', () => {
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: held(),
      sourceScope: 'current',
    });
    expect(plan.additions.map(a => a.classId)).toEqual(['b-mas2']);
    expect(plan.skipped).toEqual([]);
  });

  it('names the picks in the label and counts them', () => {
    const scope = applyAllScope(held().get('t1')!);
    expect(scope.kind).toBe('picks');
    expect(applyAllLabel(scope, 3)).toBe('Add this class to 3 trials');
  });

  it('falls back to entered classes when nothing new is picked, and says so', () => {
    const groups = [
      group('Interior', [level('i1', { isAlreadyEntered: true })]),
      group('Buried', [level('b1', { isAlreadyEntered: true })]),
    ];
    const scope = applyAllScope(groups);
    expect(scope.kind).toBe('entered');
    expect(applyAllLabel(scope, 1)).toBe('Add your 2 entered classes to 1 trial');
  });
});
