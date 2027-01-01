import React, { useEffect, useMemo } from 'react';
import { countShowTotals } from '@/features/_shared/showTotals';
import { useParams, useNavigate, useSearchParams, useMatch, useLocation } from 'react-router-dom';
import { readEntryDogId, withEntryDogContext } from '@/features/registration/entryDogContext';
import { ManagerEnterDogButton } from './ShowDetailsPage.enterDogButton';
import { type PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { useUrlTab } from '@/hooks/useUrlTab';
import { useEnsureShowLoaded } from '@/hooks/useEnsureShowLoaded';
import { PastShowNotDownloadedNotice } from '@/components/shows/PastShowNotDownloadedNotice';
import { useEntryOpenBoundaryTick } from '@/hooks/useEntryOpenBoundaryTick';
import { showEntryWindow } from '@/features/_shared/landing/entryWindowContext';
import { resolveOverviewJudgesWithRoster } from '@/components/shows/overview/overviewJudges';
import { type TrialStats } from '@/components/shows/tabs/trialStats';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { useShowsQuery } from '@/hooks/queries/useShowsDatabase';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useShowLandingData } from '@/hooks/useShowLandingData';
import { useNavigationPerformance } from '@/hooks/useNavigationPerformance';
import { useAuthContext } from '@/hooks/useAuthContext';
import { isAccountSession, isPublicGuest } from '@/hooks/guestServerRead';
import { useShowManageGate } from './ShowDetailsPage.viewer';
import { usePublishPageManagerView } from '@/features/admin-help/pageManagerView';
import { showBreadcrumbs } from './ShowDetailsPage.breadcrumbs';
import { useTrialStore } from '@/store/trialStore';
import { resolveEntryClassInventory } from './ShowDetailsPage.entryInventory';
import type { SyncableTrialClass } from '@/store/trial-store-types';
import { CLASS_STATUS, normalizeClassStatus } from '@myk9/core';
import {
  useEntriesByShowQuery,
  useSecretaryShowEntriesQuery,
} from '@/hooks/queries/useEntriesDatabase';
import { useShowJudges } from '@/hooks/queries/useShowJudges';
import { useOrganizationAgreement } from '@/hooks/queries/useOrganizationAgreement';
import { useWarmShowWaivers } from '@/features/waivers/showWaiversQuery';
import { useOwnedDogs } from '@/hooks/useOwnedDogs';
import { ShowPublicLanding } from '@/components/shows/ShowDetails/ShowPublicLanding';
import { ShowManagementShell } from '@/components/shows/ShowDetails/ShowManagementShell';
import { ShowExhibitorView } from '@/components/shows/ShowDetails/ShowExhibitorView';
import { PracticeShowNotice } from '@/components/shows/PracticeShow';
import { heroViewerFromUser } from '@/components/common/heroParentLink';
import type { ShowPageTabsProps } from '@/components/shows/ShowDetails/showPageTabsProps';
import { resolveShowAudience } from './ShowDetailsPage.audience';
import { UnconfirmedReadNotice } from '@/pages/MyEntriesPage/modules/UnconfirmedReadNotice';
import { useShowWaitlist } from '@/components/shows/tabs/showEntries/useShowWaitlist';
import { useHasRingsideStaffAccess } from '@/features/at-show/useHasRingsideStaffAccess';
import {
  buildShowDetailTabDefs,
  buildShowManagementTabDefs,
  allowedExhibitorTabIds,
  resolveResultsTabCount,
} from './ShowDetailsPage.tabDefs';
import { useShowResults } from '@/hooks/queries/useShowResults';
import { withHiddenShowStatus } from '@/utils/hiddenShowEntryStatus';
import { getEntryStatus, entryPendingReasonFor } from '@/utils/entryStatusUtils';

