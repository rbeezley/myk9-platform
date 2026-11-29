import type { DeletedEntity } from './types';

/** The search box narrows by name, club or show; club and show live in `context`. */
export function matchesDeletedSearch(item: DeletedEntity, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [item.name, item.context].some(text => text?.toLowerCase().includes(needle));
}
