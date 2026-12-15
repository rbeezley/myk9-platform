import { Button } from '@/components/ui/button';
import {
  isSameSavedSearch,
  pickSavedFields,
  type SavedBrowseSearch,
} from '@/hooks/useSavedBrowseSearch';
import type { ShowFilters } from '@/hooks/useBrowseShowsFilters';

interface SavedSearchBarProps {
  filters: ShowFilters;
  saved: SavedBrowseSearch | null;
  onSave: () => void;
  onUseSaved: (saved: SavedBrowseSearch) => void;
  onForget: () => void;
}

/**
 * One quiet row under the Find Shows filter bar (MYK9-3112): keep the current
 * filters as "my search", bring them back in one tap, or let them go. Renders
 * nothing when there is nothing to offer.
 */
export function SavedSearchBar({
  filters,
  saved,
  onSave,
  onUseSaved,
  onForget,
}: SavedSearchBarProps) {
  const current = pickSavedFields(filters);
  const matchesSaved = saved !== null && isSameSavedSearch(current, saved);
  const canSave =
    !matchesSaved &&
    (current.discipline !== 'all' ||
      current.entryStatus !== 'all' ||
      current.radius !== 'all' ||
      current.month !== 'all');

  if (!saved && !canSave) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="saved-search">
      {matchesSaved && <span className="text-muted-foreground">Showing your saved search</span>}
      {saved && !matchesSaved && (
        <Button variant="link" className="h-auto px-0" onClick={() => onUseSaved(saved)}>
          Use my saved search
        </Button>
      )}
      {canSave && (
        <Button variant="link" className="h-auto px-0" onClick={onSave}>
          {saved ? 'Replace saved search' : 'Save this search'}
        </Button>
      )}
      {saved && (
        <Button variant="link" className="h-auto px-0 text-muted-foreground" onClick={onForget}>
          Forget saved search
        </Button>
      )}
    </div>
  );
}