// Shared primitives
import { PageShell } from '@/components/common/PageShell';
import { NotFoundState } from '@/components/common/NotFoundState';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { ErrorState } from '@/components/common/ErrorState';
import { countCatalogEntries } from '@/features/show-map/entryCounts';
import { ShowPresenceProvider } from '@/features/show-presence/ShowPresenceProvider';
import {
  SHOW_MANAGEMENT_SECTIONS,
  LEGACY_SHOW_SECTION_REDIRECTS,
  resolveLegacyTabTarget,
  resolveRetiredExhibitorTab,
} from '@/routes/showManagementSections';
import { useSubmittedEntryProjection } from '@/features/exhibitor-entry/useSubmittedEntryProjection';
import { markCurrentUserEntryClasses } from './ShowDetailsPage.publicClasses';
import { classTimeLabel, countExpectedEntriesByClass } from './ShowDetailsPage.classRows';
import { getTrialTimezone } from '@/features/registries';
import { NotShowManagerNotice } from '@/components/shows/NotShowManagerNotice';
import { PaymentLinkReturnNotice } from '@/features/payments/PaymentLinkReturnNotice';
import { isValidUUID } from '@/utils/validation';

const NO_STORE_TRIALS: never[] = [];
const NO_STORE_TRIAL_CLASSES: Record<string, never[]> = {};
const SHOW_OFFLINE_MESSAGE = "You're offline. Connect to the internet to see this show.";

