import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { useSearchParams, useNavigate, useParams } from 'react-router-dom';
import { MasterDetailLayout } from '@/components/layout/MasterDetailLayout';
import { PEOPLE_LAYOUT_ID, NAME_LIST_SIZE } from '@/components/layout/nameListSize';
import { SelectModeButton } from '@/components/layout/SelectModeButton';
import { useSelectMode } from '@/components/layout/useSelectMode';
import { Button } from '@/components/ui/button';
import { Plus, Users } from 'lucide-react';
import { PageShell } from '@/components/common/PageShell';
import { BrowseTabs } from '@/components/layout/BrowseTabs';
import { ListEmptyState, ListViewToggle } from '@/components/list-toolkit';
import { ErrorState } from '@/components/common/ErrorState';
import { useViewPreference } from '@/hooks/useViewPreference';
import { usePageExportAction } from '@/features/actions/pageEditTarget';
import { exportRowsCsv } from '@/utils/downloadCsv';
import {
  PEOPLE_EXPORT_HEADERS,
  peopleExportRows,
} from '@/components/users/browse/peopleBulkActions';
import { defaultListView } from '@/utils/defaultListView';
import { useRBAC } from '@/hooks/useRBAC';
import { useBrowsePeopleData, DEFAULT_PEOPLE_FILTERS } from '@/hooks/useBrowsePeopleData';
import { filtersQueryString } from '@/hooks/urlFilters';
import {
  PeopleCompactList,
  PeopleGridView,
  PeopleTableView,
  PeopleListToolbar,
  PeopleBulkBar,
} from '@/components/users/browse';
import { BrowsePeopleSkeleton } from '@/components/common/SkeletonLoaders';
import { UserEditPanel } from '@/components/panels/edit';
import { useUserStore, PersonInput } from '@/store/userStore';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import type { User } from '@/types/user-types';
import type { EditPanelSaveContext } from '@/components/panels/edit/EditPanelWrapper.types';
import { resolveCreateGates } from '@/features/actions/createGates';
import { useAuthContext } from '@/hooks/useAuthContext';

const PEOPLE_NOUN = ['person', 'people'] as const;

interface BrowsePeoplePageProps {
  /**
   * What fills the right pane (the open person, or a "select a person" prompt). Only passed on a
   * wide screen (see `PeopleMasterDetailPage`); the list then narrows to a compact one.
   */
  detail?: React.ReactNode;
}

