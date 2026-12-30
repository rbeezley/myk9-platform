import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { planCopy } from './ClassSelectionStep.copyPlan';
import { withClassMixConflicts } from './ClassSelectionStep.levelConflict';
import { ClassRow } from './ClassSelectionStep.row';
import type { ElementGroup, LevelInfo } from './ClassSelectionStep.types';

const level = (
  classId: string,
  name: string,
  section?: string,
  state: Partial<LevelInfo> = {}
): LevelInfo => ({
  classId,
  level: name,
  section,
  displayLabel: [name, section].filter(Boolean).join(' '),
  isSelected: false,
  isAlreadyEntered: false,
  ...state,
});

const groups = (held: Partial<LevelInfo>, heldId = 'novice-c'): ElementGroup[] =>
  [
    {
      element: 'Container',
      levels: [level('novice', 'Novice'), level('novice-c', 'Novice', 'C'), level('open', 'Open')],
    },
    { element: 'Interior', levels: [level('open-int-c', 'Open', 'C'), level('adv', 'Advanced')] },
  ].map(group => ({
    ...group,
    fee: 30,
    isSingleClass: false,
    levels: group.levels.map(l => (l.classId === heldId ? { ...l, ...held } : l)),
  }));

const blocked = (result: ElementGroup[]): string[] =>
  result.flatMap(g => g.levels.filter(l => l.conflictReason).map(l => l.classId));

describe('ASCA Level C with another level in one trial (MYK9-3686)', () => {
  it('a picked Level C class keeps out every class of another level', () => {
    const result = withClassMixConflicts('ASCA', groups({ isSelected: true }));
    expect(blocked(result)).toEqual(['open', 'open-int-c', 'adv']);
    expect(result[0]!.levels[2]!.conflictReason).toBe(
      'ASCA does not allow a Level C class with another level in the same trial. Not with Container Novice C.'
    );
  });

  it('an entered class of another level keeps out Level C classes of a different level', () => {
    const result = withClassMixConflicts('ASCA', groups({ isAlreadyEntered: true }, 'open'));
    expect(blocked(result)).toEqual(['novice-c']);
  });

  it('two levels with no Level C are allowed', () => {
    const result = withClassMixConflicts('ASCA', groups({ isSelected: true }, 'novice'));
    expect(blocked(result)).toEqual(['open-int-c']);
  });

  it('a wait-list place or draw request holds its class too', () => {
    const result = withClassMixConflicts('ASCA', groups({}), id => id === 'open');
    expect(blocked(result)).toEqual(['novice-c']);
  });

  it('leaves other registries alone', () => {
    expect(blocked(withClassMixConflicts('AKC', groups({ isSelected: true })))).toEqual([]);
  });

  it('copying to another trial skips a class the dog cannot take there', () => {
    const target = withClassMixConflicts('ASCA', groups({ isSelected: true }));
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: new Map([
        ['t1', groups({ isSelected: true }, 'open')],
        ['t2', target],
      ]),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped.map(s => s.kind)).toEqual(['ineligible']);
  });

  const row = (isSelected: boolean) =>
    render(
      <ClassRow
        classId="open"
        namePrefix="Enter Rex in"
        element="Container"
        displayLabel="Open"
        isSelected={isSelected}
        isAlreadyEntered={false}
        isFull
        conflictReason="Not with Container Novice C."
        fee={30}
        onToggle={vi.fn()}
      />
    );

  it('disables the class, says why and offers no wait list', () => {
    row(false);
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Not with Container Novice C.')).toBeInTheDocument();
    expect(screen.queryByText(/join waitlist/i)).not.toBeInTheDocument();
  });

  it('lets a class already picked be unchecked', () => {
    row(true);
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-disabled', 'true');
  });
});

describe('UKC Nosework class restrictions in one trial (MYK9-3826)', () => {
  const ladder = (element: string, levels: string[]): ElementGroup => ({
    element,
    fee: 30,
    isSingleClass: false,
    levels: levels.flatMap(name =>
      ['A', 'B'].map(section => level(`${element} ${name} ${section}`, name, section))
    ),
  });
  const show = (): ElementGroup[] => [
    ladder('Container', ['Novice', 'Advanced', 'Superior']),
    ladder('Interior', ['Novice']),
  ];
  const picked = (...ids: string[]): ElementGroup[] =>
    show().map(group => ({
      ...group,
      levels: group.levels.map(l => (ids.includes(l.classId) ? { ...l, isSelected: true } : l)),
    }));
  const open = (result: ElementGroup[]): string[] =>
    result.flatMap(g =>
      g.levels.filter(l => !l.isSelected && !l.conflictReason).map(l => l.classId)
    );
  const reasonFor = (result: ElementGroup[], classId: string): string | undefined =>
    result.flatMap(g => g.levels).find(l => l.classId === classId)?.conflictReason;

  it('an A section pick keeps out its B, every other A, and every higher B of that element', () => {
    const result = withClassMixConflicts('UKC', picked('Container Novice A'));
    expect(open(result)).toEqual(['Interior Novice A', 'Interior Novice B']);
    expect(reasonFor(result, 'Container Novice B')).toBe(
      'UKC allows only one section, A or B, of a class in a trial. Not with Container Novice A.'
    );
    expect(reasonFor(result, 'Container Advanced A')).toBe(
      'UKC does not allow two A section classes of one element in a trial. Not with Container Novice A.'
    );
    expect(reasonFor(result, 'Container Advanced B')).toBe(
      'UKC does not allow a B section class above an A section class of one element in a trial. Not with Container Novice A.'
    );
  });

  it('a B section pick still allows other B sections and a higher A section', () => {
    const result = withClassMixConflicts('UKC', picked('Container Advanced B'));
    expect(open(result)).toEqual([
      'Container Novice B',
      'Container Superior A',
      'Container Superior B',
      'Interior Novice A',
      'Interior Novice B',
    ]);
  });

  it('ranks the Handler Discrimination Excellent level above Advanced', () => {
    const hd = [ladder('Handler Discrimination', ['Advanced', 'Excellent'])];
    hd[0]!.levels[0]!.isSelected = true; // Advanced A
    expect(reasonFor(withClassMixConflicts('UKC', hd), 'Handler Discrimination Excellent B')).toBe(
      'UKC does not allow a B section class above an A section class of one element in a trial. Not with Handler Discrimination Advanced A.'
    );
  });
});
