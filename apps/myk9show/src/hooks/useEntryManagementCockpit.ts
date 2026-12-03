import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBulkSelection } from '@/hooks/useBulkSelection';
import {
  buildShowRegistrationPage,
  getScopedShowRegistrationQueueCounts,
  getShowRegistrationQueueCounts,
  summarizeShowRegistrationTotals,
  getVisiblePageSelectionState,
  type ShowRegistrationGroup,
  type ShowRegistrationQueue,
} from '@/components/entries/management/showRegistrationProjection';
import {
  writeCockpitException,
  writeCockpitFocus,
  writeCockpitQueues,
  writeCockpitScope,
  writeCockpitSearch,
  writeCockpitTab,
  type EntryManagementCockpitTab,
  type EntryManagementCockpitState,
  type EntryManagementException,
} from '@/components/entries/management/entryManagementCockpitParams';

interface UseEntryManagementCockpitOptions {
  groups: ShowRegistrationGroup[];
  state: EntryManagementCockpitState;
  trialClassIds?: readonly string[] | undefined;
  canValidateFocus?: boolean;
  /** Groups the secretary confirmed share a handler (MYK9-2704); they are not marked. */
  confirmedSharedHandlers?: ReadonlySet<string>;
}

const getGroupKey = (group: ShowRegistrationGroup) => group.groupKey;

/** The same array while its contents are the same, so a caller that rebuilds state each render
 * does not recompute every count. */
function useStableList<T>(list: readonly T[]): readonly T[] {
  const key = JSON.stringify(list);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => list, [key]);
}

