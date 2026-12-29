import React, { useState, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate, useParams } from 'react-router-dom';
import { DogsSplitLayout } from '@/components/dogs/browse/DogsSplitLayout';
import { DOGS_LAYOUT_ID, NAME_LIST_SIZE } from '@/components/layout/nameListSize';
import { SelectModeButton } from '@/components/layout/SelectModeButton';
import { useSelectMode } from '@/components/layout/useSelectMode';
import { Button } from '@/components/ui/button';
import { Plus, PawPrint } from 'lucide-react';
import { useAuthContext, getPrimaryRole } from '@/hooks/useAuthContext';
import { useCurrentUserPersonId, useRosterIsOwnDogsOnly } from '@/hooks/useRoleBasedData';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import { useRBAC } from '@/hooks/useRBAC';
import { useBrowseDogsData } from '@/hooks/useBrowseDogsData';
import { useBulkSelection } from '@/hooks/useBulkSelection';
import { DogsCompactList, DogsGridView, DogsTableView } from '@/components/dogs/browse';
import { DogsBulkActionsBar } from '@/components/dogs/browse/DogsBulkActionsBar';
import { DogsListHeading } from '@/components/dogs/browse/DogsListHeading';
import { useOpenFirstDog } from '@/components/dogs/browse/useOpenFirstDog';
import {
  activeDogViewId,
  buildDogViews,
  dogViewFilters,
} from '@/components/dogs/browse/dogBrowseViews';
import { DEFAULT_DOG_FILTERS, type DogFilters } from '@/components/dogs/browse/dogBrowseFilters';
import { filtersQueryString } from '@/hooks/urlFilters';
import { BrowseDogsSkeleton } from '@/components/common/SkeletonLoaders';
import { AddDogPanel } from '@/components/panels/edit';
import type { Dog as DogType } from '@/types/dog-types';
import { useViewPreference } from '@/hooks/useViewPreference';
import { defaultListView } from '@/utils/defaultListView';
import { usePageExportAction } from '@/features/actions/pageEditTarget';
import { exportRowsCsv } from '@/utils/downloadCsv';
import { dogExportHeaders, dogExportRows } from '@/components/dogs/browse/dogsExport';
import { UserRole } from '@/types/auth-types';

// Shared primitives
import { PageShell } from '@/components/common/PageShell';
import { ErrorState } from '@/components/common/ErrorState';
import { EmptyState } from '@/components/common/EmptyState';
import { ListPagination } from '@/components/common/ListPagination';
import {
  ListEmptyState,
  ListFilterBar,
  ListResultLine,
  ListToolbarLayout,
  ListViewTabs,
  ListViewToggle,
} from '@/components/list-toolkit';
import { resolveCreateGates } from '@/features/actions/createGates';
import {
  DIRECTORY_WAITS_FOR_APPROVAL_TEXT,
  useDirectoryWaitsForApproval,
} from '@/features/clubs/directoryWaitsForApproval';
import { withEntryDogContext } from '@/features/registration/entryDogContext';

const DOG_NOUN = ['dog', 'dogs'] as const;

/**
 * One pagination contract per dataset, not one per view mode (MYK9-218). The
 * table paginates at 25 through `DataTable`'s own default; the card view used
 * to render the whole roster, so a secretary who preferred cards silently lost
 * the ceiling the table gave them and an exhibitor on a phone mounted a card
 * per dog to look at three.
 */
const CARD_PAGE_SIZE = 25;

interface BrowseDogsPageProps {
  /**
   * What fills the right pane (the open dog, or a "select a dog" prompt). Only passed on a wide
   * screen (see `DogsMasterDetailPage`); the list then narrows to a compact one.
   */
  detail?: React.ReactNode;
}

