import type { GeneratedPremium } from '@/types/premium-types';
import type { RegistryId } from '@/features/registries';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { compareLevelsByProgression } from './pdf/bodies/classOrder';
import { formatPremiumClassLabel } from './premiumClassLabel';

/**
 * MYK9-3129: who judges what on one day, as a grid of level and section (rows) by element (columns), with the
 * classes that have no element or level (Detective) listed under it. Built from the trial's own classes and judge
 * assignments, so nothing is typed twice. Every style prints the same grid.
 *
 * MYK9-3485: where a trial prints a grid, the grid is its only class listing, so it holds every class the trial
 * runs (ASCA §1.5.10, AKC Chapter 3 Section 15): a class with no judge yet reads "To be announced".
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
  // Novice A and Novice B are separate rows: the section is part of what the exhibitor enters.
  const rowKeys = new Map(
    gridded.map(c => {
      const level = c.level.trim();
      const section = c.section?.trim() ?? '';
      return [section ? `${level} ${section}` : level, { level, section }] as const;
    })
  );
  const ordered = [...rowKeys].sort(
    ([, a], [, b]) =>
      compareLevelsByProgression(a.level, b.level, registry) || a.section.localeCompare(b.section)
  );
  let anyJudge = false;
  const rows = ordered.map(([label, key]) => ({
    level: label,
    cells: elements.map(element => {
      const classes = gridded.filter(
        c =>
          c.element.trim() === element &&
          c.level.trim() === key.level &&
          (c.section?.trim() ?? '') === key.section
      );
      // No class of this element at this level: the cell stays empty.
      if (classes.length === 0) return '';
      const names = classes.flatMap(c => judgesOf(trial, formatPremiumClassLabel(c)));
      if (names.length === 0) return TO_BE_ANNOUNCED_LABEL;
      anyJudge = true;
      return [...new Set(names)].join(', ');
    }),
  }));
  const others = sortedClasses
    .filter(c => !(c.element.trim() !== '' && c.level.trim() !== ''))
    .map(c => ({
      label: formatPremiumClassLabel(c),
      judges: judgesOf(trial, formatPremiumClassLabel(c)).join(', '),
    }))
    .filter(o => o.label !== '');
  if (!anyJudge && !others.some(o => o.judges !== '')) return null;
  return {
    elements,
    rows,
    others: others.map(o => ({ ...o, judges: o.judges || TO_BE_ANNOUNCED_LABEL })),
  };
}
