import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Users,
  ChevronDown,
  Plus,
  UserPlus,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { getDogBreedLabel, getDogDisplayName, Dog, User } from '@/types/dog-types';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { getPrimaryRole } from '@/context/authContextHelpers';
import { useRegistrationContext } from '@/hooks/useRegistrationContext';
import { useDebounce } from '@myk9/scoring-ui';
import { searchAllDogs, SEARCH_ALL_DOGS_LIMIT } from '@/services/database/dogs';
import { mapDatabaseDogsArray } from '@/services/mappers/dogMappers';
import { useEntryExhibitorId } from '@/features/registration/entryExhibitorContext';
import { useExhibitorRoster } from './useExhibitorRoster';
import { DogSearchInterface } from './DogSearchInterface';
import { AddDogPanel } from '@/components/panels/edit';
import { QuickCreateFlow } from './QuickCreateFlow';
import { useOpenQuickCreateOnArrival } from './useOpenQuickCreateOnArrival';
import { useCreatedInSession } from './CreatedInSessionContext';
import { VariableSizeList as List, type VariableSizeList } from 'react-window';
import { logger } from '@/services/LoggingService';
import {
  addDogSelection,
  addVisibleDogSelections,
  DOG_ROW_HEIGHT,
  DOG_TABLE_GRID,
  getDogRowHeight,
  defaultOwnerForSelection,
  filterAccessibleDogs,
  getDogEligibilityStatus,
  getRegistrationNumberLabel,
  getEmptyStateMessage,
  shouldListPeopleMatches,
  getRegistrationShownInRow,
  removeDogSelection,
  removeVisibleDogSelections,
} from './DogSelectionStepEnhanced.helpers';
import { Skeleton } from '@/components/common/SkeletonLoaders';
import { DogRow, type DogRowData } from './DogTableRow';
import { NoDogsMatchPeople } from './NoDogsMatchPeople';
import { DirectoryWaitsForApprovalNote } from '@/features/clubs/DirectoryWaitsForApprovalNote';

type SortColumn = 'callName' | 'breed' | 'owner' | 'regNumber';