const BrowseDogsPage: React.FC<BrowseDogsPageProps> = ({ detail = null }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { id: selectedId } = useParams<{ id: string }>();

  const { getUserRoles, userWithRoles, hasRole } = useAuthContext();
  // Exhibitor-only users see their own roster; secretaries/admins see all dogs.
  // NOTE: this drives the page's chrome (title, card-only view, placeholder),
  // and it is NOT the same question as "is this roster only my own dogs" —
  // see `ownDogsOnly` below.
  const isExhibitorOnly = getPrimaryRole(getUserRoles()) === UserRole.EXHIBITOR;
  const directoryWaits = useDirectoryWaitsForApproval();
  // The predicate `useRoleBasedDogs` itself scopes the roster with, so anything
  // that renders differently because "these are all mine" stays in step with
  // the data instead of re-deriving it from a role (MYK9-219 review).
  const ownDogsOnly = useRosterIsOwnDogsOnly();
  const [viewMode, setViewMode] = useViewPreference('dogs', defaultListView(!isExhibitorOnly));
  // From the URL, not seeded once: beside an open dog this page stays mounted, so the Add Dog
  // shortcut (`/dogs?add=true`) must open the panel on a page that is already showing.
  const showCreateDogPanel = searchParams.get('add') === 'true';
  const [cardPage, setCardPage] = useState(1);

  const currentUserPersonId = useCurrentUserPersonId();
  // The roster filter reads the cached pairing too (`useRoleBasedDogs`), so the guard below must
  // accept it; `currentUserPersonId` itself stays confirmed-only because Add Dog writes it.
  const readerPersonId = useEntriesPersonId();
  const { hasPermission, isLoading: rbacLoading, refresh: refreshRbac } = useRBAC();

  const {
    dogs,
    filteredDogs,
    isLoading,
    hasError,
    handleRetry,
    filters,
    setFilters,
    hasActiveFilters,
    clearAllFilters,
  } = useBrowseDogsData();
  // An empty roster has nothing to put beside a list (a first-time exhibitor would see an empty
  // pane and a prompt for dogs that do not exist), unless a dog is already open.
  const splitCapable = detail !== null && (dogs.length > 0 || Boolean(selectedId));

  // `useRoleBasedDogs` returns [] until `userWithRoles` resolves, while
  // `isLoading` tracks only the dogs query. Without this the page reaches
  // "No dogs yet" with a full roster in IndexedDB — and on a cold offline boot
  // roles settle at [] permanently (see the MYK9-200 note in CLAUDE.md), so
  // that false empty state is terminal rather than a flash.
  // An own-dogs roster also needs the viewer's person id: roles can resolve from the device cache
  // while the person pairing has not, and `useRoleBasedDogs` then returns [] — which must read
  // as "can't confirm", never as "No dogs yet" (MYK9-1493).
  const identityResolved =
    Boolean(userWithRoles) && (!ownDogsOnly || Boolean(currentUserPersonId ?? readerPersonId));
  const isResolvingIdentity = !identityResolved && (rbacLoading || isLoading);

  // The unresolved-identity state is caused by RBAC, not by the dogs query, so
  // its retry has to re-run the RBAC lookup as well — refetching the dog store
  // alone would land the user back on the same screen.
  const retryIdentity = useCallback(() => {
    void refreshRbac();
    handleRetry();
  }, [refreshRbac, handleRetry]);

  const canCreateDogs =
    !rbacLoading && resolveCreateGates({ hasRole, hasPermission }).canCreateDogs;
  // Bulk selection/actions gated the same coarse way as the rest of this page
  // (management-capable roles, not exhibitor-only roster view). No per-action
  // RBAC — see design.md decision D1.
  const canBulkManageDogs = !rbacLoading && !isExhibitorOnly && hasPermission('dog:update');
  // The whole-list export the table's own button used to be: staff, something to export. Offered
  // in the table view and in the split, where the view toggle is hidden and a saved "cards" view
  // would otherwise strand it.
  usePageExportAction({
    id: 'dogs',
    enabled: !isExhibitorOnly && (viewMode === 'table' || splitCapable) && filteredDogs.length > 0,
    run: () =>
      exportRowsCsv(
        'dogs',
        dogExportHeaders(!ownDogsOnly),
        dogExportRows(filteredDogs, !ownDogsOnly)
      ),
  });
  // Bulk Delete is site admin only (MYK9-934). soft_delete_dog admits the owner, a
  // co-owner or a site admin, and secretaries and club admins never delete a dog; only
  // the site admin passes for every dog in a roster selection. Not `dog:delete`: the
  // exhibitor role grants it, so it leaked to every secretary who also exhibits.
  const canDeleteDogs = !rbacLoading && getUserRoles().includes(UserRole.SITE_ADMIN);

  const dogSelection = useBulkSelection({
    items: filteredDogs,
    getItemId: (dog: DogType) => dog.id,
    pruneToItems: true,
  });
  const { selectMode, splitOpen, enterSelectMode, exitSelectMode, openRecord, buttonRef } =
    useSelectMode({
      splitCapable,
      clearSelection: dogSelection.clearSelection,
    });

  // Every filter change goes through here so the card view cannot be left
  // stranded on a page number the narrowed result set no longer has. Resetting
  // on the event rather than in an effect keeps the page a plain function of
  // what the user did.
  const applyFilters = useCallback(
    (update: (prev: DogFilters) => DogFilters) => {
      setCardPage(1);
      setFilters(update);
    },
    [setFilters]
  );

  const handleSearchChange = useCallback(
    (value: string) => applyFilters(prev => ({ ...prev, search: value })),
    [applyFilters]
  );

  const handleClearAllFilters = useCallback(() => {
    setCardPage(1);
    clearAllFilters();
  }, [clearAllFilters]);

  const dogViews = useMemo(() => buildDogViews(dogs), [dogs]);
  const activeViewId = activeDogViewId(filters);
  const handleSelectView = useCallback(
    (viewId: string) => applyFilters(prev => dogViewFilters(viewId, prev)),
    [applyFilters]
  );

  // Clamped rather than trusted: the roster can shrink underneath a page
  // number from a background sync as well as from a filter, and an out-of-range
  // page would render an empty grid over a non-empty result set.
  const cardTotalPages = Math.max(1, Math.ceil(filteredDogs.length / CARD_PAGE_SIZE));
  const safeCardPage = Math.min(Math.max(1, cardPage), cardTotalPages);
  const pagedDogs = useMemo(
    () => filteredDogs.slice((safeCardPage - 1) * CARD_PAGE_SIZE, safeCardPage * CARD_PAGE_SIZE),
    [filteredDogs, safeCardPage]
  );

  // The title describes the data scope, not the role-specific chrome. Staff
  // roles may retain table/management chrome while still receiving an own-dogs
  // roster, so deriving this from `isExhibitorOnly` would reintroduce the
  // My Dogs/Dogs mismatch (MYK9-237).
  const pageTitle = ownDogsOnly ? 'My Dogs' : 'Dogs';

  const filterQuery = filtersQueryString(filters, DEFAULT_DOG_FILTERS);
  // An empty roster's own empty state carries Add Dog, so the heading adds it only over a list.
  const listHeading = (asH1: boolean, extra?: React.ReactNode) => (
    <DogsListHeading
      title={pageTitle}
      asH1={asH1}
      extra={extra}
      onAddDog={canCreateDogs && dogs.length > 0 ? openCreateDogPanel : undefined}
    />
  );
  useOpenFirstDog({
    enabled: splitOpen,
    hold: showCreateDogPanel,
    selectedId,
    firstDogId: filteredDogs[0]?.id,
    filterQuery,
  });

  const openCreateDogPanel = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    params.set('add', 'true');
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  const closeCreateDogPanel = useCallback(() => {
    if (!searchParams.has('add')) return;
    const params = new URLSearchParams(searchParams);
    params.delete('add');
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleDogCreated = useCallback(
    (newDog: DogType) => {
      exitSelectMode();
      navigate(`/dogs/${newDog.id}`, { replace: true, state: { createdDog: newDog } });
    },
    [exitSelectMode, navigate]
  );

  // Select mode is only offered where the split exists, to staff (the exhibitor roster has no bulk
  // actions); the narrow page keeps its table/cards toggle.
  const showSelectMode = splitCapable && canBulkManageDogs;
  const selectAction = showSelectMode ? (
    <SelectModeButton
      selectMode={selectMode}
      onEnter={enterSelectMode}
      onExit={exitSelectMode}
      buttonRef={buttonRef}
      noun="dogs"
      purpose="act on several dogs or export"
    />
  ) : undefined;

  const renderCards = () => (
    <>
      {/* Driven by the predicate that scopes the DATA, not by a role guess:
          "am I looking at only my own dogs?" is exactly the question that
          decides whether an owner column carries information. `isExhibitorOnly`
          is the wrong test — a judge, steward or chairman also gets an
          own-dogs-only roster, and would otherwise read their own name on every
          card, which is the MYK9-219 bug verbatim. */}
      <DogsGridView dogs={pagedDogs} showOwner={!ownDogsOnly} />
      {/* `totalItems` is the whole filtered set, never `pagedDogs.length` —
          the control has to describe the set being paged, not the page. */}
      <ListPagination
        label="Dog list pagination"
        currentPage={safeCardPage}
        totalPages={cardTotalPages}
        pageSize={CARD_PAGE_SIZE}
        totalItems={filteredDogs.length}
        onPageChange={setCardPage}
      />
    </>
  );

  const renderContent = () => {
    // Identity never resolved (the offline-cold case). Saying "No dogs yet"
    // here would assert something we cannot know, and its "Add your first dog"
    // CTA would be wrong. Stay calm and offer the retry instead — offline is
    // normal, not an error.
    if (!identityResolved) {
      return (
        <EmptyState
          icon={PawPrint}
          title="We couldn't confirm your account"
          description="Your dogs are safe. Reconnect or try again to load them."
          action={{ label: 'Try again', onClick: retryIdentity }}
        />
      );
    }

    if (filteredDogs.length === 0) {
      return (
        <ListEmptyState
          icon={PawPrint}
          noun={DOG_NOUN}
          filtered={hasActiveFilters}
          onShowAll={handleClearAllFilters}
          description={
            isExhibitorOnly
              ? 'Add your first dog to start tracking titles, training, and health records.'
              : directoryWaits
                ? DIRECTORY_WAITS_FOR_APPROVAL_TEXT
                : 'No dogs are visible to you yet. Dogs added by any exhibitor, or by you, will show up here.'
          }
          action={
            canCreateDogs
              ? {
                  label: 'Add Dog',
                  onClick: openCreateDogPanel,
                  icon: Plus,
                }
              : null
          }
        />
      );
    }

    // Beside a dog the list is one compact line per dog; the table needs the full width, so it only
    // gets it in select mode. Unpaged on purpose: the pane scrolls, and a row is one link, where the
    // 25-per-page contract (MYK9-218) exists for the table's and the cards' mount cost.
    if (splitOpen) {
      return (
        <DogsCompactList
          dogs={filteredDogs}
          selectedId={selectedId}
          showOwner={!ownDogsOnly}
          filterQuery={filterQuery}
        />
      );
    }

    // My Dogs is card-only for exhibitors (design.md D3) — the table view and
    // its toggle are a secretary/admin affordance only.
    if (isExhibitorOnly) {
      return renderCards();
    }

    switch (selectMode ? 'table' : viewMode) {
      case 'table':
        return (
          <DogsTableView
            dogs={filteredDogs}
            selection={canBulkManageDogs ? dogSelection : undefined}
            // Same predicate as the card view. This is the branch a judge,
            // steward or chairman actually lands on — `isExhibitorOnly` is
            // false for them, so `useViewPreference` defaults them to the
            // table — and without this the MYK9-219 fix never reaches them.
            showOwner={!ownDogsOnly}
            {...(splitCapable
              ? {
                  onOpenDog: (dog: DogType) => openRecord(`/dogs/${dog.id}`),
                }
              : {})}
          />
        );
      case 'cards':
      default:
        return renderCards();
    }
  };

  const skeleton = (
    <BrowseDogsSkeleton viewMode={isExhibitorOnly || viewMode === 'cards' ? 'grid' : 'table'} />
  );
  const loadError = <ErrorState message="We couldn't load your dogs." onRetry={handleRetry} />;
  // Beside an open dog, an empty roster that is loading or failed fills the list pane only: the
  // split stays mounted, so the open dog is never unmounted by, or remounted into, a list that is
  // still settling.
  const emptyListStatus =
    splitCapable && dogs.length === 0
      ? isLoading || isResolvingIdentity
        ? skeleton
        : hasError
          ? loadError
          : null
      : null;

  return (
    <PageShell {...(splitOpen ? { maxWidth: 'max-w-[110rem]' } : {})}>
      {!emptyListStatus && (isLoading || isResolvingIdentity) && dogs.length === 0 && skeleton}

      {/* A failed refresh keeps the cached rows (and the open dog beside them) and says so inline;
          the full error state is for when there is nothing to show. */}
      {!emptyListStatus && hasError && !isLoading && dogs.length === 0 && loadError}

      {(emptyListStatus ||
        (!isLoading && !isResolvingIdentity && !(hasError && dogs.length === 0))) && (
        <>
          {/* The title and trail live in the detail column. Only with no detail beside it (an
              empty roster, select mode, a phone) does the list carry the page's one h1. */}
          {!splitOpen && listHeading(true)}

          {hasError && !emptyListStatus && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm"
            >
              <span>We couldn&apos;t refresh dogs. Showing what we have.</span>
              <Button variant="outline" className="h-11" onClick={handleRetry}>
                Try again
              </Button>
            </div>
          )}

          <DogsSplitLayout
            id={DOGS_LAYOUT_ID}
            listSize={NAME_LIST_SIZE}
            listLabel="Dog list"
            detailLabel="Dog details"
            detail={splitOpen ? detail : null}
            listHeader={hideButton =>
              emptyListStatus ? undefined : (
                <div className="space-y-3">
                  {splitOpen && listHeading(false, hideButton)}
                  <ListToolbarLayout
                    compact={splitOpen}
                    selectAction={selectAction}
                    viewTabs={
                      <ListViewTabs
                        label="Dog views"
                        views={dogViews}
                        activeId={activeViewId}
                        compact={splitOpen}
                        onSelect={handleSelectView}
                      />
                    }
                    filterBar={
                      <ListFilterBar
                        searchValue={filters.search}
                        onSearchChange={handleSearchChange}
                        searchPlaceholder="Search dogs"
                        fields={[]}
                        compact={splitOpen}
                        {...(splitOpen ? { className: 'min-w-0 flex-1' } : {})}
                      />
                    }
                    resultLine={
                      <ListResultLine
                        shown={filteredDogs.length}
                        total={dogs.length}
                        noun={DOG_NOUN}
                        filtered={hasActiveFilters}
                        onShowAll={handleClearAllFilters}
                        showAllInEmptyState={identityResolved && filteredDogs.length === 0}
                        quietWhenUnfiltered={splitOpen}
                      >
                        {!isExhibitorOnly && !splitCapable && (
                          <ListViewToggle active={viewMode} onChange={setViewMode} />
                        )}
                      </ListResultLine>
                    }
                  />
                </div>
              )
            }
            list={emptyListStatus ?? renderContent()}
          />

          {canBulkManageDogs &&
            !splitOpen &&
            (selectMode || viewMode === 'table') &&
            dogSelection.selectedCount > 0 && (
              <DogsBulkActionsBar
                selectedDogs={dogSelection.selectedItems}
                onClear={dogSelection.clearSelection}
                canDelete={canDeleteDogs}
                includeOwner={!ownDogsOnly}
              />
            )}
        </>
      )}

      {/* Create Dog Panel */}
      <AddDogPanel
        open={showCreateDogPanel}
        onClose={closeCreateDogPanel}
        onDogCreated={handleDogCreated}
        userRole={getPrimaryRole(getUserRoles())}
        currentUserPersonId={currentUserPersonId || undefined}
        // 4.E: from the standalone Dogs page, entering a show is the natural
        // next step after adding a dog. Surfaced as the saved-toast action.
        onEnterShowWithDog={dog => navigate(withEntryDogContext('/shows', dog.id))}
      />
    </PageShell>
  );
};

export default BrowseDogsPage;
