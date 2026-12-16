import { Button } from '@/components/ui/button';
import {
  isEmptySavedSearch,
  isSameSavedSearch,
  pickSavedFields,
  type SavedBrowseSearch,
} from '@/hooks/useSavedBrowseSearch';
import type { ShowFilters } from '@/hooks/useBrowseShowsFilters';

interface SavedSearchBarProps {
  filters: ShowFilters;
  /** Distance is inert without a location, so it never counts as set, saved or applied. */
  hasLocation: boolean;
  saved: SavedBrowseSearch | null;
  /** Receives the saveable fields as the visitor sees them (inert distance already dropped). */
  onSave: (search: SavedBrowseSearch) => void;
  onUseSaved: (saved: SavedBrowseSearch) => void;
  onForget: () => void;
}

/**
 * One quiet row under the Find Shows filter bar (MYK9-3112): keep the current
 * filters as "my search", bring them back in one tap, or let them go. Renders
 * nothing when there is nothing to offer.
 *
 * Three questions, each answered once:
 * - what is set now (`current`) and what would be applied (`usable`), both with
 *   inert distance dropped;
 * - can it be saved: only the four saveable fields decide this, never text or club;
 * - is it showing: the fields match AND text and club are clear, or the list is
 *   narrower than the saved search.
 */
export function SavedSearchBar({
  filters,
  hasLocation,
  saved,
  onSave,
  onUseSaved,
  onForget,
}: SavedSearchBarProps) {
  const visible = (search: SavedBrowseSearch): SavedBrowseSearch =>
    hasLocation ? search : { ...search, radius: 'all' };
  const current = visible(pickSavedFields(filters));
  const usable = saved ? visible(saved) : null;
  const hasUsableSaved = usable !== null && !isEmptySavedSearch(usable);
  const fieldsMatch = usable !== null && isSameSavedSearch(current, usable);

  const canSave = !isEmptySavedSearch(current) && !fieldsMatch;
  const matchesSaved =
    hasUsableSaved && fieldsMatch && filters.search === '' && filters.club === 'all';
  const canUse = hasUsableSaved && !matchesSaved;

  if (!saved && !canSave) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="saved-search">
      {matchesSaved && <span className="text-muted-foreground">Showing your saved search</span>}
      {canUse && usable && (
        <Button variant="link" className="min-h-11 px-0" onClick={() => onUseSaved(usable)}>
          Use my saved search
        </Button>
      )}
      {canSave && (
        <Button variant="link" className="min-h-11 px-0" onClick={() => onSave(current)}>
          {saved ? 'Replace saved search' : 'Save this search'}
        </Button>
      )}
      {saved && (
        <Button variant="link" className="min-h-11 px-0 text-muted-foreground" onClick={onForget}>
          Forget saved search
        </Button>
      )}
    </div>
  );
}
