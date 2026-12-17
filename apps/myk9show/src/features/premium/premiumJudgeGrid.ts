import type { GeneratedPremium } from '@/types/premium-types';
import type { RegistryId } from '@/features/registries';
import { compareLevelsByProgression } from './pdf/bodies/classOrder';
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

/**
 * A judge with no classes listed judges every class of the trial, but only where some other judge of the trial
 * names classes: when nobody does, the assignments are unknown (an offline draft lists the whole roster on every
 * day, and an older premium carries no assignments), and buildJudgeGrid prints no grid.
 */
function judgesOf(trial: Trial, label: string): string[] {
  const names = trial.judges
    .filter(j => !j.classes || j.classes.length === 0 || j.classes.includes(label))
    .map(j => j.name.trim())
    .filter(Boolean);
  return [...new Set(names)];
}

/**
 * The grid for one trial, or null when it would say nothing: a trial with fewer than two judges, or with no class
 * a judge is assigned to, or whose judges' assignments are unknown.
 */
export function buildJudgeGrid(
  trial: Trial,
  sortedClasses: ReadonlyArray<Trial['classes'][number]>,
  registry: RegistryId
): PremiumJudgeGrid | null {
  if (trial.judges.length < 2) return null;
  if (!trial.judges.some(j => (j.classes ?? []).length > 0)) return null;
  const gridded = sortedClasses.filter(c => c.element.trim() !== '' && c.level.trim() !== '');
  const elements = [...new Set(gridded.map(c => c.element.trim()))];
  // The classes arrive element first, so the levels are put in the registry's own progression order here.
  const levels = [...new Set(gridded.map(c => c.level.trim()))].sort((a, b) =>
    compareLevelsByProgression(a, b, registry)
  );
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