const BrowsePeoplePage: React.FC<BrowsePeoplePageProps> = ({ detail = null }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { id: selectedId } = useParams<{ id: string }>();
  const splitCapable = detail !== null;

  const [viewMode, setViewMode] = useViewPreference('people', defaultListView(true));
  // From the URL, not seeded once: beside an open person this page stays mounted, so the Add
  // shortcut (`/people?add=true`) must open the dialog on a page that is already showing.
  const showCreatePersonDialog = searchParams.get('add') === 'true';

  const { hasPermission, isLoading: rbacLoading } = useRBAC();
  const { hasRole } = useAuthContext();
  const { addUser } = useUserStore();
  const queryClient = useQueryClient();

  const {
    people,
    filteredPeople,
    isLoading,
    error,
    filters,
    setFilters,
    hasActiveFilters,
    clearAllFilters,
    handleRetry,
  } = useBrowsePeopleData();

  // Selection only applies in the table view (the grid/card view has no
  // checkboxes — see the PR body's "Scoped down" note). `selectionEpoch`
  // remounts the table on Clear: DataTable's own row-selection state is
  // uncontrolled, so a fresh mount is the only way to un-check its boxes.
  const [selectedPeople, setSelectedPeople] = useState<User[]>([]);
  const [selectionEpoch, setSelectionEpoch] = useState(0);
  const visibleSelection = useMemo(
    () => selectedPeople.filter(person => filteredPeople.some(p => p.id === person.id)),
    [selectedPeople, filteredPeople]
  );
  const clearSelection = useCallback(() => {
    setSelectedPeople([]);
    setSelectionEpoch(epoch => epoch + 1);
  }, []);
  const { selectMode, splitOpen, enterSelectMode, exitSelectMode, openRecord, buttonRef } =
    useSelectMode({
      splitCapable,
      clearSelection,
    });

  // The whole-list export the table's own button used to be (owner decision 4): the filtered
  // roster, so no row needs ticking first. Offered in the table view and in the split, where the
  // view toggle is hidden and a saved "cards" view would otherwise strand it.
  usePageExportAction({
    id: 'people',
    enabled: (viewMode === 'table' || splitCapable) && filteredPeople.length > 0,
    run: () => exportRowsCsv('people', PEOPLE_EXPORT_HEADERS, peopleExportRows(filteredPeople)),
  });

  const canCreatePeople =
    !rbacLoading && resolveCreateGates({ hasRole, hasPermission }).canCreatePeople;

  const openCreatePersonDialog = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    params.set('add', 'true');
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  // Set when a create navigates to the new record. EditPanelWrapper calls onClose AGAIN after
  // onSave resolves, with this render's stale searchParams (add=true still set); without this
  // guard that second call rewrites the URL back to the list and undoes the navigation.
  const createdNavigatedRef = useRef(false);

  // A stale flag (the wrapper's close never ran) must not swallow the next Cancel; reset on every
  // open, which also covers the `?add=true` deep link that bypasses openCreatePersonDialog.
  useEffect(() => {
    if (showCreatePersonDialog) createdNavigatedRef.current = false;
  }, [showCreatePersonDialog]);

  const closeCreatePersonDialog = useCallback(() => {
    if (createdNavigatedRef.current) {
      createdNavigatedRef.current = false;
      return;
    }
    if (!searchParams.has('add')) return;
    const params = new URLSearchParams(searchParams);
    params.delete('add');
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams]);

  // Stable reference avoids re-firing the dialog's form-reset effect on each render.
  const newPersonInitialData = useMemo(
    () => ({
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      streetAddress: '',
      city: '',
      state: '',
      zipCode: '',
      profileImage: '',
      judgeQualifications: [],
      roles: [],
    }),
    []
  );

  // Handle user creation
  const handleCreateUser = useCallback(
    async (userData: Partial<User>, context?: EditPanelSaveContext) => {
      const streetValue = userData.address || userData.streetAddress || '';
      const newPersonInput: PersonInput = {
        firstName: userData.firstName || '',
        lastName: userData.lastName || '',
        email: userData.email || '',
        phone: userData.phone || '',
        address: {
          street: streetValue,
          city: userData.city || '',
          state: userData.state || '',
          zipCode: userData.zipCode || '',
        },
        roles: (userData.roles as string[]) || [],
      };

      const newUser = await addUser(newPersonInput);
      // Seed the cache synchronously so PersonDetailPage finds the new user
      // immediately. Without this, navigation races the cache refresh and
      // PersonDetailPage's not-found guard ping-pongs back to /people.
      queryClient.setQueryData(queryKeys.users.all, (old: User[] | undefined) => {
        if (!old) return [newUser];
        if (old.some(u => u.id === newUser.id)) return old;
        return [...old, newUser];
      });
      queryClient.setQueryData(queryKeys.users.detail(newUser.id), newUser);
      // Background revalidation — fire-and-forget.
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      // Select mode hides the detail pane, so the new person would open unseen.
      exitSelectMode();
      // /people/<id> carries no search, so it also drops `add`; the wrapper's close must not undo it.
      // List filters (q=) are dropped on purpose: the new person may not match the active filter,
      // and the list would hide the record just opened (row links keep them via peopleFiltersQuery).
      createdNavigatedRef.current = true;
      // Inside the panel's self-navigation wrapper so the unsaved-changes guard stands down.
      const go = () => navigate(`/people/${newUser.id}`, { replace: true });
      if (context) context.runSelfNavigation(go);
      else go();
    },
    [addUser, exitSelectMode, navigate, queryClient]
  );

  // Render view content
  const renderContent = () => {
    if (filteredPeople.length === 0) {
      return (
        <ListEmptyState
          icon={Users}
          noun={PEOPLE_NOUN}
          filtered={hasActiveFilters}
          onShowAll={clearAllFilters}
          description="Add people to your directory to manage contacts, judges, and exhibitors."
          action={
            canCreatePeople
              ? { label: 'Add Person', onClick: openCreatePersonDialog, icon: Plus }
              : null
          }
        />
      );
    }

    // The table needs ~720px and its checkboxes feed the bulk bar, so it only gets the full
    // width in select mode; beside a person the list is one compact line per person.
    if (splitOpen) {
      return (
        <PeopleCompactList
          people={filteredPeople}
          selectedId={selectedId}
          filterQuery={filtersQueryString(filters, DEFAULT_PEOPLE_FILTERS)}
        />
      );
    }

    switch (selectMode ? 'table' : viewMode) {
      case 'table':
        return (
          <PeopleTableView
            key={selectionEpoch}
            people={filteredPeople}
            onSelectionChange={setSelectedPeople}
            {...(splitCapable
              ? {
                  onOpenPerson: (person: User) => openRecord(`/people/${person.id}`),
                }
              : {})}
          />
        );
      case 'cards':
      default:
        return <PeopleGridView people={filteredPeople} />;
    }
  };

  // Select mode is only offered where the split exists; the narrow page is always the table.
  const selectAction = splitCapable ? (
    <SelectModeButton
      selectMode={selectMode}
      onEnter={enterSelectMode}
      onExit={exitSelectMode}
      buttonRef={buttonRef}
      noun="people"
      purpose="copy emails or export"
    />
  ) : undefined;

  const skeleton = <BrowsePeopleSkeleton viewMode={viewMode === 'cards' ? 'grid' : 'table'} />;
  const loadError = <ErrorState message="We couldn't load people." onRetry={handleRetry} />;
  // Beside an open person, an empty directory that is loading or failed fills the list pane only:
  // the split stays mounted, so the open person is never unmounted by, or remounted into, a list
  // that is still settling.
  const emptyListStatus =
    splitCapable && Boolean(selectedId) && people.length === 0
      ? isLoading
        ? skeleton
        : error
          ? loadError
          : null
      : null;

  return (
    <PageShell ContentWrapper={BrowseTabs} {...(splitOpen ? { maxWidth: 'max-w-[110rem]' } : {})}>
      {/* Error state: only when there is nothing to show. A failed background refresh keeps the
          cached rows and says so inline (below). */}
      {!emptyListStatus && error && !isLoading && people.length === 0 && loadError}

      {/* Loading state */}
      {!emptyListStatus && isLoading && people.length === 0 && skeleton}

      {/* Normal content */}
      {(emptyListStatus ||
        ((!isLoading || people.length > 0) && !(error && people.length === 0))) && (
        <>
          {/* The title and trail live in the detail column. Only with no detail beside it (an
              empty roster, select mode, a phone) does the list carry the page's one h1. */}
          {!splitOpen && <h1 className="sr-only">People</h1>}

          {error && !emptyListStatus && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm"
            >
              <span>We couldn&apos;t refresh people. Showing what we have.</span>
              <Button variant="outline" className="h-11" onClick={handleRetry}>
                Try again
              </Button>
            </div>
          )}

          <MasterDetailLayout
            id={PEOPLE_LAYOUT_ID}
            listSize={NAME_LIST_SIZE}
            listLabel="People list"
            detailLabel="Person details"
            detail={splitOpen ? detail : null}
            listHeader={
              emptyListStatus ? undefined : (
                <PeopleListToolbar
                  people={people}
                  matchCount={filteredPeople.length}
                  filters={filters}
                  onFiltersChange={setFilters}
                  onClearAll={clearAllFilters}
                  hasActiveFilters={hasActiveFilters}
                  compact={splitOpen}
                  selectAction={selectAction}
                  resultLineExtra={
                    splitCapable ? undefined : (
                      <ListViewToggle
                        active={viewMode}
                        onChange={mode => {
                          if (mode === viewMode) return;
                          // The table unmounts on Cards and its ticks go with it; the bar must too.
                          clearSelection();
                          setViewMode(mode);
                        }}
                      />
                    )
                  }
                />
              )
            }
            list={emptyListStatus ?? renderContent()}
          />
        </>
      )}

      {/* Create User Dialog */}
      <UserEditPanel
        open={showCreatePersonDialog}
        onClose={closeCreatePersonDialog}
        userId=""
        userName="New User"
        initialUserData={newPersonInitialData}
        onSave={handleCreateUser}
        enableAutoSave={false}
        showAdvancedFields={true}
      />

      {/* Floats at the bottom of the viewport, in view wherever rows were ticked. */}
      {!splitOpen && (
        <PeopleBulkBar selectedPeople={visibleSelection} onClearSelection={clearSelection} />
      )}
    </PageShell>
  );
};

export default BrowsePeoplePage;