/** Loads `/shows/:id` once and delegates to the public, exhibitor, or management surface. */
const ShowDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  // MYK9-2913: a completed show is loaded when opened (a first sync leaves it out).
  const pastShowLoad = useEnsureShowLoaded(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const managementSectionMatch = useMatch('/shows/:id/:section/*');
  const { endNavigation } = useNavigationPerformance();
  const { user, loading: authLoading, userWithRoles, rbacLoading, personId } = useAuthContext();
  const canReadEntryRows = isAccountSession(user);
  // MYK9-783: a guest's (passcode included) trials and classes come from
  // useShowLandingData, never the device store (what an earlier session saw).
  const isGuest = isPublicGuest(user, authLoading);
  const trials = useTrialStore(s => (isGuest ? NO_STORE_TRIALS : s.trials));
  const trialClasses = useTrialStore(s => (isGuest ? NO_STORE_TRIAL_CLASSES : s.trialClasses));
  const trialClassesReadStatus = useTrialStore(s => s.trialClassesReadStatus);
  const loadTrials = useTrialStore(s => s.loadTrials);
  const loadTrialClasses = useTrialStore(s => s.loadTrialClasses);
  // Only the viewer's own dogs feed the exhibitor projection (MYK9-2975); the whole roster is
  // every dog on the system for staff.
  const dogs = useOwnedDogs(userWithRoles?.databaseUserId ?? personId);

  // Use fast show details loading with cache optimization
  const {
    showId,
    show: currentShow,
    isLoading: fastLoading,
    isError: fastError,
    isOffline: fastOffline,
    refetch: refetchShow,
    isFromCache,
    refreshFailed,
  } = useFastShowDetails(id);

  // Track navigation performance when data loads
  useEffect(() => {
    if (currentShow && !fastLoading) {
      endNavigation(isFromCache);
    }
  }, [currentShow, fastLoading, isFromCache, endNavigation]);

  // Replica-backed show list fallback: never for a guest or passcode (MYK9-779).
  const readsReplica = isAccountSession(user);
  const { data: shows = [] } = useShowsQuery({ enabled: readsReplica });
  const actualCurrentShow = useMemo(() => {
    if (currentShow) return currentShow;
    if (readsReplica && id && shows.length > 0) {
      return shows.find(show => show.id === id) || null;
    }
    return null;
  }, [currentShow, readsReplica, id, shows]);

  // `getEntryStatus` reads the clock on render; wake at each local midnight of the entry window
  // (the same zone rule it uses) so a page left open re-evaluates it as the window opens and
  // closes.
  // The show's entry window, resolved ONCE here and handed to the landing (MYK9-2686).
  const entryWindow = useMemo(() => showEntryWindow(actualCurrentShow), [actualCurrentShow]);
  useEntryOpenBoundaryTick(
    actualCurrentShow?.entryOpenDate,
    actualCurrentShow?.entryCloseDate,
    entryWindow.timeZone,
    {
      entryOpenTime: actualCurrentShow?.entryOpenTime,
      entryCloseTime: actualCurrentShow?.entryCloseTime,
    }
  );

  const canManageShow = useShowManageGate(actualCurrentShow?.clubId);
  usePublishPageManagerView(canManageShow);
  // MYK9-3137: a manager opening the show online leaves the registry's entry agreement on this
  // device, so a late entry can be taken at the table with no signal.
  useOrganizationAgreement(actualCurrentShow?.organization ?? '', canManageShow);
  // MYK9-3109: and the club waivers, so the desk can tick the paper copies with no signal.
  useWarmShowWaivers(actualCurrentShow?.id, canManageShow);
  const {
    data: secretaryEntries,
    isSuccess: secretaryEntriesLoaded,
    isError: secretaryEntriesIsError,
    refetch: refetchSecretaryEntries,
  } = useSecretaryShowEntriesQuery(id ?? '', Boolean(id && canManageShow));
  // The show-wide entries read below is the exhibitor's own-entries source; a manager's page reads
  // the secretary query above, so a second copy of every entry (the largest read on the page)
  // waits until that one has landed instead of sharing a cold device's bandwidth with it
  // (MYK9-2975). Until the show resolves nobody can tell whether they manage it, and a read
  // started in that gap is the duplicate, so it waits for the show too (nothing renders without it).
  const holdShowEntries =
    !actualCurrentShow ||
    (rbacLoading && !userWithRoles) ||
    (canManageShow && !secretaryEntriesLoaded && !secretaryEntriesIsError);
  const {
    data: showEntries = [],
    isLoading: showEntriesLoading,
    isError: showEntriesIsError,
  } = useEntriesByShowQuery(
    id || '',
    Boolean(id && isValidUUID(id) && canReadEntryRows && !holdShowEntries)
  );
  const entryDataState: 'ready' | 'loading' | 'error' = !canManageShow
    ? 'ready'
    : secretaryEntriesLoaded
      ? 'ready'
      : secretaryEntriesIsError
        ? 'error'
        : 'loading';
  const managerEntryDataUnavailable = canManageShow && entryDataState !== 'ready';
  const classEntryCountsUnavailable = canManageShow
    ? managerEntryDataUnavailable
    : showEntriesIsError;
  const effectiveShowEntries = useMemo(
    () => (canManageShow ? (secretaryEntries ?? []) : showEntries),
    [canManageShow, secretaryEntries, showEntries]
  );
  const catalogEntryCount = countCatalogEntries(effectiveShowEntries);
  // MYK9-3866: from the staff read, so an exhibitor's own-entries list is never totalled.
  const showTotals = useMemo(() => countShowTotals(secretaryEntries ?? []), [secretaryEntries]);
  const canonicalShowHref = actualCurrentShow?.id ? `/shows/${actualCurrentShow.id}` : '';
  const activeManagementSection = managementSectionMatch?.params.section;
  const isManagementSection = Boolean(
    activeManagementSection &&
    (SHOW_MANAGEMENT_SECTIONS.some(item => item.path === activeManagementSection) ||
      activeManagementSection in LEGACY_SHOW_SECTION_REDIRECTS ||
      activeManagementSection === 'classes')
  );
  useEffect(() => {
    if (!id || !isValidUUID(id)) return;
    void loadTrials();
    void loadTrialClasses();
  }, [id, loadTrials, loadTrialClasses]);

  // Get associated trials for secretary view
  const showId_ = actualCurrentShow?.id;
  const { data: showJudgeRoster = [] } = useShowJudges(showId_);
  const associatedTrials = useMemo(
    () =>
      showId_
        ? trials
            .filter(t => t.showId === showId_)
            .sort((a, b) => {
              const orderA = a.order ? parseInt(a.order, 10) : Infinity;
              const orderB = b.order ? parseInt(b.order, 10) : Infinity;
              if (orderA !== orderB) return orderA - orderB;
              return (a.trialDate || '').localeCompare(b.trialDate || '');
            })
        : [],
    [showId_, trials]
  );

  // Anon / cold-store fallback data layer for the public read path: trials,
  // classes, and per-trial stats fetched via anon-safe PostgREST when the
  // replicated store is cold (guest session). See useShowLandingData.
  const { landingTrials, publicShowClasses, publicTrialStats, publicClassInventoryResolved } =
    useShowLandingData(
      showId_,
      associatedTrials,
      canReadEntryRows && !showEntriesIsError ? showEntries : null,
      !canReadEntryRows && !authLoading
    );
  // For tabs/counts/derivations, treat landingTrials as the effective trial
  // list: it IS associatedTrials when the store is warm, and the anon-safe
  // public rows when the store is cold. (Lane 3.7)
  const effectiveTrials = landingTrials;

  const {
    projection: submittedEntryProjection,
    ownedEntryRows: exhibitorEntryRows,
    state: exhibitorEntryDataState,
  } = useSubmittedEntryProjection({
    entries: showEntries,
    dogs,
    // The people lookup behind `databaseUserId` is network-only; the device-cached pairing
    // (`personId`) is what a cold offline boot still knows (MYK9-2819).
    databaseUserId: userWithRoles?.databaseUserId ?? personId,
    isLoading: showEntriesLoading,
    isError: showEntriesIsError,
  });
  const userEntryClassIds = submittedEntryProjection.activeClassIds;
  const hasUserEntries = submittedEntryProjection.hasActiveEntries;
  const hasOwnedEntryHistory = submittedEntryProjection.historyCount > 0;
  const isAuthenticated = !!user;
  // A place in line or an open offer is enough for this page (MYK9-3365). The page does not wait
  // on that read, so someone with only a place sees the public page until it answers.
  const {
    places: waitlistPlaces,
    error: waitlistError,
    retry: retryWaitlist,
  } = useShowWaitlist(showId_ ?? '');
  const hasWaitlistPlace =
    waitlistPlaces.length > 0 || submittedEntryProjection.hasOpenWaitlistOffer;
  const hasRingsideAccess = useHasRingsideStaffAccess(id, actualCurrentShow?.clubId);
  const requestedTab = searchParams.get('tab');
  const entryDogId = readEntryDogId(searchParams);
  const isWaitingForExhibitorEntryDefault =
    isAuthenticated && !canManageShow && !requestedTab && exhibitorEntryDataState === 'loading';

  // ONE notion of "we do not yet know who this viewer is": RBAC is still
  // loading AND no roles have arrived. `!rbacLoading` alone is NOT it --
  // `useRbacLifecycle` flips `isLoading` back to true on every refresh
  // (focus, `online`, auth event, 15-minute safety net) while PRESERVING `userWithRoles`, so a narrower
  // predicate would drop an exhibitor's My Entries tab (and flip the body back
  // to Overview) mid-session. Same predicate the audience
  // gate uses, and the same shape as `areRolesResolved` in App.tsx.
  const viewerRolesUnresolved = rbacLoading && !userWithRoles;

  // Decide which surface this visitor sees, from the ONE manage gate
  // (`canManageShow`). Managers (site admin, club-scoped secretary, club-scoped
  // club admin) and management-section URLs reach the tabbed/management UI;
  // non-staff visitors with no entries get the styled marketing landing; an
  // authenticated visitor whose entries are still loading is held ('pending')
  // to avoid flashing the landing.
  const audience = resolveShowAudience({
    isManagementSection,
    forcePublicPreview: searchParams.get('preview') === 'public',
    canManageShow,
    rbacLoading: viewerRolesUnresolved,
    isAuthenticated,
    userEntriesLoading: exhibitorEntryDataState === 'loading',
    hasUserEntries: hasOwnedEntryHistory || hasWaitlistPlace,
    hasRingsideAccess,
  });

  // The Results badge counts what the Results tab renders: result groups from
  // view_public_entry_results, which withholds unreleased placements (MYK9-419).
  // Only the exhibitor has a Results badge (MYK9-2961: the manager's Finish tab carries none, so
  // a manager opening the show pays no read for it); the Results tab itself reuses the same key.
  const hasResultsTab = audience === 'exhibitor';
  const showResultsQuery = useShowResults(hasResultsTab && id && isValidUUID(id) ? id : undefined);
  const resultsCount = resolveResultsTabCount(showResultsQuery, actualCurrentShow?.status);

  // Tab state — URL-synced with dynamic allowed tabs.
  //
  // MYK9-630 phase 2 removed the hazard MYK9-634 was filed against: the
  // exhibitor "My Entries" tab and the manager "Entries" tab shared the id
  // `my-entries`, and `useShowManageGate` cannot tell "not a manager" from "not
  // resolved yet", so one id could resolve to two different bodies across a
  // single load. A manager has no `?tab=` strip at all now and
  // `?tab=my-entries` redirects to `/shows/:id/entries`, so the id is no longer
  // shared by anyone.
  //
  // NOT a claim that this was the observed production crash: on `origin/main`
  // the `pending` audience already held the page while roles were cold, and no
  // test reproduces that failure. See the PR body and MYK9-634.
  //
  // There is deliberately NO second "roles resolved" filter on this list. Round
  // 1 added one and round 2 found it unreachable: `viewerRolesUnresolved` is
  // exactly what makes the audience `'pending'`, and the page early-returns a
  // skeleton on `'pending'` before a tab is ever built. One gate, one place.
  const allowedTabs = useMemo(() => allowedExhibitorTabIds(isAuthenticated), [isAuthenticated]);
  const defaultTab =
    isAuthenticated &&
    !canManageShow &&
    !isWaitingForExhibitorEntryDefault &&
    (hasUserEntries || hasWaitlistPlace)
      ? 'my-entries'
      : 'schedule';
  const [activeTab, setTab] = useUrlTab(allowedTabs, defaultTab);

  // Entries each class is still expected to run, counted once (O(entries)) with the
  // shared accounting rule so this table agrees with the schedule card (MYK9-986).
  const entryCountByClassId = useMemo(
    () => countExpectedEntriesByClass(effectiveShowEntries),
    [effectiveShowEntries]
  );

  // Flatten trial classes for judge roster resolution and entry overlap detection
  const showClasses = useMemo(() => {
    return associatedTrials.flatMap(trial => {
      const classes: SyncableTrialClass[] = trialClasses[trial.id] || [];
      const timeZone = getTrialTimezone(trial);
      return classes.map(cls => ({
        id: cls.id,
        name: `${cls.element} ${cls.level}`,
        ...(cls.name ? { className: cls.name } : {}),
        element: cls.element,
        level: cls.level,
        section: cls.section || '',
        judgeName: cls.judgeName || '',
        ...(cls.judgeId ? { judgeId: cls.judgeId } : {}),
        ...(cls.runOrder != null ? { classOrder: cls.runOrder } : {}),
        trialId: trial.id,
        time: classTimeLabel(cls, timeZone),
        ring: cls.ring || null,
        status: cls.status || CLASS_STATUS.SCHEDULED,
        entryCount: classEntryCountsUnavailable ? null : (entryCountByClassId.get(cls.id) ?? 0),
        scoredCount: cls.completedEntries ?? 0,
        reopenedAfterCloseoutAt: cls.reopenedAfterCloseoutAt ?? null,
        resultsReleasedAt: cls.resultsReleasedAt ?? null,
        userHasEntry: userEntryClassIds.has(cls.id),
        trialDate: trial.trialDate || '',
        trialTimezone: timeZone,
        trialNumber: trial.trialNumber || '',
        trialName: trial.name || '',
      }));
    });
  }, [
    associatedTrials,
    trialClasses,
    userEntryClassIds,
    entryCountByClassId,
    classEntryCountsUnavailable,
  ]);

  // When the store has trials we keep the store-derived `showClasses` verbatim
  // (warm session, no behavior change); only a cold guest swaps in the public
  // PostgREST reshape from useShowLandingData.
  const effectiveShowClasses = useMemo(
    () =>
      showClasses.length > 0
        ? showClasses
        : markCurrentUserEntryClasses(publicShowClasses, userEntryClassIds),
    [showClasses, publicShowClasses, userEntryClassIds]
  );

  const effectiveJudges = useMemo((): ShowJudgeAssignment[] => {
    return resolveOverviewJudgesWithRoster(
      actualCurrentShow?.assignedJudges,
      showJudgeRoster,
      effectiveShowClasses
    );
  }, [actualCurrentShow, showJudgeRoster, effectiveShowClasses]);

  // Trial statistics for card display (class counts, entry counts, scoring progress)
  const trialStats = useMemo(() => {
    const stats: Record<string, TrialStats> = {};
    for (const trial of associatedTrials) {
      const classes = trialClasses[trial.id] || [];
      const trialEntryCount = classEntryCountsUnavailable
        ? null
        : classes.reduce((sum, c) => sum + (entryCountByClassId.get(c.id) ?? 0), 0);
      stats[trial.id] = {
        classCount: classes.length,
        entryCount: trialEntryCount,
        completedClasses: classes.filter(
          cls => normalizeClassStatus(cls.status) === CLASS_STATUS.COMPLETED
        ).length,
        hasStarted: classes.some(
          cls => normalizeClassStatus(cls.status) === CLASS_STATUS.IN_PROGRESS
        ),
      };
    }
    return stats;
  }, [associatedTrials, trialClasses, entryCountByClassId, classEntryCountsUnavailable]);

  // Same cold-store fallback for the Trials tab's per-trial stat cards
  // (publicTrialStats from useShowLandingData).
  const effectiveTrialStats = associatedTrials.length > 0 ? trialStats : publicTrialStats;

  const hasEntryClassInventory = resolveEntryClassInventory({
    storeTrialCount: associatedTrials.length,
    effectiveTrialCount: effectiveTrials.length,
    effectiveClassCount: effectiveShowClasses.length,
    trialClassesReadStatus,
    publicClassInventoryResolved,
  });

  // Redirect if no show ID
  useEffect(() => {
    if (!id) {
      navigate('/shows', { replace: true });
    }
  }, [id, navigate]);

  // A manager's `?tab=` is now a PAGE (MYK9-630 phase 2), so a bookmark, a
  // shared link or a reload on one lands on the tab it names instead of a
  // `?tab=` the manager's strip no longer has. This is also the honest fix for
  // the `?tab=my-entries` cold-load failure (MYK9-634): the manager's tab set
  // no longer changes shape underneath the URL half-way through the load,
  // because the manager has no `?tab=` tab set at all.
  //
  // Exhibitors keep their `?tab=` strip untouched — the guard is
  // `audience === 'management'`, which is also false under `?preview=public`.
  const legacyTabTarget =
    audience === 'management' && !activeManagementSection
      ? resolveLegacyTabTarget('manager', requestedTab)
      : undefined;
  useEffect(() => {
    if (!id || !legacyTabTarget) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('tab');
    for (const [key, value] of Object.entries(legacyTabTarget.search ?? {})) {
      nextParams.set(key, value);
    }
    const query = nextParams.toString();
    // The hash rides along, exactly as `LegacyShowSectionRedirect` does it: a
    // bookmark is as likely to carry `#…` as `?…`, and two redirect paths that
    // disagree about it is a bug waiting for whichever one is untested.
    navigate(
      `/shows/${id}${legacyTabTarget.path ? `/${legacyTabTarget.path}` : ''}${query ? `?${query}` : ''}${hash}`,
      { replace: true }
    );
  }, [hash, id, legacyTabTarget, navigate, searchParams]);

  // An exhibitor's old link (`?tab=details`, `?tab=classes`, a bare `#classes`) is sent to the
  // tab that holds it now, instead of silently opening the default tab.
  const retiredTarget =
    audience === 'exhibitor' ? resolveRetiredExhibitorTab(requestedTab, hash) : undefined;
  const retiredTab = retiredTarget?.tab;
  const retiredHash = retiredTarget?.hash;
  useEffect(() => {
    if (!retiredTab) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', retiredTab);
    navigate({ search: `?${nextParams.toString()}`, hash: retiredHash ?? '' }, { replace: true });
  }, [navigate, retiredHash, retiredTab, searchParams]);

  function handleRegisterForShow(): void {
    if (showId) {
      // Preserve any `?dogId=` the exhibitor arrived with so the wizard can
      // preselect the dog they pressed "Enter a show" on (MYK9-519).
      navigate(withEntryDogContext(`/shows/${showId}/register`, entryDogId));
    }
  }

  // Breadcrumbs for PageHeader
  const breadcrumbs = useMemo(
    () => showBreadcrumbs(canManageShow, actualCurrentShow, id),
    [canManageShow, actualCurrentShow, id]
  );

  // Tab definitions for PrimaryTabs (must be before early returns — rules of hooks)
  const tabDefs: PrimaryTabDef[] = useMemo(
    () =>
      buildShowDetailTabDefs({
        isAuthenticated,
        submittedEntryHistoryCount: submittedEntryProjection.historyCount,
        submittedEntryProjectionIsReady: submittedEntryProjection.isReady,
        resultsCount,
      }),
    [
      isAuthenticated,
      submittedEntryProjection.historyCount,
      submittedEntryProjection.isReady,
      resultsCount,
    ]
  );

  // The secretary's tabs. Built here because every badge reads data this
  // page already loaded -- the Entries badge in particular counts the SAME
  // `secretaryEntries` read the Entries tab renders from (MYK9-630 AC3).
  const sectionTabDefs: PrimaryTabDef[] = useMemo(() => buildShowManagementTabDefs(), []);

  // Loading state
  if (fastLoading) {
    return (
      <PageShell>
        <LoadingSkeleton variant="cards" count={3} heading="Loading show" />
      </PageShell>
    );
  }

  // Error state — fetch failed, or a guest's online-only read is offline
  if (fastError || fastOffline) {
    return (
      <PageShell>
        <ErrorState
          message={
            fastOffline ? SHOW_OFFLINE_MESSAGE : "We couldn't load this show. Please try again."
          }
          onRetry={refetchShow}
          headingLevel={1}
        />
      </PageShell>
    );
  }

  // Not found / no data
  if (!actualCurrentShow) {
    return (
      <PageShell>
        <NotFoundState entityName="Show" backTo="/shows" backLabel="Back to Shows" />
      </PageShell>
    );
  }

  if (audience === 'pending' || pastShowLoad === 'downloading') {
    return (
      <PageShell>
        <LoadingSkeleton variant="cards" heading="Loading show" />
      </PageShell>
    );
  }

  // Before the public branch: getEntryStatus always handled `not_yet_open`.
  const entryStatus = withHiddenShowStatus(
    getEntryStatus(actualCurrentShow, hasUserEntries, { hasEntryClassInventory }),
    actualCurrentShow.status,
    canManageShow
  );

  const notManagerNotice = (
    <>
      <NotShowManagerNotice visible={isAuthenticated && !canManageShow && !viewerRolesUnresolved} />
      <PastShowNotDownloadedNotice state={pastShowLoad} />
    </>
  );

  // MYK9-3509: on the public landing it goes below the landing's own clearance for the fixed
  // signed-out header, so the landing draws it.
  const paymentLinkNotice = (
    <>
      <PracticeShowNotice show={actualCurrentShow} />
      <PaymentLinkReturnNotice showId={actualCurrentShow.id} showName={actualCurrentShow.name} />
    </>
  );

  if (audience === 'public') {
    return (
      <>
        {notManagerNotice}
        {isAuthenticated && waitlistError && (
          <UnconfirmedReadNotice
            headline="We couldn't check your waitlist places for this show"
            onRetry={retryWaitlist}
          />
        )}
        <ShowPublicLanding
          key={actualCurrentShow.id}
          show={actualCurrentShow}
          landingTrials={landingTrials}
          offeredClasses={publicShowClasses}
          resultClasses={effectiveShowClasses}
          hasEntryClassInventory={hasEntryClassInventory}
          entryPendingReason={entryPendingReasonFor(entryStatus.status)}
          entryWindow={entryWindow}
          refreshFailed={refreshFailed}
          onRetry={() => void refetchShow()}
          styleMode={canManageShow ? 'manager-draft-preview' : 'public'}
          topNotice={paymentLinkNotice}
        />
      </>
    );
  }

  // The tab body is identical across both authed surfaces — build it once.
  const tabsProps: ShowPageTabsProps = {
    show: actualCurrentShow,
    tabs: tabDefs,
    activeTab,
    onTabChange: setTab,
    canManageShow,
    isAuthenticated,
    hasUserEntries,
    judges: effectiveJudges,
    classes: effectiveShowClasses,
    trials: effectiveTrials,
    trialStats: effectiveTrialStats,
    entryDataState,
    onRetryEntryData: () => void refetchSecretaryEntries(),
    exhibitorEntryRows,
    exhibitorEntryDataState,
  };

  // ShowPresenceProvider wraps only the authed surfaces (matching the prior
  // behavior where the public landing rendered outside it). Presence UI lives
  // in the management shell, which relies on this provider as an ancestor.
  return (
    <ShowPresenceProvider showId={id}>
      {notManagerNotice}
      {paymentLinkNotice}
      {audience === 'management' ? (
        <>
          {!activeManagementSection && (
            <ManagerEnterDogButton
              showId={actualCurrentShow.id}
              entryDogId={entryDogId}
              canEnter={actualCurrentShow.status !== 'draft' && entryStatus.canEnter}
            />
          )}
          <ShowManagementShell
            heroViewer={heroViewerFromUser(user)}
            show={actualCurrentShow}
            showId={showId}
            catalogEntryCount={catalogEntryCount}
            showTotals={showTotals}
            canonicalShowHref={canonicalShowHref}
            activeManagementSection={activeManagementSection}
            tabs={tabsProps}
            sectionTabs={sectionTabDefs}
            entryDataState={entryDataState}
            onRetryEntryData={() => void refetchSecretaryEntries()}
          />
        </>
      ) : (
        <ShowExhibitorView
          heroViewer={heroViewerFromUser(user)}
          show={actualCurrentShow}
          breadcrumbs={breadcrumbs}
          entryStatus={entryStatus}
          hasUserEntries={hasUserEntries}
          hasWaitlistPlace={hasWaitlistPlace}
          onRegister={handleRegisterForShow}
          isManagementSection={isManagementSection}
          isWaitingForEntryDefault={isWaitingForExhibitorEntryDefault}
          tabs={tabsProps}
        />
      )}
    </ShowPresenceProvider>
  );
};

export default ShowDetailsPage;
