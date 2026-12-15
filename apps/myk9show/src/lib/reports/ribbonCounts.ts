/**
 * MYK9-3067: how many ribbons of each kind a class needs, counted from the results.
 *
 * One rule, shared with the AKC XML and the Results Sheet: `reportEntryOutcome` (via
 * `@myk9/secretary`) decides what each dog did. A dog that is `placed` holds a qualifying result
 * AND a placement 1-4, so it takes the placement ribbon only. A dog that is `qualified` took a
 * qualifying result without a placement and takes the qualifying ribbon. Withdrawn, absent,
 * excused, disqualified, NQ and unscored dogs take none. Do not count placements by hand here.
 */
import { reportEntryOutcome } from '@/lib/reports/akcReportAccounting';
import type { ReportEntry } from '@/lib/reports/types';

export const RIBBON_PLACEMENTS = [1, 2, 3, 4] as const;

export type RibbonPlacement = (typeof RIBBON_PLACEMENTS)[number];

export interface RibbonCounts {
  /** Index 0 is 1st place, index 3 is 4th place. */
  placements: [number, number, number, number];
  qualifying: number;
  total: number;
}

export function emptyRibbonCounts(): RibbonCounts {
  return { placements: [0, 0, 0, 0], qualifying: 0, total: 0 };
}

export function addRibbonCounts(a: RibbonCounts, b: RibbonCounts): RibbonCounts {
  return {
    placements: [
      a.placements[0] + b.placements[0],
      a.placements[1] + b.placements[1],
      a.placements[2] + b.placements[2],
      a.placements[3] + b.placements[3],
    ],
    qualifying: a.qualifying + b.qualifying,
    total: a.total + b.total,
  };
}

type RibbonEntry = Pick<
  ReportEntry,
  'resultText' | 'entryStatus' | 'checkInStatus' | 'finalPlacement'
>;

export function countRibbons(entries: readonly RibbonEntry[]): RibbonCounts {
  const counts = emptyRibbonCounts();
  for (const entry of entries) {
    const outcome = reportEntryOutcome(entry);
    if (outcome === 'placed') {
      const index = Number(entry.finalPlacement) - 1;
      if (index >= 0 && index < RIBBON_PLACEMENTS.length) {
        counts.placements[index] += 1;
        counts.total += 1;
      }
    } else if (outcome === 'qualified') {
      counts.qualifying += 1;
      counts.total += 1;
    }
  }
  return counts;
}
