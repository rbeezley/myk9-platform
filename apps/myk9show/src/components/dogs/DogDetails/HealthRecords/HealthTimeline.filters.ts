/** Pure Health Timeline filtering — testable without rendering. */
import type { HealthEvent } from './HealthTimeline';

export interface HealthTimelineFilters {
  searchTerm: string;
  filterType: string;
}

export const defaultHealthTimelineFilters: HealthTimelineFilters = {
  searchTerm: '',
  filterType: 'all',
};

/** Whether any filter is narrowing the list. */
export function hasActiveHealthTimelineFilters(filters: HealthTimelineFilters): boolean {
  return filters.searchTerm.trim() !== '' || filters.filterType !== 'all';
}

/** Search + type filters, ANDed together, applied to the loaded event set. */
export function filterHealthEvents(
  events: HealthEvent[],
  { searchTerm, filterType }: HealthTimelineFilters
): HealthEvent[] {
  let filtered = events;

  const term = searchTerm.trim().toLowerCase();
  if (term) {
    filtered = filtered.filter(
      event =>
        event.title.toLowerCase().includes(term) ||
        event.description?.toLowerCase().includes(term) ||
        event.vetName?.toLowerCase().includes(term) ||
        event.clinic?.toLowerCase().includes(term)
    );
  }

  if (filterType !== 'all') {
    filtered = filtered.filter(event => event.type === filterType);
  }

  return filtered;
}
