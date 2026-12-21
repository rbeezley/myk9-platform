import React, { useState, useMemo, useEffect, type Ref } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import type { Dog } from '@/types/dog-types';
import { matchesDogSearch } from './dogSearchMatch';

import { DogSearchFilters } from './DogSearchFilters';
import {
  EMPTY_DOG_FILTERS,
  applyDogFilters,
  countAppliedDogFilters,
  type DogFilterSelection,
} from './dogSearchFilterState';

interface DogSearchInterfaceProps {
  dogs: Dog[];
  /** Canonical search text owned by the server-backed picker. */
  searchQuery?: string;
  onDogsFiltered: (filteredDogs: Dog[]) => void;
  onSearchQueryChange?: (query: string) => void;
  /** Whether any Filter-menu value is ticked, so an empty list can say why. */
  onFiltersAppliedChange?: (applied: boolean) => void;
  placeholder?: string;
  /** The search box, for a caller that hands focus back to it (MYK9-3326). */
  inputRef?: Ref<HTMLInputElement> | undefined;
  showQuickFilters?: boolean;
  showAdvancedFilters?: boolean;
  className?: string;
}

export const DogSearchInterface: React.FC<DogSearchInterfaceProps> = ({
  dogs,
  searchQuery: controlledSearchQuery,
  onDogsFiltered,
  onSearchQueryChange,
  onFiltersAppliedChange,
  placeholder = 'Search by call name, breed, owner, or registration number...',
  inputRef,
  showQuickFilters = true,
  showAdvancedFilters = true,
  className = '',
}) => {
  const [selection, setSelection] = useState<DogFilterSelection>(EMPTY_DOG_FILTERS);
  const [localSearchQuery, setLocalSearchQuery] = useState('');

  // The parent owns this value when the picker is backed by a server search.
  // Every search-facing surface reads this one value so the input, chip,
  // and visible rows cannot drift across query generations.
  const isSearchControlled = controlledSearchQuery !== undefined;
  const searchQuery = isSearchControlled ? controlledSearchQuery : localSearchQuery;
  const normalizedSearchQuery = searchQuery.trim().toLowerCase();

  const updateSearchQuery = (query: string) => {
    if (!isSearchControlled) setLocalSearchQuery(query);
    onSearchQueryChange?.(query);
  };

  const filteredDogs = useMemo(() => {
    const narrowed = applyDogFilters(dogs, selection);
    return normalizedSearchQuery
      ? narrowed.filter(dog => matchesDogSearch(dog, normalizedSearchQuery))
      : narrowed;
  }, [dogs, normalizedSearchQuery, selection]);

  useEffect(() => {
    onDogsFiltered(filteredDogs);
  }, [filteredDogs, onDogsFiltered]);

  const filtersApplied = countAppliedDogFilters(selection) > 0;
  useEffect(() => {
    onFiltersAppliedChange?.(filtersApplied);
  }, [filtersApplied, onFiltersAppliedChange]);

  return (
    <div className={`space-y-3 ${className}`}>
      {/* Search Input — filters as you type; no search-history dropdown (MYK9-736). */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
        <Input
          ref={inputRef}
          placeholder={placeholder}
          value={searchQuery}
          onChange={e => updateSearchQuery(e.target.value)}
          className="pl-10 pr-10 border border-border"
        />
        {searchQuery && (
          <Button
            variant="ghost"
            size="sm"
            className="absolute right-1 top-1/2 transform -translate-y-1/2 h-8 w-8 p-0"
            aria-label="Clear dog search"
            onClick={() => updateSearchQuery('')}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <DogSearchFilters
        dogs={dogs}
        selection={selection}
        onSelectionChange={setSelection}
        showRegistrationFilter={showQuickFilters}
        showDetailFilters={showAdvancedFilters}
        searchQuery={searchQuery}
        onClearAll={() => {
          setSelection(EMPTY_DOG_FILTERS);
          updateSearchQuery('');
        }}
      />
    </div>
  );
};
