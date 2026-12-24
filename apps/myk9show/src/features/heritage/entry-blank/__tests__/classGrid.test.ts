import { describe, expect, it } from 'vitest';
import { getScentWorkSport } from '@/features/registries/scentWork';
import { buildClassGrid, type GridClass } from '../classGrid';

const TRIALS = [
  { id: 't1', numeral: '1', dateLabel: 'Fri 5 Feb', judgeName: 'A' },
  { id: 't2', numeral: '2', dateLabel: 'Sat 6 Feb', judgeName: 'B' },
];
const NONE: ReadonlySet<string> = new Set<string>();
const cls = (
  id: string,
  trial: string,
  element: string,
  level: string,
  section = ''
): GridClass => ({
  id,
  trial_id: trial,
  element,
  level,
  section,
});
const akc = getScentWorkSport('AKC');
const column = (grid: ReturnType<typeof buildClassGrid>, title: string) =>
  grid.columns.findIndex(c => c.title === title);

describe('buildClassGrid', () => {
  it('gives a box only to the levels a trial offers', () => {
    const grid = buildClassGrid(
      akc,
      TRIALS,
      [cls('a', 't1', 'Container', 'Novice', 'A'), cls('b', 't2', 'Interiors', 'Master')],
      NONE
    );
    const containers = column(grid, 'Containers');
    expect(grid.columns[containers]!.letters).toEqual(['N', 'A', 'E', 'M']);
    expect(grid.rows[0]!.cells[containers]!.map(box => box.offered)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(grid.rows[1]!.cells[containers]!.some(box => box.offered)).toBe(false);
    expect(grid.rows[1]!.cells[column(grid, 'Interiors')]![3]!.offered).toBe(true);
  });

  it('marks the entered class in its own trial only', () => {
    const grid = buildClassGrid(
      akc,
      TRIALS,
      [cls('a', 't1', 'Buried', 'Excellent'), cls('b', 't2', 'Buried', 'Excellent')],
      new Set(['b'])
    );
    const buried = column(grid, 'Buried');
    expect(grid.rows[0]!.cells[buried]![2]!.checked).toBe(false);
    expect(grid.rows[1]!.cells[buried]![2]!.checked).toBe(true);
  });

  it('adds a column for a non-grid element only when a class offers it', () => {
    expect(column(buildClassGrid(akc, TRIALS, [], NONE), 'Detective')).toBe(-1);
    const grid = buildClassGrid(akc, TRIALS, [cls('d', 't1', 'Detective', '')], NONE);
    expect(grid.rows[0]!.cells[column(grid, 'Detective')]).toEqual([
      { offered: true, checked: false },
    ]);
  });

  it('keeps every box open for a trial with no classes recorded', () => {
    const grid = buildClassGrid(akc, TRIALS, [], NONE);
    expect(grid.rows[0]!.cells.flat().every(box => box.offered)).toBe(true);
  });

  it('gives ASCA Level C its own box', () => {
    const grid = buildClassGrid(
      getScentWorkSport('ASCA'),
      TRIALS,
      [cls('c', 't1', 'Container', 'Novice', 'C')],
      new Set(['c'])
    );
    const containers = column(grid, 'Containers');
    expect(grid.columns[containers]!.letters.slice(0, 2)).toEqual(['N', 'NC']);
    expect(grid.rows[0]!.cells[containers]!.slice(0, 2)).toEqual([
      { offered: false, checked: false },
      { offered: true, checked: true },
    ]);
  });

  it('lists a class it cannot place, to be written in', () => {
    const grid = buildClassGrid(
      akc,
      TRIALS,
      [{ id: 'x', trial_id: 't1', name: 'Team Relay' }],
      NONE
    );
    expect(grid.unlisted).toEqual([{ label: 'Trial 1: Team Relay', checked: false }]);
  });

  it('gives each section of a level its own box', () => {
    const grid = buildClassGrid(
      akc,
      TRIALS,
      [cls('a', 't1', 'Container', 'Novice', 'A'), cls('b', 't1', 'Container', 'Novice', 'B')],
      new Set(['b'])
    );
    expect(grid.rows[0]!.cells[column(grid, 'Containers')]![0]!.sections).toEqual([
      { label: 'A', checked: false },
      { label: 'B', checked: true },
    ]);
  });

  it('reads a section written into the level of an older class', () => {
    const grid = buildClassGrid(
      akc,
      TRIALS,
      [cls('a', 't1', 'Container', 'Novice A'), cls('b', 't1', 'Container', 'Novice B')],
      new Set(['a'])
    );
    expect(grid.rows[0]!.cells[column(grid, 'Containers')]![0]!.sections).toEqual([
      { label: 'A', checked: true },
      { label: 'B', checked: false },
    ]);
  });

  it('marks the entered class when the grid cannot place it', () => {
    const grid = buildClassGrid(
      akc,
      TRIALS,
      [{ id: 'x', trial_id: 't1', name: 'Team Relay' }],
      new Set(['x'])
    );
    expect(grid.unlisted).toEqual([{ label: 'Trial 1: Team Relay', checked: true }]);
  });

  it('leaves an unplaced class the dog did not enter unmarked', () => {
    const grid = buildClassGrid(
      akc,
      TRIALS,
      [
        { id: 'x', trial_id: 't1', name: 'Team Relay' },
        { id: 'y', trial_id: 't1', name: 'Puppy Fun' },
      ],
      new Set(['x'])
    );
    expect(grid.unlisted).toEqual([
      { label: 'Trial 1: Team Relay', checked: true },
      { label: 'Trial 1: Puppy Fun', checked: false },
    ]);
  });

  it('gives UKC Elite and Excellent different letters', () => {
    const grid = buildClassGrid(
      getScentWorkSport('UKC'),
      TRIALS,
      [cls('h', 't1', 'Handler Discrimination', 'Excellent')],
      NONE
    );
    expect(grid.legend).toContain('E Excellent');
    expect(grid.legend).toContain('El Elite');
  });
});