export function useEntryManagementCockpit({
  groups,
  state: urlState,
  trialClassIds,
  canValidateFocus = true,
  confirmedSharedHandlers,
}: UseEntryManagementCockpitOptions) {
  const [, setSearchParams] = useSearchParams();
  const classIds = useStableList(urlState.classIds);
  const entryIds = useStableList(urlState.entryIds);
  const scopedTrialClassIds = urlState.trialIds.length > 0 ? trialClassIds : undefined;
  // The URL's queues are the state: with none named it opens on All (MYK9-1594), so there is no
  // derived default to decide or to keep stable.
  const state = urlState;
  // A search lists its matches whatever the queue, so the queue is not part of the view then.
  const viewKey = [
    state.tab,
    state.exception,
    state.search.trim() ? '' : state.queues.join(','),
    state.search,
    state.trialIds.join(','),
    state.classIds.join(','),
    state.entryIds.join(','),
  ].join('|');
  const queues = useStableList(state.queues);
  const [pageState, setPageState] = useState({ viewKey, pageIndex: 0 });
  if (pageState.viewKey !== viewKey) {
    setPageState({ viewKey, pageIndex: 0 });
  }
  const pageIndex = pageState.viewKey === viewKey ? pageState.pageIndex : 0;
  const builtPage = useMemo(
    () =>
      buildShowRegistrationPage(groups, {
        queues,
        search: state.search,
        classIds,
        entryIds,
        ...(confirmedSharedHandlers ? { confirmedSharedHandlers } : {}),
        // Scope by trial ONLY when the trials' class ids are actually known.
        // `trialClassIds` is `undefined` when a classes query is pending,
        // paused (offline) or errored; passing `[]` there is an empty
        // allowlist, which filters every registration out and reports zero as
        // fact. Omitting the key leaves the groups unscoped, and the cockpit
        // renders an explicit "scope unavailable" notice instead.
        ...(scopedTrialClassIds ? { trialClassIds: scopedTrialClassIds } : {}),
        pageIndex,
      }),
    [
      groups,
      pageIndex,
      classIds,
      entryIds,
      queues,
      state.search,
      scopedTrialClassIds,
      confirmedSharedHandlers,
    ]
  );
  const selection = useBulkSelection({
    items: builtPage.effectiveGroups,
    getItemId: getGroupKey,
    pruneToItems: true,
    resetKey: viewKey,
  });
  const visibleSelection = getVisiblePageSelectionState(
    builtPage.page.items,
    selection.selectedIds
  );
  const toggleVisiblePage = useCallback(() => {
    if (visibleSelection.allSelected) selection.deselectItems(builtPage.page.items);
    else selection.selectItems(builtPage.page.items);
  }, [builtPage.page.items, selection, visibleSelection.allSelected]);
  const queueCounts = useMemo(
    () =>
      state.search
        ? getShowRegistrationQueueCounts(groups)
        : getScopedShowRegistrationQueueCounts(groups, classIds, scopedTrialClassIds),
    [groups, classIds, state.search, scopedTrialClassIds]
  );
  // WHOLE-SHOW totals, and said so only when they are true of what is on
  // screen (MYK9-635). A scope cannot be applied to them honestly: the class
  // filter keeps whole REGISTRATIONS whose entries touch the class, so summing
  // `entryCount` over them counts entries in other classes too -- one
  // registration with e1 in class-a and e2 in class-b, scoped to class-a, reads
  // "1 registration, 2 entries". Search is worse: the chip counts already fall
  // back to the whole show. Rather than print a number that is wrong for the
  // current view -- which IS the bug this line exists to fix -- the line is
  // withheld while a scope or a search is active. The chips and the queue's own
  // "Showing X-Y of N" describe the filtered view.
  const queueTotals = useMemo(() => summarizeShowRegistrationTotals(groups), [groups]);
  const queueTotalsDescribeWholeShow =
    !state.search && state.classIds.length === 0 && state.trialIds.length === 0;
  const focusedGroup =
    builtPage.effectiveGroups.find(group => group.groupKey === state.registrationKey) ??
    builtPage.page.items[0] ??
    null;
  const focusedGroupIsVisible =
    !state.registrationKey ||
    builtPage.effectiveGroups.some(group => group.groupKey === state.registrationKey);

  useEffect(() => {
    if (!canValidateFocus || focusedGroupIsVisible) return;
    setSearchParams(previous => writeCockpitFocus(previous, null), {
      replace: true,
      preventScrollReset: true,
    });
  }, [canValidateFocus, focusedGroupIsVisible, setSearchParams]);

  const updateParams = useCallback(
    (writer: (previous: URLSearchParams) => URLSearchParams) => {
      setSearchParams(previous => writer(previous), { replace: true, preventScrollReset: true });
    },
    [setSearchParams]
  );

  return {
    state,
    groups,
    queueCounts,
    queueTotals,
    queueTotalsDescribeWholeShow,
    page: builtPage.page,
    effectiveGroups: builtPage.effectiveGroups,
    matchingEntryIdsByGroup: builtPage.matchingEntryIdsByGroup,
    focusedGroup,
    selection: {
      ...selection,
      isAllSelected: visibleSelection.allSelected,
      isPartiallySelected: visibleSelection.partiallySelected,
      toggleAll: toggleVisiblePage,
    },
    setPageIndex: (nextPageIndex: number) => setPageState({ viewKey, pageIndex: nextPageIndex }),
    /** The checked registration queues; switches back from an exception list if one is open. */
    setQueues: (queues: readonly ShowRegistrationQueue[]) =>
      updateParams(previous =>
        writeCockpitQueues(writeCockpitTab(previous, 'registrations'), queues)
      ),
    setSearch: (search: string) => updateParams(previous => writeCockpitSearch(previous, search)),
    // Focus changes are navigable work steps. Push them into history so browser
    // Back/Forward can move between focused registrations without losing scope.
    setFocus: (registrationKey: string | null) =>
      setSearchParams(previous => writeCockpitFocus(previous, registrationKey), {
        preventScrollReset: true,
      }),
    setScope: (trialIds: readonly string[], classIds: readonly string[]) =>
      updateParams(previous => writeCockpitScope(previous, trialIds, classIds)),
    setTab: (tab: EntryManagementCockpitTab) =>
      updateParams(previous => writeCockpitTab(previous, tab)),
    setException: (exception: EntryManagementException) =>
      updateParams(previous => writeCockpitException(previous, exception)),
  };
}