const SortableHeader: React.FC<{
  column: SortColumn;
  label: string;
  sortColumn: SortColumn | null;
  sortDirection: 'asc' | 'desc';
  onSort: (column: SortColumn) => void;
}> = ({ column, label, sortColumn, sortDirection, onSort }) => {
  const isActive = sortColumn === column;
  return (
    <button
      type="button"
      className="flex items-center gap-1 cursor-pointer hover:text-foreground transition-colors"
      onClick={() => onSort(column)}
    >
      {label}
      {isActive ? (
        sortDirection === 'asc' ? (
          <ArrowUp className="h-3 w-3" />
        ) : (
          <ArrowDown className="h-3 w-3" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-30" />
      )}
    </button>
  );
};

interface DogSelectionStepProps {
  selectedDogs: string[];
  onSelectionChange: (dogIds: string[]) => void;
  offlineFirst?: boolean;
  /**
   * The show's sanctioning registry, already resolved through
   * `@/features/registries` by the caller (never a raw column read).
   * Null/undefined = not known yet; the copy then says "registration number".
   */
  showRegistryId?: string | null | undefined;
  /** `YYYY-MM-DD` show start, handed to Add Dog so its DOB warning judges age on show day. */
  showStartDate?: string | undefined;
  /** The show being entered; recorded on dogs and people created here (MYK9-1059). */
  createdFromShowId?: string | undefined;
}

export const DogSelectionStepEnhanced: React.FC<DogSelectionStepProps> = ({
  selectedDogs,
  onSelectionChange,
  offlineFirst = false,
  showRegistryId,
  showStartDate,
  createdFromShowId,
}) => {
  const registrationNumberLabel = getRegistrationNumberLabel(showRegistryId);
  const { dogs, isLoading: dogsLoading } = useDogStoreCompat();
  const { roles, canBulkOperations, canCreateExhibitor, getMaxDogsPerRegistration } =
    useRegistrationPermissions();
  const { workflowConfig } = useRegistrationContext();
  const createdInSession = useCreatedInSession();

  const [filteredDogs, setFilteredDogs] = useState<{ query: string; dogs: Dog[] }>({
    query: '',
    dogs: [],
  });
  const [showDogDialog, setShowDogDialog] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filtersApplied, setFiltersApplied] = useState(false);
  const [sortColumn, setSortColumn] = useState<SortColumn | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const normalizedSearchQuery = searchQuery.trim().toLowerCase();
  const debouncedSearchQuery = useDebounce(normalizedSearchQuery, 300);

  const handleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        // Third click clears sort
        setSortColumn(null);
        setSortDirection('asc');
      }
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  // No ownership narrowing here: the roster this reads is already scoped
  // server-side for the viewer's role (MYK9-537). See the helper's comment.
  const accessibleDogs = useMemo(() => filterAccessibleDogs(dogs), [dogs]);

  const canCreateNew = workflowConfig?.features?.createNew && canCreateExhibitor;
  const [showQuickCreateFlow, setShowQuickCreateFlow] = useOpenQuickCreateOnArrival(!!canCreateNew);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const exhibitorRoster = useExhibitorRoster(useEntryExhibitorId(), dogs);

  // Server-side dog search for roles that can view all dogs (secretary, admin).
  // The locally replicated roster is capped at what one query returned, so a
  // secretary entering a mail-in registration needs to search the full system.
  // The debounced normalized term is the network query identity. Local rows
  // still clear immediately from `normalizedSearchQuery` below, while React
  // Query avoids issuing a request for every keystroke.
  // Offline there is no server to ask: the picker searches the dogs saved on this device and says
  // so, rather than firing a request that can only fail (MYK9-3137).
  const online = useIsOnline();
  const serverSearchEnabled =
    online && workflowConfig.features.advancedSearch && debouncedSearchQuery.length >= 2;
  const deviceOnlySearch =
    !online && workflowConfig.features.advancedSearch && normalizedSearchQuery.length >= 2;
  const serverSearchQuery = useQuery({
    queryKey: ['registration-dogs', 'search-all', debouncedSearchQuery],
    queryFn: ({ signal }) => searchAllDogs(debouncedSearchQuery, SEARCH_ALL_DOGS_LIMIT, signal),
    enabled: serverSearchEnabled,
    retry: false,
    staleTime: 0,
  });

  // A production QueryClient may provide placeholderData from the previous
  // key. It is never valid for the current applied search, so discard it until
  // the debounced key and the result are both current.
  const serverSearchIsCurrent =
    serverSearchEnabled && debouncedSearchQuery === normalizedSearchQuery;
  const serverSearchHasCurrentData = serverSearchIsCurrent && !serverSearchQuery.isPlaceholderData;
  const serverSearchResult = serverSearchHasCurrentData ? serverSearchQuery.data : undefined;
  const serverSearchError = serverSearchHasCurrentData ? serverSearchResult?.error : undefined;
  const currentQueryError = serverSearchHasCurrentData ? serverSearchQuery.error : undefined;
  const serverDogs = useMemo(
    () =>
      serverSearchError || currentQueryError
        ? []
        : mapDatabaseDogsArray(serverSearchResult?.data ?? []),
    [currentQueryError, serverSearchError, serverSearchResult]
  );
  const isServerSearching =
    workflowConfig.features.advancedSearch &&
    (normalizedSearchQuery !== debouncedSearchQuery || serverSearchQuery.isFetching);
  // MYK9-90: true when the system-wide search FAILED, as opposed to succeeding
  // with no matches. `searchAllDogs` resolves with `{ data: [], error }` rather
  // than rejecting, so the failure is invisible unless `error` is read here —
  // and a secretary who cannot tell "backend is down" from "no such dog" will
  // create a duplicate dog record.
  const serverSearchFailed =
    serverSearchIsCurrent && Boolean(serverSearchError || currentQueryError);
  const serverHitLimit =
    serverSearchError || currentQueryError ? false : (serverSearchResult?.hitLimit ?? false);

  // Combined dog set passed to DogSearchInterface: locally-accessible dogs
  // (owned / club-scoped) plus any server-search results, de-duplicated by id.
  const searchableDogs = useMemo(() => {
    // "Add entry for <exhibitor>": until the secretary types, offer that person's dogs.
    if (exhibitorRoster.dogs && normalizedSearchQuery === '') return exhibitorRoster.dogs;
    if (!workflowConfig.features.advancedSearch) return accessibleDogs;
    if (serverDogs.length === 0) return accessibleDogs;
    const seen = new Set(accessibleDogs.map(d => d.id));
    const extras = serverDogs.filter(d => !seen.has(d.id));
    return [...accessibleDogs, ...extras];
  }, [
    accessibleDogs,
    serverDogs,
    workflowConfig.features.advancedSearch,
    exhibitorRoster.dogs,
    normalizedSearchQuery,
  ]);

  // MYK9-2647: Dog Only starts on the owner of the dogs already selected, when they share one.
  // A selected dog this device cannot place leaves it empty rather than guessing.
  const defaultOwnerId = useMemo(
    () => defaultOwnerForSelection(selectedDogs, [...dogs, ...searchableDogs]) || undefined,
    [selectedDogs, dogs, searchableDogs]
  );

  const unsortedDogs = useMemo(
    () =>
      workflowConfig.features.advancedSearch && filteredDogs.query === normalizedSearchQuery
        ? filteredDogs.dogs
        : workflowConfig.features.advancedSearch
          ? []
          : accessibleDogs,
    [accessibleDogs, filteredDogs, normalizedSearchQuery, workflowConfig.features.advancedSearch]
  );

  const handleDogsFiltered = useCallback(
    (dogs: Dog[]) => setFilteredDogs({ query: normalizedSearchQuery, dogs }),
    [normalizedSearchQuery]
  );

  const listRef = useRef<VariableSizeList<DogRowData>>(null);
  const visibleDogs = useMemo(() => {
    if (!sortColumn) return unsortedDogs;
    const sorted = [...unsortedDogs].sort((a, b) => {
      let aVal = '';
      let bVal = '';
      switch (sortColumn) {
        case 'callName':
          aVal = getDogDisplayName(a).toLowerCase();
          bVal = getDogDisplayName(b).toLowerCase();
          break;
        case 'breed':
          aVal = getDogBreedLabel(a).toLowerCase();
          bVal = getDogBreedLabel(b).toLowerCase();
          break;
        case 'owner':
          aVal = (a.ownerName || a.owner?.name || '').toLowerCase();
          bVal = (b.ownerName || b.owner?.name || '').toLowerCase();
          break;
        case 'regNumber':
          // The number the row SHOWS, so the sort matches what she reads (MYK9-619).
          aVal = (
            getRegistrationShownInRow(a, showRegistryId)?.registrationNumber || ''
          ).toLowerCase();
          bVal = (
            getRegistrationShownInRow(b, showRegistryId)?.registrationNumber || ''
          ).toLowerCase();
          break;
      }
      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
    return sorted;
  }, [unsortedDogs, sortColumn, sortDirection, showRegistryId]);

  const handleQuickCreateFlowCompleted = (exhibitor: User, newDogs: Dog[]) => {
    logger.debug('Quick create flow completed:', 'shows', { data: { exhibitor, dogs: newDogs } });
    const newDogIds = newDogs.map(dog => dog.id);
    onSelectionChange([...selectedDogs, ...newDogIds]);
  };

  const handleDogCreated = (dog: Dog, options?: { existing?: boolean }) => {
    logger.debug('Dog created:', 'shows', { data: dog });
    if (!options?.existing) createdInSession?.recordDogCreated(dog);
    onSelectionChange([...selectedDogs, dog.id]);
  };

  const handleDogToggle = (dogId: string) => {
    const maxDogs = getMaxDogsPerRegistration();
    if (selectedDogs.includes(dogId)) {
      onSelectionChange(removeDogSelection(selectedDogs, dogId));
    } else {
      onSelectionChange(addDogSelection(selectedDogs, dogId, maxDogs));
    }
  };

  const handleBulkSelect = (action: 'all' | 'none' | 'eligible') => {
    if (!canBulkOperations) return;
    switch (action) {
      case 'all': {
        const maxDogs = getMaxDogsPerRegistration();
        const eligibleIds = visibleDogs
          .filter(dog => getDogEligibilityStatus(dog).eligible)
          .map(dog => dog.id);
        onSelectionChange(addVisibleDogSelections(selectedDogs, eligibleIds, maxDogs));
        break;
      }
      case 'none':
        onSelectionChange([]);
        break;
      case 'eligible': {
        const eligibleOnly = visibleDogs
          .filter(dog => getDogEligibilityStatus(dog).eligible)
          .map(dog => dog.id);
        onSelectionChange(
          addVisibleDogSelections(selectedDogs, eligibleOnly, getMaxDogsPerRegistration())
        );
        break;
      }
    }
  };

  const handleSelectAllToggle = () => {
    const eligible = visibleDogs.filter(d => getDogEligibilityStatus(d).eligible);
    const allSelected = eligible.length > 0 && eligible.every(d => selectedDogs.includes(d.id));
    const eligibleIds = eligible.map(d => d.id);
    if (allSelected) {
      onSelectionChange(removeVisibleDogSelections(selectedDogs, eligibleIds));
    } else {
      const maxDogs = getMaxDogsPerRegistration();
      onSelectionChange(addVisibleDogSelections(selectedDogs, eligibleIds, maxDogs));
    }
  };

  const eligibleVisible = visibleDogs.filter(d => getDogEligibilityStatus(d).eligible);

  // react-window caches row sizes, so drop the cache whenever the rows change.
  const rowHeights = useMemo(
    () => visibleDogs.map(d => getDogRowHeight(getDogEligibilityStatus(d).eligible)),
    [visibleDogs]
  );
  useEffect(() => {
    listRef.current?.resetAfterIndex(0);
  }, [rowHeights]);
  const allEligibleSelected =
    eligibleVisible.length > 0 && eligibleVisible.every(d => selectedDogs.includes(d.id));

  // INTENT: the creation dialogs are siblings of the dog list, never children
  // of it. The list re-enters `dogsLoading` on its own schedule — a new
  // useDogsQuery cache key from the RBAC poll, or createMutation.isPending
  // folded into useDogStoreCompat's isLoading — and an early `return` above
  // these would unmount an Add Dog wizard the user is halfway through,
  // silently resetting it to the first tab with an empty form.
  //
  // Rendering them in every branch is NOT enough: three different top-level
  // trees reconcile as different elements, which remounts the dialogs anyway.
  // They must hold a STABLE position in a STABLE parent, so this component
  // returns one fragment whose second child is always these dialogs and whose
  // first child is the swappable body. Do not reintroduce an early `return`.
  const creationDialogs = (
    <>
      <QuickCreateFlow
        open={showQuickCreateFlow}
        onOpenChange={setShowQuickCreateFlow}
        onFlowCompleted={handleQuickCreateFlowCompleted}
        mode="batch"
        showStartDate={showStartDate}
        createdFromShowId={createdFromShowId}
        defaultRegistryId={showRegistryId}
        offlineFirst={offlineFirst}
        returnFocusFallbackRef={searchInputRef}
      />
      <AddDogPanel
        showStartDate={showStartDate}
        createdFromShowId={createdFromShowId}
        defaultRegistryId={showRegistryId}
        open={showDogDialog}
        defaultOwnerId={defaultOwnerId}
        userRole={getPrimaryRole(roles)}
        onClose={() => setShowDogDialog(false)}
        onDogCreated={handleDogCreated}
        offlineFirst={offlineFirst}
      />
    </>
  );

  const renderBody = () => {
    if (dogsLoading) {
      return (
        <div role="status" aria-label="Loading dogs" className="space-y-4 py-2">
          <div className="space-y-2">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-24 rounded-lg" />
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="mb-4">
          <h3 className="text-lg font-semibold">Choose dogs to enter</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Search and filter to find dogs, then select which ones to register.
            {` (Max: ${getMaxDogsPerRegistration()} dogs)`}
          </p>
          {exhibitorRoster.dogs && (
            <p className="mt-1 text-sm font-medium" data-testid="exhibitor-entry-notice">
              {`Adding entries for ${exhibitorRoster.ownerName ?? 'this exhibitor'}. They join the same entry form. Search to enter a different dog.`}
            </p>
          )}
        </div>

        {/* Unified search + list card */}
        <Card>
          <CardContent className="p-0">
            {/* Search section */}
            {workflowConfig.features.advancedSearch && (
              <div className="p-4 pb-0">
                <DogSearchInterface
                  dogs={searchableDogs}
                  searchQuery={searchQuery}
                  onDogsFiltered={handleDogsFiltered}
                  onSearchQueryChange={setSearchQuery}
                  onFiltersAppliedChange={setFiltersApplied}
                  showQuickFilters={true}
                  showAdvancedFilters={true}
                  placeholder={`Search all dogs by name, owner, breed, or ${registrationNumberLabel}...`}
                  inputRef={searchInputRef}
                />
              </div>
            )}

            {/* Actions bar + count */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-border">
              <div className="flex flex-wrap gap-2">
                {canBulkOperations && visibleDogs.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="touch">
                        <Users className="h-4 w-4 mr-2" />
                        Bulk Select
                        <ChevronDown className="h-4 w-4 ml-2" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onClick={() => handleBulkSelect('eligible')}>
                        Select All Eligible
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleBulkSelect('all')}>
                        Select All Visible
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => handleBulkSelect('none')}>
                        Clear Selection
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                {canCreateNew && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="touch">
                        <Plus className="h-4 w-4 mr-2" />
                        Create New
                        <ChevronDown className="h-4 w-4 ml-2" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onClick={() => setShowQuickCreateFlow(true)}>
                        <UserPlus className="h-4 w-4 mr-2" />
                        Exhibitor & Dog(s)
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setShowDogDialog(true)}>
                        <Plus className="h-4 w-4 mr-2" />
                        Dog Only
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              <div className="text-sm text-muted-foreground">
                {visibleDogs.length} dog{visibleDogs.length !== 1 ? 's' : ''}
                {serverHitLimit && (
                  <span className="ml-2 text-xs text-warning ">
                    (showing top {SEARCH_ALL_DOGS_LIMIT} — refine your search for more)
                  </span>
                )}
                {selectedDogs.length > 0 && (
                  <span className="ml-2 font-medium text-primary">
                    &bull; {selectedDogs.length} selected
                  </span>
                )}
              </div>
            </div>

            {/* System-wide search failed. Rendered OUTSIDE the results/empty
              ternary on purpose: locally-owned dogs can still match while the
              server search is broken, and in that case the list looks healthy
              but is silently incomplete. A secretary who reads "no dogs found"
              during an outage will create a duplicate dog record. */}
            {deviceOnlySearch && (
              <p
                role="status"
                data-testid="dog-search-device-only"
                className="mb-3 rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground"
              >
                No internet. Searching only the dogs saved on this laptop. A dog that is not saved
                here will not appear.
                {offlineFirst &&
                  canCreateNew &&
                  ' Add it as a new dog and it will be checked when you reconnect.'}
              </p>
            )}

            {serverSearchFailed && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-medium">Dog search is unavailable right now.</p>
                  <p>
                    These results cover only dogs already loaded on this device — the system-wide
                    search could not be reached, so a dog that exists may not appear. Try again
                    before creating a new dog record.
                  </p>
                </div>
              </div>
            )}

            {/* Dense secretary data table — scroll horizontally on small screens
              instead of crushing the six columns. The min-width keeps the grid
              template legible; the outer container scrolls. Only the populated
              table gets the min-width wrapper — the empty/searching state stays
              full-width so phones don't get a phantom horizontal scrollbar. */}
            {visibleDogs.length > 0 ? (
              <div className="overflow-x-auto">
                <div className="min-w-[640px]">
                  {/* Table header */}
                  <div
                    style={DOG_TABLE_GRID}
                    className="grid items-center gap-x-3 px-3 py-2 bg-muted/50 text-xs font-medium text-muted-foreground uppercase tracking-wide border-b border-border select-none"
                  >
                    <Checkbox
                      checked={allEligibleSelected}
                      onCheckedChange={handleSelectAllToggle}
                      className="shrink-0"
                    />
                    <SortableHeader
                      column="callName"
                      label="Call Name"
                      sortColumn={sortColumn}
                      sortDirection={sortDirection}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      column="breed"
                      label="Breed"
                      sortColumn={sortColumn}
                      sortDirection={sortDirection}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      column="owner"
                      label="Owner"
                      sortColumn={sortColumn}
                      sortDirection={sortDirection}
                      onSort={handleSort}
                    />
                    <span>Org</span>
                    <SortableHeader
                      column="regNumber"
                      label="Registration number"
                      sortColumn={sortColumn}
                      sortDirection={sortDirection}
                      onSort={handleSort}
                    />
                  </div>

                  {/* Dog list */}
                  <List
                    ref={listRef}
                    height={Math.min(
                      rowHeights.reduce((sum, h) => sum + h, 0),
                      440
                    )}
                    width="100%"
                    itemCount={visibleDogs.length}
                    itemSize={index => rowHeights[index] ?? DOG_ROW_HEIGHT}
                    itemData={{
                      dogs: visibleDogs,
                      selectedDogs,
                      onToggle: handleDogToggle,
                      getDogEligibilityStatus,
                      showRegistryId,
                    }}
                  >
                    {DogRow}
                  </List>
                </div>
              </div>
            ) : (
              <div className="text-center py-8">
                {isServerSearching ? (
                  <p className="text-muted-foreground">Searching…</p>
                ) : serverSearchFailed ? (
                  // Must NOT claim "no dogs found" — that is the exact conflation
                  // the alert above exists to prevent.
                  <p className="text-muted-foreground">
                    Search could not be completed. See the message above.
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    {getEmptyStateMessage(
                      searchQuery,
                      filtersApplied,
                      workflowConfig.features.advancedSearch,
                      registrationNumberLabel
                    )}
                  </p>
                )}
                {workflowConfig.features.advancedSearch && (
                  <DirectoryWaitsForApprovalNote className="mt-2" />
                )}
                {shouldListPeopleMatches({
                  advancedSearch: workflowConfig.features.advancedSearch,
                  serverSearchHasCurrentData,
                  serverSearchFailed,
                  isServerSearching,
                  filtersApplied,
                }) && (
                  <NoDogsMatchPeople
                    query={normalizedSearchQuery}
                    onDogCreated={handleDogCreated}
                    showStartDate={showStartDate}
                    createdFromShowId={createdFromShowId}
                    defaultRegistryId={showRegistryId}
                    offlineFirst={offlineFirst}
                  />
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Selection summary */}
        {selectedDogs.length > 0 && (
          <div className="p-3 bg-primary/10 rounded-lg">
            <p className="text-sm font-medium">
              {selectedDogs.length} dog{selectedDogs.length > 1 ? 's' : ''} selected
              {selectedDogs.length >= getMaxDogsPerRegistration() && (
                <span className="ml-2 text-yellow-600">(Maximum reached)</span>
              )}
            </p>
          </div>
        )}
      </div>
    );
  };

  // Stable shape: body swaps at child 0, the dialogs never move from child 1.
  return (
    <>
      {renderBody()}
      {creationDialogs}
    </>
  );
};
