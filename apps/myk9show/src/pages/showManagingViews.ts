/**
 * The Shows page's Managing tab built-in views (list-toolkit rollout, MYK9-798):
 * Draft, Open for entries, Closing soon, In progress, Completed, Cancelled —
 * plus All. Each is a filter preset over the secretary/admin's own shows;
 * `filters.status` (`useBrowseShowsFilters.ts`) carries the selected id and is
 * inert on every tab but Managing.
 *
 * "Open for entries" and "Closing soon" read the entry WINDOW (same rule as
 * the Browse "Entry Status" filter, `getEntryStatus`), not `show.status` —
 * a published show can be open, closing soon, or closed independent of its
 * lifecycle status. Draft/In progress/Completed/Cancelled are the show's own
 * lifecycle status and never overlap with the entry-window views.
 */

import type { ListOptionsFilterField, ListView } from '@/components/list-toolkit';
import type { Show } from '@/types/show-types';
import { getEntryStatus } from '@/utils/entryStatusUtils';

interface ManagingViewDefinition {
  id: string;
  label: string;
}

const MANAGING_VIEWS: readonly ManagingViewDefinition[] = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Draft' },
  { id: 'open', label: 'Open for entries' },
  { id: 'closing_soon', label: 'Closing soon' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

/** Every id `filters.status` may hold besides `'all'` (for the URL allowlist). */
export const MANAGING_VIEW_IDS: readonly string[] = MANAGING_VIEWS.filter(
  view => view.id !== 'all'
).map(view => view.id);

const LIFECYCLE_VIEW_IDS = new Set(['draft', 'in_progress', 'completed', 'cancelled']);

/** The single source of truth for the Managing tab's visible rows AND every view count. */
export function matchesManagingView(show: Show, viewId: string): boolean {
  if (viewId === 'all') return true;
  if (LIFECYCLE_VIEW_IDS.has(viewId)) return show.status === viewId;
  if (viewId === 'open' || viewId === 'closing_soon') {
    // A draft, completed, or cancelled show is never "open" or "closing soon"
    // for entries, whatever its entry-window dates say.
    if (LIFECYCLE_VIEW_IDS.has(show.status)) return false;
    // The show's own entry state: the manager's own entry must not turn it into "submitted".
    const status = getEntryStatus(show);
    return viewId === 'open' ? status.status === 'accepting' : status.status === 'closing_soon';
  }
  return false;
}

/** Views that read the entry window; "Entry status" offers these, so "Show status" does not. */
const ENTRY_WINDOW_VIEW_IDS = new Set(['open', 'closing_soon']);

/**
 * The Filter button's "Show status" group (MYK9-3562): the lifecycle views with their counts. An
 * old `?status=open` or `closing_soon` link still narrows, so its value is listed while picked.
 */
export function buildShowStatusField(
  views: ListView[],
  status: string,
  onChange: (status: string) => void
): ListOptionsFilterField {
  const all = views.find(view => view.id === 'all');
  return {
    kind: 'options',
    key: 'showStatus',
    label: 'Show status',
    allOption: { label: 'All', ...(typeof all?.count === 'number' ? { count: all.count } : {}) },
    value: status === 'all' ? null : status,
    onChange: value => onChange(value ?? 'all'),
    options: views
      .filter(
        view => view.id !== 'all' && (!ENTRY_WINDOW_VIEW_IDS.has(view.id) || view.id === status)
      )
      .map(view => ({
        value: view.id,
        label: view.label,
        ...(typeof view.count === 'number' ? { count: view.count } : {}),
      })),
  };
}

/** Every built-in Managing view with its count over the secretary/admin's own shows. */
export function buildManagingViews(shows: Show[]): ListView[] {
  return MANAGING_VIEWS.map(view => ({
    id: view.id,
    label: view.label,
    count: shows.filter(show => matchesManagingView(show, view.id)).length,
  }));
}
