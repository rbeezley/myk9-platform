import { describe, expect, it } from 'vitest';
import { buildJudgeGrid } from '../premiumJudgeGrid';
import { makeClassComparator } from '../pdf/bodies/classOrder';
import { buildPremiumFacts } from '../premiumFacts';
import { threeDayPremium } from './fixtures/threeDayPremium';

const cls = (element: string, level: string, section: string | null = null, name?: string) => ({
  element,
  level,
  section,
  name,
});

function grid(
  judges: Array<{ name: string; classes?: string[] }>,
  classes: ReturnType<typeof cls>[]
) {
  const trial = {
    name: 'Day 1',
    date: '2027-03-05',
    startTime: null,
    eventNumber: null,
    type: 'Scent Work',
    judges,
    classes,
  };
  return buildJudgeGrid(trial, [...classes].sort(makeClassComparator('AKC')), 'AKC');
}

describe('buildJudgeGrid (MYK9-3129)', () => {
  it('puts each judge in the cell of the level and element they judge', () => {
    const g = grid(
      [
        { name: 'Ann', classes: ['Container Novice', 'Interior Novice'] },
        { name: 'Bob', classes: ['Exterior Novice', 'Container Advanced'] },
      ],
      [
        cls('Container', 'Novice'),
        cls('Interior', 'Novice'),
        cls('Exterior', 'Novice'),
        cls('Container', 'Advanced'),
      ]
    );
    expect(g?.elements).toEqual(['Container', 'Exterior', 'Interior']);
    expect(g?.rows).toEqual([
      { level: 'Novice', cells: ['Ann', 'Bob', 'Ann'] },
      { level: 'Advanced', cells: ['Bob', '', ''] },
    ]);
  });

  it('gives Novice A and Novice B their own rows and treats a judge with no classes as judging all', () => {
    const g = grid(
      [
        { name: 'Ann', classes: ['Container Novice A'] },
        { name: 'Bob', classes: ['Container Novice B'] },
        { name: 'Cy' },
      ],
      [cls('Container', 'Novice', 'A'), cls('Container', 'Novice', 'B')]
    );
    expect(g?.rows).toEqual([
      { level: 'Novice A', cells: ['Ann, Cy'] },
      { level: 'Novice B', cells: ['Bob, Cy'] },
    ]);
  });

  it('keeps both classes when a legacy level spells the section and a newer row splits it', () => {
    const g = grid(
      [
        { name: 'Ann', classes: ['Container Novice A'] },
        { name: 'Bob', classes: ['Interior Novice A'] },
      ],
      [cls('Container', 'Novice A'), cls('Interior', 'Novice', 'A')]
    );
    expect(g?.rows).toEqual([{ level: 'Novice A', cells: ['Ann', 'Bob'] }]);
  });

  it('keeps every class in the grid: one with no judge yet reads To be announced', () => {
    const g = grid(
      [
        { name: 'Ann', classes: ['Container Novice'] },
        { name: 'Bob', classes: ['Interior Advanced'] },
      ],
      [
        cls('Container', 'Novice'),
        cls('Interior', 'Advanced'),
        cls('Buried', 'Novice'),
        cls('', '', null, 'Games'),
      ]
    );
    expect(g?.elements).toEqual(['Buried', 'Container', 'Interior']);
    expect(g?.rows).toEqual([
      { level: 'Novice', cells: ['To be announced', 'Ann', ''] },
      { level: 'Advanced', cells: ['', '', 'Bob'] },
    ]);
    expect(g?.others).toEqual([{ label: 'Games', judges: 'To be announced' }]);
  });

  it('lists a class with no element or level (Detective) under the grid with its judge', () => {
    const g = grid(
      [
        { name: 'Ann', classes: ['Container Novice'] },
        { name: 'Bob', classes: ['Detective'] },
      ],
      [cls('Container', 'Novice'), cls('', '', null, 'Detective')]
    );
    expect(g?.others).toEqual([{ label: 'Detective', judges: 'Bob' }]);
  });

  it('prints no grid for a trial with fewer than two judges', () => {
    expect(grid([{ name: 'Ann' }], [cls('Container', 'Novice')])).toBeNull();
  });

  it('carries a grid per day of a three-day trial through the premium facts', () => {
    const facts = buildPremiumFacts(threeDayPremium('monogram', 'AKC'), 'AKC');
    expect(facts.trials).toHaveLength(3);
    for (const trial of facts.trials) {
      expect(trial.judgeGrid?.rows.length).toBeGreaterThan(0);
      // Every judge of the day is in the grid somewhere.
      const printed = trial.judgeGrid?.rows.flatMap(r => r.cells).join(' ') ?? '';
      for (const j of trial.judges) expect(printed).toContain(j.name);
    }
  });

  it('prints no grid when no judge names a class, because the assignments are unknown', () => {
    expect(
      grid([{ name: 'Ann' }, { name: 'Bob', classes: [] }], [cls('Container', 'Novice')])
    ).toBeNull();
  });

  it('orders the levels by the registry, not by the element-first class order', () => {
    const g = grid(
      [
        { name: 'Ann', classes: ['Container Novice', 'Interior Excellent', 'Interior Advanced'] },
        { name: 'Bob', classes: ['Container Excellent'] },
      ],
      [
        cls('Container', 'Novice'),
        cls('Container', 'Excellent'),
        cls('Interior', 'Advanced'),
        cls('Interior', 'Excellent'),
      ]
    );
    expect(g?.rows.map(r => r.level)).toEqual(['Novice', 'Advanced', 'Excellent']);
  });
});
