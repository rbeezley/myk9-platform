import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { logger } from '@/services/LoggingService';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { PrimaryTabs } from '@/components/common/PrimaryTabs';
import { ENTRY_DOG_PARAM, readEntryDogId } from '@/features/registration/entryDogContext';
import { useUrlTab } from '@/hooks/useUrlTab';
import { useRealTimeUpdates } from '@/hooks/useRealTimeUpdates';
import { auditService } from '@/services/AuditService';
import { AuditAction } from '@/types/audit-types';
import type { Show } from '@/types/show-types';
import { EntryClosedNotice } from '@/components/shows/browse/EntryClosedNotice';
import { ShowCalendar } from '@/components/common/LazyComponents';
import '@/styles/myk9-show-details.css';

import {
  ShowsPageSkeleton,
  TabContentSkeleton,
  ShowCalendarSkeleton,
} from '@/components/common/SkeletonLoaders';
import { ShowPermissionValidator } from '@/utils/permissionValidation';
import { canManageShowSurface, filterManagedShows, managedClubIds } from '@/utils/roleScopes';

// Shared primitives
import { GuestAwarePageShell } from '@/components/common/GuestAwarePageShell';
import {
  GuestExportButton,
  ListFilterBar,
  ListResultLine,
  ListViewMenu,
  ListViewToggle,
} from '@/components/list-toolkit';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useViewPreference } from '@/hooks/useViewPreference';
import { cn } from '@/lib/utils';
import { usePageExportAction } from '@/features/actions/pageEditTarget';
import { dropExportColumns, exportRowsCsv } from '@/utils/downloadCsv';
import {
  SHOWS_EXPORT_HEADERS,
  SHOWS_GUEST_EXPORT_OMIT,
  showsExportRows,
} from '@/components/shows/browse/showsExport';
import { ErrorState } from '@/components/common/ErrorState';

// Extracted hooks and components
import { useAuthContext } from '@/hooks/useAuthContext';
import { getTabsForUser, filterShowsForTab } from '@/utils/unified-shows-config';
import { useBrowseShowsFilters } from '@/hooks/useBrowseShowsFilters';
import { useBrowseShowsData } from '@/hooks/useBrowseShowsData';
import { ShowCardGrid, ShowsTableView, ShowBulkActionsBar } from '@/components/shows/browse';
import { MonthScrubber } from '@/components/shows/browse/MonthScrubber';
import { ShowsQuickActions } from '@/components/shows/browse/ShowsQuickActions';
import { ShowsPageHeader } from '@/components/shows/browse/ShowsPageHeader';
import { ShowLocationField } from '@/components/shows/browse/ShowLocationField';
import { ShowsMapPanel } from '@/components/shows/browse/ShowsMapPanel';
import { ShowsEmptyState } from '@/components/shows/browse/ShowsEmptyState';
import { SavedSearchBar } from '@/components/shows/browse/SavedSearchBar';
import { applySavedSearch, useSavedBrowseSearch } from '@/hooks/useSavedBrowseSearch';
import {
  pastEmptyStateProps,
  summarizePastShows,
} from '@/components/shows/browse/pastShowsSummary';
import { useViewerLocation } from '@/features/location/useViewerLocation';
import { useBulkSelection } from '@/hooks/useBulkSelection';
import { getBrowseShowsCountUserId } from '@/utils/browseShowsUtils';
import { useShowsTabCounts } from '@/hooks/useShowsTabCounts';
import { VIEW_MODES, VIEW_MODE_KEYS, parseViewMode, type ViewMode } from './browseShowsViewModes';
import { getDefaultViewMode, SHOWS_OFFLINE, SHOWS_UNAVAILABLE } from './browseShowsPage.helpers';
import { buildShowBrowseFilterFields } from './showBrowseFilterFields';
import { buildManagingViews } from './showManagingViews';

const SHOW_NOUN = ['show', 'shows'] as const;
// Below Tailwind's `sm`: the compact controls (MYK9-2989).
const PHONE_QUERY = '(max-width: 639px)';
// Below `lg` a manager's search shares its row with Filter, Near and the view button.
const NARROW_QUERY = '(max-width: 1023px)';

const BrowseShowsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { userWithRoles: authUser, isSecretary, isAdmin, hasRole } = useAuthContext();
  const canManageShow = useCallback(
    (show: Pick<Show, 'id' | 'clubId'>) =>
      canManageShowSurface({
        isSecretary,
        isAdmin,
        hasRole,
        userWithRoles: authUser,
        clubId: show.clubId ?? undefined,
      }),
    [authUser, hasRole, isAdmin, isSecretary]
  );

  // Where the visitor is, for the Near field, the miles label and the Distance
  // chip. Resolved from a device choice, the profile, or the connection; never
  // a permission prompt on load (MYK9-427 PR 2).
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isNarrow = useMediaQuery(NARROW_QUERY);
  const viewer = useViewerLocation(authUser?.databaseUserId);
  const origin = viewer.location;

  // Compute allowed tabs from user roles (needed before useUrlTab)
  const tabConfig = useMemo(() => getTabsForUser(authUser), [authUser]);
  const allowedTabIds = useMemo(() => tabConfig.tabs.map(t => t.id), [tabConfig.tabs]);
  // MYK9-3730: someone choosing a show for a dog is entering, not managing.
  const defaultTabId = readEntryDogId(searchParams) ? 'all' : tabConfig.defaultTab;
  const [selectedTab, setSelectedTab] = useUrlTab(allowedTabIds, defaultTabId);
  // Secretaries and club admins (anyone with a Managing tab) get the "Shows" page: tabs beside
  // the heading, one toolbar row, counts that name their set (MYK9-3562). Exhibitors keep theirs.
  const hasManagingTab = allowedTabIds.includes('managing');
  // Bulk selection and the Managing views only ever apply on the secretary/
  // admin's own-shows tab — every other tab is public or exhibitor-facing
  // (MYK9-798: "Public pages: no bulk bar").
  const isManagingTab = selectedTab === 'managing';

  // Her own choice is remembered (MYK9-929, M9), Find Shows and Managing apart since their
  // defaults differ. A shared `?view=` link still wins for the visit that opened it.
  const [storedViewMode, setStoredViewMode] = useViewPreference<ViewMode>(
    isManagingTab ? 'shows-managing' : 'shows-find',
    getDefaultViewMode(selectedTab, isPhone),
    VIEW_MODE_KEYS
  );
  const viewMode = parseViewMode(searchParams.get('view')) ?? storedViewMode;
  const [isTabSwitching, setIsTabSwitching] = useState(false);
  const [isViewModeChanging, setIsViewModeChanging] = useState(false);

  // Initial data load — filteredShows starts empty, populated after filter hook runs
  const [filteredShowsState, setFilteredShowsState] = useState<Show[]>([]);

  // Single data hook call — uses filteredShows for enhancement
  const {
    user,
    isLoading,
    hasError,
    showsOffline,
    shows,
    entries,
    enhancedShows: allEnhancedShows,
    userContext,
    tabQuickActions,
    handleRetry,
  } = useBrowseShowsData({ filteredShows: filteredShowsState, selectedTab });

  // Use extracted filter hook
  const {
    filters,
    setFilters,
    filteredShows,
    monthScopedShows,
    hasActiveFilters,
    clearAllFilters,
  } = useBrowseShowsFilters({ shows, entries, userContext, selectedTab, origin });
  const savedSearch = useSavedBrowseSearch();

  // Sync filtered shows into state for the data hook (avoids second hook call)
  useEffect(() => {
    setFilteredShowsState(filteredShows);
  }, [filteredShows]);

  // Build club filter options from available shows
  const clubFilterOptions = useMemo(() => {
    const clubMap = new Map<string, string>();
    shows.forEach(show => {
      if (show.clubId && show.clubName) {
        clubMap.set(show.clubId, show.clubName);
      }
    });
    return [...clubMap.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([id, name]) => ({ label: name, value: id }));
  }, [shows]);

  // The tab's own total, before search/discipline/club/radius/status narrow it
  // further — what the result line's "of N" names (list-toolkit, MYK9-798).
  const tabShows = useMemo(
    () => filterShowsForTab(selectedTab, shows, entries, userContext),
    [selectedTab, shows, entries, userContext]
  );
  // Each Managing view counted over every show she manages, before `filters.status` narrows them.
  const managingViews = useMemo(
    () => (isManagingTab ? buildManagingViews(tabShows) : undefined),
    [isManagingTab, tabShows]
  );

  const filterFields = useMemo(
    () =>
      buildShowBrowseFilterFields({
        filters,
        onFiltersChange: setFilters,
        clubOptions: clubFilterOptions,
        hasLocation: origin !== null,
        ...(managingViews ? { managingViews } : {}),
      }),
    [filters, setFilters, clubFilterOptions, origin, managingViews]
  );

  const handleMonthChange = useCallback(
    (month: string) => setFilters(prev => ({ ...prev, month })),
    [setFilters]
  );

  // On Managing the entry chip is the show's own state ("Accepting Entries"), never the
  // manager's "Entry Submitted".
  const enhancedShows = useMemo(
    () =>
      isManagingTab
        ? allEnhancedShows.map(show => ({ ...show, userHasEntries: false }))
        : allEnhancedShows,
    [allEnhancedShows, isManagingTab]
  );
  // Phone: the guest export link only joins the result line in the table view or while filtering,
  // so the unfiltered line can stay quiet (MYK9-2989).
  const showResultExtras = !isPhone || hasActiveFilters || viewMode === 'table';
  // Nothing upcoming but past shows exist: the empty state names and links them (MYK9-1283).
  const [now] = useState(() => new Date());
  const pastShows = useMemo(
    () => summarizePastShows(monthScopedShows, now),
    [monthScopedShows, now]
  );
  const countUserId = useMemo(() => getBrowseShowsCountUserId(user), [user]);

  // Bulk selection for shows
  const getShowId = useCallback((show: { id: string }) => show.id, []);
  const manageableShows = useMemo(
    () => filterManagedShows(enhancedShows, managedClubIds({ isAdmin, userWithRoles: authUser })),
    [authUser, enhancedShows, isAdmin]
  );
  const bulkSelection = useBulkSelection({
    items: manageableShows,
    getItemId: getShowId,
    // Search/discipline/club/month/radius narrow `manageableShows` (the
    // currently-visible rows) without changing `resetKey` below, so a show
    // selected then filtered out must drop out of the selection too —
    // otherwise it stays selected invisibly and can resurface selected when
    // the filter clears (Codex P2 on PR #2566).
    pruneToItems: true,
    // A tab switch or a Managing-view change is a new "what am I looking at",
    // so a stale selection never rides along and becomes bulk-editable under
    // a filter that no longer describes it (Design Decision 4).
    resetKey: `${selectedTab}:${filters.status}`,
  });

  const handleBulkComplete = useCallback(() => {
    bulkSelection.clearSelection();
    handleRetry(); // Refresh data after bulk action
  }, [bulkSelection, handleRetry]);

  // Real-time updates
  useRealTimeUpdates();

  useEffect(() => {
    if (!isTabSwitching) return undefined;

    const timeoutId = setTimeout(() => setIsTabSwitching(false), 300);
    return () => clearTimeout(timeoutId);
  }, [isTabSwitching, selectedTab]);

  useEffect(() => {
    if (!isViewModeChanging) return undefined;

    const timeoutId = setTimeout(() => setIsViewModeChanging(false), 200);
    return () => clearTimeout(timeoutId);
  }, [isViewModeChanging, viewMode]);

  // Handle tab change with permission check and loading state
  const handleTabChange = useCallback(
    (newTab: string) => {
      if (newTab === selectedTab) return;

      if (!ShowPermissionValidator.canAccessTab(user, newTab)) {
        logger.warn(`Access denied to tab: ${newTab}`, 'shows', { tab: newTab, userId: user?.id });
        return;
      }

      setIsTabSwitching(true);
      if (newTab === 'managing' && readEntryDogId(searchParams)) {
        // MYK9-3730: going back to managing ends the entry, or the next show
        // opened from there would jump into the entry steps.
        setSearchParams(
          prev => {
            const next = new URLSearchParams(prev);
            next.delete(ENTRY_DOG_PARAM);
            next.set('tab', newTab);
            return next;
          },
          { replace: true }
        );
        return;
      }
      setSelectedTab(newTab);
    },
    [selectedTab, setSelectedTab, user, searchParams, setSearchParams]
  );

  // The whole-list export the table's own button used to be (owner decision 4): this tab's shows
  // as filtered, in the table view.
  usePageExportAction({
    id: 'shows',
    // Managing on a phone opens on cards (MYK9-3587) and keeps the export the table gave it.
    enabled: (viewMode === 'table' || (isPhone && isManagingTab)) && enhancedShows.length > 0,
    run: () => exportRowsCsv('shows', SHOWS_EXPORT_HEADERS, showsExportRows(enhancedShows)),
  });
  // A signed-out visitor has no header Actions menu: the same list, minus the columns the public
  // table does not show (MYK9-933).
  const exportShowsAsGuest = () => {
    const { headers, rows } = dropExportColumns(
      SHOWS_EXPORT_HEADERS,
      showsExportRows(enhancedShows),
      SHOWS_GUEST_EXPORT_OMIT
    );
    exportRowsCsv('shows', headers, rows);
  };

  // Handle a view change: remember it, and drop a `?view=` link's override so the choice sticks.
  const handleViewModeChange = useCallback(
    (key: string) => {
      const newViewMode = parseViewMode(key);
      if (!newViewMode || newViewMode === viewMode) return;

      setIsViewModeChanging(true);
      setStoredViewMode(newViewMode);
      if (searchParams.has('view')) {
        setSearchParams(
          prev => {
            const next = new URLSearchParams(prev);
            next.delete('view');
            return next;
          },
          { replace: true }
        );
      }
    },
    [searchParams, setSearchParams, setStoredViewMode, viewMode]
  );

  // Audit page access
  useEffect(() => {
    auditService.log({
      action: AuditAction.READ,
      entityType: 'browse_shows',
      entityId: user?.id || 'anonymous',
      metadata: {
        page: 'browse_shows',
        loadTime: new Date().toISOString(),
        userRoles: user?.roles || [],
        accessibleTabs: ShowPermissionValidator.getAccessibleTabs(user),
      },
    });
  }, [user]);

  const { tabDefs, resultTotal } = useShowsTabCounts({
    tabs: tabConfig.tabs,
    selectedTab,
    manager: hasManagingTab,
    shows,
    entries,
    userContext,
    userId: countUserId,
    visibleCount: enhancedShows.length,
    tabShowCount: tabShows.length,
    month: filters.month,
  });

  // Render shows in different view modes
  const renderShowsView = () => {
    if (enhancedShows.length === 0 && viewMode !== 'map') {
      const pastProps = pastEmptyStateProps({
        summary: pastShows,
        month: filters.month,
        hasActiveFilters,
        isEmpty: true,
      });
      return (
        <ShowsEmptyState
          filtered={hasActiveFilters}
          ownTab={selectedTab !== 'all'}
          onShowAll={clearAllFilters}
          past={pastProps?.past}
          onShowPast={pastProps ? () => handleMonthChange(pastProps.monthKey) : undefined}
        />
      );
    }

    switch (viewMode) {
      case 'calendar':
        return (
          <div className="mt-4">
            <Suspense fallback={<ShowCalendarSkeleton />}>
              <ShowCalendar shows={enhancedShows} />
            </Suspense>
          </div>
        );

      case 'map':
        return (
          <ShowsMapPanel
            shows={enhancedShows}
            onSwitchToCards={() => handleViewModeChange('cards')}
          />
        );

      case 'table':
        return (
          <ShowsTableView
            shows={enhancedShows}
            canManageShow={canManageShow}
            // Selection (and the floating bulk bar) is Managing-only — a
            // public/exhibitor tab never offers a bulk bar (MYK9-798).
            {...(isManagingTab
              ? { isSelected: bulkSelection.isSelected, onToggleSelect: bulkSelection.toggleItem }
              : {})}
          />
        );

      case 'cards':
      default:
        return (
          <ShowCardGrid
            shows={enhancedShows}
            canManageShow={canManageShow}
            entries={entries}
            selectedTab={selectedTab}
            user={user}
            origin={origin}
            {...(isManagingTab
              ? { isSelected: bulkSelection.isSelected, onToggleSelect: bulkSelection.toggleItem }
              : {})}
          />
        );
    }
  };

  const header = (
    <ShowsPageHeader
      manager={hasManagingTab}
      tabs={tabDefs}
      selectedTab={selectedTab}
      onTabChange={handleTabChange}
      actions={<ShowsQuickActions actions={tabQuickActions} />}
    />
  );

  const controls = (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <ListFilterBar
            searchValue={filters.search}
            onSearchChange={value => setFilters(prev => ({ ...prev, search: value }))}
            searchPlaceholder="Search shows"
            fields={filterFields}
            // MYK9-1490: the four option fields sit behind one Filter button here only.
            layout="panel"
            onClearAll={clearAllFilters}
            // Phone: Search and Filter share a row instead of stacking (MYK9-2989).
            compact={isPhone || (hasManagingTab && isNarrow)}
            className="min-w-0 flex-1"
          />
          <div
            className={cn(
              'flex items-center gap-2',
              hasManagingTab ? 'sm:ml-auto sm:gap-3' : 'sm:contents'
            )}
          >
            <ShowLocationField
              location={viewer.location}
              isResolvingLocation={viewer.isResolving}
              onChooseTyped={viewer.chooseTyped}
              onUseDeviceLocation={viewer.useDeviceLocation}
              onChooseAnywhere={viewer.chooseAnywhere}
              className={isPhone ? 'min-w-0 flex-1' : ''}
            />
            {(isPhone || hasManagingTab) && (
              <ListViewMenu modes={VIEW_MODES} active={viewMode} onChange={handleViewModeChange} />
            )}
          </div>
        </div>
        {!isManagingTab && (
          <SavedSearchBar
            filters={filters}
            hasLocation={origin !== null}
            saved={savedSearch.saved}
            onSave={savedSearch.save}
            onUseSaved={saved => setFilters(prev => applySavedSearch(prev, saved))}
            onForget={savedSearch.forget}
          />
        )}
        <ListResultLine
          shown={allEnhancedShows.length}
          total={resultTotal}
          noun={SHOW_NOUN}
          filtered={hasActiveFilters}
          onShowAll={clearAllFilters}
          showAllInEmptyState={enhancedShows.length === 0 && viewMode !== 'map'}
          // Phone, and managers at any width (the month All tile is their count): read aloud but
          // not drawn until
          // a search or filter narrows the list (MYK9-2989, MYK9-3562).
          quietWhenUnfiltered={isPhone || hasManagingTab}
          {...(isManagingTab
            ? {
                selectAll: {
                  selectedCount: bulkSelection.selectedCount,
                  onSelectAll: bulkSelection.selectAll,
                },
              }
            : {})}
        >
          {showResultExtras && !hasManagingTab && (
            <GuestExportButton enabled={enhancedShows.length > 0} onExport={exportShowsAsGuest} />
          )}
          {!isPhone && !hasManagingTab && (
            <ListViewToggle modes={VIEW_MODES} active={viewMode} onChange={handleViewModeChange} />
          )}
        </ListResultLine>
      </div>

      {/* Floating bulk bar — Managing tab only (MYK9-798) */}
      {isManagingTab && (
        <ShowBulkActionsBar
          selectedShows={bulkSelection.selectedItems}
          onClearSelection={bulkSelection.clearSelection}
          onBulkComplete={handleBulkComplete}
        />
      )}

      {/* Month scrubber — counts reflect every filter except the month, so
              the tiles answer "when?" for the list the visitor is looking at. */}
      {/* With no shows at all, every month tile is a zero: leave the strip out. */}
      {(monthScopedShows.length > 0 || hasActiveFilters) && (
        <MonthScrubber
          shows={monthScopedShows}
          value={filters.month}
          onChange={handleMonthChange}
          {...(hasManagingTab
            ? // Only Browse All hides ended shows; Managing and My Assignments list every one.
              { countScope: selectedTab === 'all' ? ('upcoming' as const) : ('all' as const) }
            : {})}
        />
      )}
    </>
  );

  const panel = (
    <TabsContent value={selectedTab}>
      {isTabSwitching || isViewModeChanging ? (
        <TabContentSkeleton viewMode={viewMode} count={4} />
      ) : (
        <>
          <EntryClosedNotice shows={enhancedShows} selectedTab={selectedTab} />
          {renderShowsView()}
        </>
      )}
    </TabsContent>
  );

  return (
    <GuestAwarePageShell>
      {/* Loading state */}
      {isLoading && shows.length === 0 && <ShowsPageSkeleton viewMode={viewMode} count={6} />}

      {/* Error state */}
      {hasError && !isLoading && (
        <ErrorState
          message={showsOffline ? SHOWS_OFFLINE : SHOWS_UNAVAILABLE}
          onRetry={handleRetry}
        />
      )}

      {/* Normal content */}
      {!isLoading &&
        !hasError &&
        (hasManagingTab ? (
          // The same spacing the page shell gives its own children.
          <Tabs value={selectedTab} onValueChange={handleTabChange} className="space-y-6">
            {header}
            {controls}
            {panel}
          </Tabs>
        ) : (
          <>
            {header}
            {controls}
            {/* Tabs — hidden for guests and exhibitors, who only have Browse All */}
            <PrimaryTabs
              tabs={tabDefs}
              value={selectedTab}
              onValueChange={handleTabChange}
              hideWhenSingle
            >
              {panel}
            </PrimaryTabs>
          </>
        ))}
    </GuestAwarePageShell>
  );
};

export default BrowseShowsPage;
