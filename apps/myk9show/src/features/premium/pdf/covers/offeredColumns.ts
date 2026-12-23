import type { GeneratedPremium } from '../../../../types/premium-types';

export interface OfferedColumns {
  columns: { element: string; levels: string }[];
  /** "Novice, Advanced and Master" when every element offers the same levels, else null. */
  shared: string | null;
  /** Classes with no element of their own (Detective), by name. */
  also: string[];
}

function sentence(items: string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The elements any trial offers, in the order first met, with each one's levels. */
export function offeredColumns(trials: GeneratedPremium['trials'] | undefined): OfferedColumns {
  const byElement = new Map<string, Set<string>>();
  const also = new Set<string>();
  for (const trial of trials ?? []) {
    for (const item of trial.classes ?? []) {
      if (!item?.element) {
        if (item?.name?.trim()) also.add(item.name.trim());
        continue;
      }
      const levels = byElement.get(item.element) ?? new Set<string>();
      if (item.level) levels.add(item.level);
      byElement.set(item.element, levels);
    }
  }
  const columns = [...byElement].map(([element, levels]) => ({
    element,
    levels: sentence([...levels]),
  }));
  const distinct = new Set([...byElement.values()].map(set => [...set].sort().join('|')));
  return {
    columns,
    shared: distinct.size === 1 && columns[0]?.levels ? columns[0].levels : null,
    also: [...also],
  };
}
