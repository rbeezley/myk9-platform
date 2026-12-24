/**
 * MYK9-3369: the entry blank's one class grid, trial by element by level. A level the trial
 * does not offer gets no box, and classes the grid cannot place are listed to be written in.
 */
import { normalizeScentWorkTriple, scentWorkGrid } from '@/features/registries/scentWork';
import type { RegistrySport } from '@/features/registries/types';
import type { EntryBlankClassGrid, EntryBlankGridColumn } from './types';

export interface GridClass {
  id: string;
  trial_id: string;
  element?: string | null;
  level?: string | null;
  section?: string | null;
  name?: string | null;
}

export interface GridTrial {
  id: string;
  numeral: string;
  dateLabel: string;
  judgeName: string;
  eventNumberLabel?: string | undefined;
}

interface Box {
  level: string;
  section?: string | undefined;
}

// Excellent and Elite share a first letter, and UKC prints both in one legend.
const shortLevel = (b: Box) =>
  `${b.level === 'Elite' ? 'El' : b.level.charAt(0)}${b.section ?? ''}`;

const sectionOf = (triple: { section?: string | null }) => {
  const section = triple.section?.trim() ?? '';
  return section === '-' ? '' : section;
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function buildClassGrid(
  sport: RegistrySport,
  trials: readonly GridTrial[],
  classes: readonly GridClass[],
  entry: { trialId: string | null; classId: string | null }
): EntryBlankClassGrid {
  const grid = scentWorkGrid(sport);

  // Each class as (column element, box index), or null when the grid has no place for it.
  const columnsByElement = new Map<string, { title: string; boxes: Box[] }>();
  for (const element of sport.elements) {
    const levels = [...sport.levels]
      .filter(level => element.levels.includes(level.key))
      .sort((a, b) => a.order - b.order);
    columnsByElement.set(element.label, {
      title: element.gridLabel ?? element.label,
      boxes: element.grid ? grid.rows : levels.map(level => ({ level: level.label })),
    });
  }

  const place = (cls: GridClass): { element: string; box: number; section: string } | null => {
    const raw = {
      element: cls.element ?? '',
      level: cls.level ?? '',
      section: cls.section ?? '',
    };
    const normalized = normalizeScentWorkTriple(sport, raw);
    const triple = normalized.valid ? normalized.triple : raw;
    const element = sport.elements.find(
      e => same(e.label, triple.element) || (!!e.gridLabel && same(e.gridLabel, triple.element))
    );
    if (!element) return null;
    const boxes = columnsByElement.get(element.label)!.boxes;
    const continuation = boxes.filter(b => b.section).map(b => b.section!);
    const box =
      boxes.length === 1 && !element.grid
        ? 0
        : boxes.findIndex(
            b =>
              same(b.level, triple.level) &&
              (b.section ? b.section === triple.section : !continuation.includes(triple.section))
          );
    return box < 0 ? null : { element: element.label, box, section: sectionOf(triple) };
  };

  const placed = classes.map(cls => ({ cls, at: place(cls) }));
  // A grid element always has a column; the others only when a class offers them.
  const elements = sport.elements.filter(
    e => e.grid || placed.some(p => p.at?.element === e.label)
  );

  const columns: EntryBlankGridColumn[] = elements.map(e => {
    const { title, boxes } = columnsByElement.get(e.label)!;
    return {
      title,
      letters: boxes.map(shortLevel),
    };
  });

  const rows = trials.map(trial => {
    const inTrial = placed.filter(p => p.cls.trial_id === trial.id);
    return {
      numeral: trial.numeral,
      dateLabel: trial.dateLabel,
      judgeName: trial.judgeName,
      ...(trial.eventNumberLabel && { eventNumberLabel: trial.eventNumberLabel }),
      cells: elements.map(element =>
        columnsByElement.get(element.label)!.boxes.map((_, box) => {
          const matches = inTrial.filter(p => p.at?.element === element.label && p.at.box === box);
          const entered = (of: typeof matches) =>
            entry.trialId === trial.id && of.some(p => p.cls.id === entry.classId);
          // Two sections of one level (Novice A and B) each need their own box.
          const sections = [...new Set(matches.map(p => p.at!.section))].filter(Boolean).sort();
          return {
            // A trial with no classes recorded yet keeps every box open.
            offered: inTrial.length === 0 || matches.length > 0,
            checked: entered(matches),
            ...(sections.length > 1 && {
              sections: sections.map(label => ({
                label,
                checked: entered(matches.filter(p => p.at!.section === label)),
              })),
            }),
          };
        })
      ),
    };
  });

  // The legend names each letter once, in box order.
  const legend = new Map<string, string>();
  for (const element of elements) {
    for (const b of columnsByElement.get(element.label)!.boxes) {
      legend.set(shortLevel(b), b.section ? `${b.level} ${b.section}` : b.level);
    }
  }

  const unlisted = placed
    .filter(p => !p.at)
    .map(p => {
      const trial = trials.find(t => t.id === p.cls.trial_id);
      const name = p.cls.name || [p.cls.element, p.cls.level].filter(Boolean).join(' ');
      if (!trial || !name) return null;
      return {
        label: `Trial ${trial.numeral}: ${name}`,
        checked: entry.trialId === trial.id && entry.classId === p.cls.id,
      };
    })
    .filter(line => line !== null);

  return {
    columns,
    rows,
    legend: [...legend].map(([letter, level]) => `${letter} ${level}`).join(', '),
    unlisted,
  };
}
