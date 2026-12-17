import type { GeneratedPremium } from '@/types/premium-types';
import { formatPremiumClassLabel } from './premiumClassLabel';

/**
 * MYK9-3129: who judges what on one day, as a grid of level (rows) by element (columns), with the classes that
 * have no element or level (Detective) listed under it. Built from the trial's own classes and judge assignments,
 * so nothing is typed twice. Every style prints the same grid.
 */
export interface PremiumJudgeGrid {
  elements: string[];
  rows: Array<{ level: string; cells: string[] }>;
  /** Classes with no element or level, with their judges. */
  others: Array<{ label: string; judges: string }>;
}

type Trial = GeneratedPremium['trials'][number];

/** A judge with no classes listed judges every class of the trial. */
function judgesOf(trial: Trial, label: string): string[] {
  const names = trial.judges
    .filter(j => !j.classes || j.classes.length === 0 || j.classes.includes(label))
    .map(j => j.name.trim())
    .filter(Boolean);
  return [...new Set(names)];
}

/**
 * The grid for one trial, or null when it would say nothing: a trial with fewer than two judges, or with no class
 * a judge is assigned to. `classes` arrives already in the registry's progression order.
 */
export function buildJudgeGrid(
  trial: Trial,
  sortedClasses: ReadonlyArray<Trial['classes'][number]>
): PremiumJudgeGrid | null {
  if (trial.judges.length < 2) return null;
  const gridded = sortedClasses.filter(c => c.element.trim() !== '' && c.level.trim() !== '');
  const elements = [...new Set(gridded.map(c => c.element.trim()))];
  const levels = [...new Set(gridded.map(c => c.level.trim()))];
  const rows = levels.map(level => ({
    level,
    cells: elements.map(element => {
      const names = gridded
        .filter(c => c.level.trim() === level && c.element.trim() === element)
        .flatMap(c => judgesOf(trial, formatPremiumClassLabel(c)));
      return [...new Set(names)].join(', ');
    }),
  }));
  const others = sortedClasses
    .filter(c => !(c.element.trim() !== '' && c.level.trim() !== ''))
    .map(c => ({
      label: formatPremiumClassLabel(c),
      judges: judgesOf(trial, formatPremiumClassLabel(c)).join(', '),
    }))
    .filter(o => o.label !== '' && o.judges !== '');
  const printsAnything = rows.some(r => r.cells.some(Boolean)) || others.length > 0;
  return printsAnything ? { elements, rows, others } : null;
}
