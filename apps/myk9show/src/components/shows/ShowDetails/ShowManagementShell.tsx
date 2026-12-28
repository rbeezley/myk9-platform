import { getPublishRequirementsHref } from '@/features/publishing/publishAttention';
import { Suspense, lazy, useMemo, useState, useEffect } from 'react';
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getSelectClassesHref, SELECT_CLASSES } from '@/pages/secretary/selectClassesRoutes';
import { requestJudgeListScroll } from '@/features/show-map/cockpit/useScrollToClassSelection';
import { useQueryClient } from '@tanstack/react-query';
import { PageShell } from '@/components/common/PageShell';
import { ErrorState } from '@/components/common/ErrorState';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { EntryDataUnavailableNotice } from './EntryDataUnavailableNotice';
import { StorageNotKeptNotice } from './StorageNotKeptNotice';
import { ShowHeader } from './ShowHeader';
import { ShowHeaderControls } from './ShowHeaderControls';
import { ShowHeadingMenu } from './ShowHeadingMenu';
import { ShowEditButton } from './ShowEditButton';
import { ShowStatusLine } from './ShowStatusLine';
import { plainStatusWord } from '@/components/shows/showStatusWords';
import { SHOW_TAB_STRIP_CLASS } from './showStickyLayout';
import { ShowEditPanel } from '@/components/panels/edit/ShowEditPanel';
import { useTrialRowActions } from '@/components/shows/tabs/useTrialRowActions';
import { showDeleteDetail } from '@/features/delete';
import { useAuthContext } from '@/hooks/useAuthContext';
import { canDeleteShowForClub } from '@/components/clubs/ClubDetails/clubPermissions';
import type { ShowPageTabsProps } from '@/components/shows/ShowDetails/showPageTabsProps';
import { PrimaryTabs, type PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { TabsContent } from '@/components/ui/tabs';
import {
  premiumPublishDraftKey,
  runPremiumPublishOperation,
} from '@/features/premium/premiumPublishCoordinator';
import {
  classifyPremiumPublishError,
  PremiumPublishError,
  premiumPublishFailureMessage,
} from '@/features/premium/premiumPublishErrors';
import { fetchShowJudgesForPublish, saveShowJudgeChanges } from '@/services/database/judges';
import { PREMIUM_JUDGE_AFFILIATIONS_KEY } from '@/services/database/judges/judgeAffiliations';
import { waitForShowSync } from '@/features/premium/waitForShowSync';
import { refreshShowBeforeSave } from './refreshShowBeforeSave';
import {
  SHOW_EDIT_FOCUS_PARAM,
  SHOW_EDIT_TAB_PARAM,
  SHOW_EDIT_TRIAL_PARAM,
  normalizeShowEditFocus,
  normalizeShowEditTab,
  DEFAULT_SHOW_EDIT_TAB,
  type ShowEditFocus,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';
import { useShowStore, type ShowInput } from '@/store/showStore';
import { showQueryKeys } from '@/hooks/queries/useShowsDatabase';
import { MANAGER_SHOW_TABS, type ShowTabId } from '@/routes/showManagementSections';
import { publishAnchorFromHash } from '@/features/show-workbench/setupReadinessSignals';
import type { Show } from '@/types/show-types';
import type { GeneratedPremium } from '@/types/premium-types';
import { ShellCountPublisher, useTabsWithAttentionCount } from '@/features/show-map/tabCount';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { premiumOrganizationMismatch } from './showFormPremiumSync';
import { fetchPremiumFacts } from '@/features/premium/fetchPremium';
import { applyEditorCopyToPremium } from '@/features/premium/premiumEditorCopy';
import { showHeroParent } from './showHeroParent';
import { showPublishBlockersQueryKey } from '@/features/publishing/usePublishBlockers';
import { carriedClassSearch } from './showTabClass';
import { WelcomeTourHost } from '@/features/welcome-tour/WelcomeTourHost';
import type { HeroViewer } from '@/components/common/heroParentLink';

const ShowHomeCockpit = lazy(() =>
  import('@/pages/secretary/ShowWorkbenchShowDeskPage').then(module => ({
    default: module.ShowWorkbenchShowDeskPage,
  }))
);

export interface ShowManagementShellProps {
  show: Show;
  /** From the fast-loader; gates the delete dialog (null on a list-fallback load). */
  showId: string | null;
  catalogEntryCount: number;
  canonicalShowHref: string;
  activeManagementSection: string | undefined;
  /** The fully-built tab data, handed to every tab page through the outlet. */
  tabs: ShowPageTabsProps;
  /** The show tabs with their badges (`buildShowManagementTabDefs`). */
  sectionTabs: PrimaryTabDef[];
  entryDataState?: 'ready' | 'loading' | 'error';
  onRetryEntryData?: (() => void) | undefined;
  /** Whether the hero's parent links may be followed (see `heroParentLink`). Safe default: no. */
  heroViewer?: HeroViewer;
}

/**
 * The management surface for anyone who manages this show — site admin,
 * club-scoped secretary, or club-scoped CLUB ADMIN (MYK9-630 phase 3; before it
 * club admins were held on the exhibitor view by a second, narrower predicate,
 * which is what made the old settings link inert for them, MYK9-653).
 *
 * The show hero with staff actions
 * (presence, status, edit/delete), the publish row, the section nav, and either
 * the active management section (`<Outlet/>`) or the shared tabbed body. Owns the
 * edit/delete dialogs and the save pipeline. Presence UI relies on the
 * ShowPresenceProvider the router wraps this shell in.
 */
type AuthorizedShowManagementShellProps = ShowManagementShellProps & {
  canManageShow: boolean;
};

/**
 * Keep the management tree structurally absent until the canonical ownership
 * answer is final. In particular, a disabled publish query may still have
 * cached data, so passing a false flag into mounted management children is not
 * enough to prevent stale controls from flashing during auth transitions.
 */
export function ShowManagementShell(props: ShowManagementShellProps) {
  const manageScope = useShowManageScope(props.show.id);
  const queryClient = useQueryClient();

  if (manageScope.status === 'resolving') {
    return (
      <PageShell>
        <LoadingSkeleton variant="cards" count={3} heading="Checking show access" />
      </PageShell>
    );
  }

  if (manageScope.status === 'unavailable') {
    return (
      <PageShell>
        <ErrorState
          message="We couldn't verify show access."
          description="The management view is paused until show access can be confirmed."
          onRetry={() => {
            void queryClient.invalidateQueries({ queryKey: showQueryKeys.detail(props.show.id) });
          }}
          headingLevel={1}
        />
      </PageShell>
    );
  }

  if (!manageScope.canManage) return null;

  return <AuthorizedShowManagementShell {...props} canManageShow={manageScope.canManage} />;
}

function AuthorizedShowManagementShell({
  show,
  showId,
  catalogEntryCount,
  canonicalShowHref,
  activeManagementSection,
  tabs,
  sectionTabs,
  entryDataState = 'ready',
  onRetryEntryData,
  heroViewer = 'public',
  canManageShow,
}: AuthorizedShowManagementShellProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tabsWithAttention = useTabsWithAttentionCount(show.id, sectionTabs);
  const [searchParams, setSearchParams] = useSearchParams();
  const updateShowLocally = useShowStore(s => s.updateShow);
  // Read from the ROUTER's params, not `window.location`: this shell is mounted
  // by the router, and an in-app navigation that never touches `window.location`
  // must be seen the same way a cold load is. Captured in a `useState`
  // INITIALIZER, which runs once on the first render -- the effect below strips
  // both params straight after, and reading them during a later render would
  // come back null and snap the panel back to Basic Info while the secretary
  // was looking at Judges (F4/F12).
  const [showEditPanel, setShowEditPanel] = useState(() => searchParams.get('edit') === 'true');
  const [editPanelTab, setEditPanelTab] = useState<ShowEditTab>(() =>
    normalizeShowEditTab(searchParams.get(SHOW_EDIT_TAB_PARAM))
  );
  // A one-shot control for the panel to scroll to (MYK9-2836, MYK9-2837); cleared on arrival.
  const [editFocus, setEditFocus] = useState<ShowEditFocus | null>(() =>
    normalizeShowEditFocus(searchParams.get(SHOW_EDIT_FOCUS_PARAM))
  );
  const editParam = searchParams.get('edit');
  useEffect(() => {
    // Strip both so a refresh or a shared URL does not reopen the editor. Keyed
    // on `editParam` rather than mount, because an in-app edit link can put it
    // back on a page that is already mounted.
    const hadEdit = searchParams.get('edit') === 'true';
    const hadTab = searchParams.get(SHOW_EDIT_TAB_PARAM) !== null;
    const hadFocus = searchParams.get(SHOW_EDIT_FOCUS_PARAM) !== null;
    if (hadEdit || hadTab || hadFocus) {
      searchParams.delete('edit');
      searchParams.delete(SHOW_EDIT_TAB_PARAM);
      searchParams.delete(SHOW_EDIT_FOCUS_PARAM);
      setSearchParams(searchParams, { replace: true });
    }
  }, [editParam]);

  // Reopening from an edit link should start on Basic Info, not on whatever tab
  // a deep link once asked for -- the deep link is a one-shot instruction, not
  // a preference.
  const [editPanelOpenedByLink, setEditPanelOpenedByLink] = useState(
    () => searchParams.get('edit') === 'true'
  );
  const openEditPanel = () => {
    setEditPanelOpenedByLink(false);
    setShowEditPanel(true);
  };

  // An in-app edit link can replace the search without remounting this shell,
  // so the initializer above can never see a newly-arrived `edit=true`. This
  // is React's "adjust state when an input changes" pattern, during render on
  // purpose: the same thing in an effect costs a second render pass with the
  // panel shut and trips the cascading-renders lint.
  const [seenEditParam, setSeenEditParam] = useState(editParam);
  if (editParam !== seenEditParam) {
    setSeenEditParam(editParam);
    // A later arrival opens on the tab ITS link names (Details' "Venue, rules & features" link), or on
    // Basic Info when the link names none: a tab from an earlier load is a one-shot instruction,
    // not a standing preference.
    if (editParam === 'true') {
      setEditFocus(normalizeShowEditFocus(searchParams.get(SHOW_EDIT_FOCUS_PARAM)));
      const requestedTab = searchParams.get(SHOW_EDIT_TAB_PARAM);
      if (requestedTab !== null) {
        setEditPanelTab(normalizeShowEditTab(requestedTab));
        setEditPanelOpenedByLink(true);
        setShowEditPanel(true);
      } else {
        // The panel opens at the top, so a tab left over from an earlier link must not be kept.
        setEditPanelTab(DEFAULT_SHOW_EDIT_TAB);
        openEditPanel();
      }
    }
  }

  // Edit show's "Assign judges to classes" (MYK9-3661) waits for the panel to close, and re-asks until
  // the router shows it: after a deep link the Show Desk can still write its own `focus` over it.
  const [selectClassesAsked, setSelectClassesAsked] = useState(false);
  const inSelectClasses =
    searchParams.get('select') === SELECT_CLASSES && searchParams.get('group') === 'judge';
  useEffect(() => {
    if (!selectClassesAsked || showEditPanel || !show.id) return;
    requestJudgeListScroll(); // Before the move: from another tab the move remounts this shell.
    if (!inSelectClasses) {
      navigate(getSelectClassesHref(show.id, undefined, { groupBy: 'judge' }));
      return;
    }
    // Settled only once nothing else has moved the page by the next tick.
    const settled = setTimeout(() => setSelectClassesAsked(false), 0);
    return () => clearTimeout(settled);
  }, [selectClassesAsked, showEditPanel, show.id, navigate, searchParams, inSelectClasses]);

  // Show Edit's "Change day" buttons open the trial's own Edit Trial here, on this page (MYK9-2375).
  // So does Needs Attention's "Add event number" (MYK9-3585), through a one-shot query param.
  const { trialDialogs, changeTrialDay, editTrial } = useTrialRowActions(
    show.id || '',
    canManageShow
  );
  const editTrialId = searchParams.get(SHOW_EDIT_TRIAL_PARAM);
  useEffect(() => {
    if (!editTrialId) return;
    searchParams.delete(SHOW_EDIT_TRIAL_PARAM);
    setSearchParams(searchParams, { replace: true });
    editTrial(editTrialId);
  }, [editTrialId]);

  // Hidden for a viewer `soft_delete_show` would refuse (a show-scoped secretary, say).
  const { userWithRoles } = useAuthContext();
  const canDeleteShow = canDeleteShowForClub(userWithRoles, {
    clubId: show.clubId,
    showId: show.id,
  });
  const entryDataUnavailable = entryDataState !== 'ready';
  // Any other child route (a legacy redirect's one frame) lights Show Desk, the show home.
  const activeTabId: ShowTabId =
    MANAGER_SHOW_TABS.find(tab => tab.path === activeManagementSection)?.id ?? 'overview';
  const location = useLocation();
  const { hash, search } = location;
  const goToTab = (id: string) => {
    const tab = MANAGER_SHOW_TABS.find(item => item.id === id);
    if (!tab) return;
    // The class being worked on travels with the secretary (MYK9-1996).
    const classSearch = carriedClassSearch(activeTabId, tab.id, location.search);
    // Replace, never push (owner decision 5): Back from a tab leaves the show.
    navigate(`${tab.path ? `${canonicalShowHref}/${tab.path}` : canonicalShowHref}${classSearch}`, {
      replace: true,
    });
  };

  // The shared dialog has already purged the show and refreshed its lists.
  const handleShowDeleted = () => navigate('/shows');

  const isShowDesk = !activeManagementSection;
  // Every `#setup-publish*` link (readiness signals, the status-line nudge) means the publish
  // cards, and those live on Details (MYK9-1683). Replace, like a tab click, so Back leaves the show.
  const publishAnchor = publishAnchorFromHash(hash);
  useEffect(() => {
    if (publishAnchor && activeManagementSection !== 'about') {
      navigate(`${canonicalShowHref}/about${search}#${publishAnchor}`, { replace: true });
    }
  }, [publishAnchor, activeManagementSection, canonicalShowHref, search, navigate]);
  const openPublishing = (anchor: string) =>
    navigate(`${canonicalShowHref}/about#${anchor}`, { replace: true });
  const detailsEntryCount = entryDataUnavailable ? null : catalogEntryCount;
  const outletContext = useMemo(
    () => ({ ...tabs, managerEntryCount: detailsEntryCount }),
    [tabs, detailsEntryCount]
  );

  return (
    <>
      <PageShell>
        <>
          {/* No breadcrumb row on the workbench (MYK9-3247, owner 2026-12-21): the tab strip keeps
              one height on every tab, and the header's back chevron (up to md) and the rail's
              Home (from md) lead out of the show. */}
          <ShowHeader
            name={show.name || 'Untitled Show'}
            organization={show.organization}
            startDate={show.startDate}
            endDate={show.endDate}
            parent={showHeroParent(show, { viewer: heroViewer })}
            entryCount={detailsEntryCount}
            controls={<ShowHeaderControls show={show} />}
            // The same menu and status row on every tab, so the header never changes shape (MYK9-3428).
            menu={<ShowHeadingMenu show={show} />}
            action={<ShowEditButton onClick={openEditPanel} />}
            // Inside a show the chevron climbs one level, to Show Desk (MYK9-3056); Show Desk's own
            // way up is the Shows list.
            backHref={isShowDesk ? '/shows' : canonicalShowHref}
            backLabel={isShowDesk ? 'Back to Shows' : 'Back to Show Desk'}
            statusOnOwnRow
            phoneStatusWord={plainStatusWord(show.status)}
            status={
              <ShowStatusLine
                show={show}
                canManageShow={canManageShow}
                showPublishing={isShowDesk}
                onOpenPublishing={openPublishing}
                onSeeBlockers={() => navigate(getPublishRequirementsHref(show.id))}
              />
            }
          />
        </>

        {canManageShow && (
          <StorageNotKeptNotice key={show.id} endDate={show.endDate} showId={show.id} />
        )}

        {entryDataUnavailable && (
          <EntryDataUnavailableNotice
            state={entryDataState === 'loading' ? 'loading' : 'error'}
            onRetry={onRetryEntryData}
          />
        )}

        {/* INTENT: ONE horizontal row on this page, and it is the tabs
            (MYK9-630 phase 2). The five standalone page links that used to sit
            above the tab strip are gone: every tab below IS one of those
            pages. Anything else that navigates from here is an inline link
            inside the body, or a verb in the header Actions menu. On a phone with enlarged text
            that one strip wraps into rows of tabs (owner, 2026-12-21). */}
        {show?.id && (
          <PrimaryTabs
            tabs={tabsWithAttention}
            value={activeTabId}
            onValueChange={goToTab}
            className="show-workbench mt-2 max-sm:!mt-0 lg:!mt-2"
            stripClassName={SHOW_TAB_STRIP_CLASS}
            fit
            snug
            wrapRows
          >
            <TabsContent value={activeTabId}>
              {activeManagementSection ? (
                <Outlet context={outletContext} />
              ) : (
                // MYK9-955: the manager Show Desk IS the secretary's home -- the Show Day
                // cockpit, one consistent view before, during and after the show; Select
                // classes is a mode of its schedule (MYK9-1324). The exhibitor view is
                // ShowExhibitorView.
                <Suspense fallback={<LoadingSkeleton variant="cards" count={2} />}>
                  <ShowHomeCockpit />
                </Suspense>
              )}
            </TabsContent>
          </PrimaryTabs>
        )}
      </PageShell>

      <ShellCountPublisher show={show} section={activeManagementSection} />
      <WelcomeTourHost show={show} isShowDesk={isShowDesk} />
      {trialDialogs}
      <ShowEditPanel
        open={showEditPanel}
        initialTab={editPanelOpenedByLink ? editPanelTab : DEFAULT_SHOW_EDIT_TAB}
        initialFocus={editFocus}
        onFocusHandled={() => setEditFocus(null)}
        onClose={() => {
          setEditFocus(null);
          setShowEditPanel(false);
        }}
        onEditTrial={canManageShow ? changeTrialDay : undefined}
        onAssignJudges={canManageShow ? () => setSelectClassesAsked(true) : undefined}
        showId={show.id || ''}
        showName={show.name || ''}
        initialShowData={show || {}}
        onDelete={
          showId && canDeleteShow
            ? {
                kind: 'show',
                objectLabel: 'show',
                targets: [
                  {
                    id: showId,
                    name: show.name || 'Untitled show',
                    detail: showDeleteDetail(show),
                    context: { showId, showStatus: show.status },
                  },
                ],
                onDeleted: handleShowDeleted,
              }
            : undefined
        }
        onSave={async showData => {
          if (show.id) {
            const id = show.id;
            const publishableShowData = showData as Partial<ShowInput> & {
              publishExperience?: boolean;
              generatedPremium?: GeneratedPremium;
              inkSaver?: boolean;
            };
            const persistShowChanges = async () => {
              // MYK9-2361: start from the server's current row (a moved trial day rewrites it).
              await refreshShowBeforeSave(id);
              const localShow = await updateShowLocally(id, showData as Partial<ShowInput>);
              if (!localShow) {
                throw new Error('Show was not available in the local store.');
              }
              // Save only what the secretary changed in the judge list: the
              // loaded list can be empty because a device read failed, and
              // replacing it deleted the real judges (MYK9-772).
              await saveShowJudgeChanges(
                id,
                show.assignedJudges || [],
                showData.assignedJudges || []
              );
              // MYK9-2292: the premium checklist's affiliation read names the roster's judges.
              void queryClient.invalidateQueries({ queryKey: [PREMIUM_JUDGE_AFFILIATIONS_KEY] });
              // `localShow` is a StoreShow and carries no `trials`; merge rather
              // than replace, or the query's embedded trials are wiped (MYK9-676).
              queryClient.setQueryData<Show>(showQueryKeys.detail(id), current => ({
                ...current,
                ...localShow,
              }));
              queryClient.setQueryData<Show[]>(showQueryKeys.lists(), current =>
                current?.map(s => (s.id === id ? { ...s, ...localShow } : s))
              );
            };

            if (publishableShowData.publishExperience && publishableShowData.generatedPremium) {
              // Save the edits first. Publication can fail before it ever asks
              // for the premium (reservation denied, RPC unavailable, or a
              // lost-response retry that reconciles as already committed), and
              // none of those may discard what the secretary just typed.
              await persistShowChanges();
              // MYK9-2213: a draft built for another organization is never published as this one.
              const orgMismatch = premiumOrganizationMismatch(
                publishableShowData.generatedPremium,
                (showData as Partial<ShowInput>).organization
              );
              if (orgMismatch) throw new PremiumPublishError(orgMismatch, 'experience-snapshot');
              try {
                // MYK9-2244: the published facts are the server's current ones (the same
                // facts-only call the Edit show preview uses); the editor contributes only its
                // narratives, supplemental fields and style. Never copied onto the show row.
                await waitForShowSync(id);
                // Refuses (judges-syncing) while this device's judge picks have not reached the
                // server; the judges printed are the server's own, from the facts call.
                await fetchShowJudgesForPublish(id);
                const facts = await fetchPremiumFacts(id);
                // Narratives written for another organization are never printed under this one's
                // facts (the organization may have changed on another device since the editor
                // opened).
                if (facts.org !== publishableShowData.generatedPremium.org) {
                  throw new PremiumPublishError(
                    `The premium was built for ${publishableShowData.generatedPremium.org} but the show is now ${facts.org}`,
                    'experience-snapshot',
                    'organization-changed'
                  );
                }
                const premium = applyEditorCopyToPremium(facts, {
                  style: facts.style,
                  supplemental: publishableShowData.generatedPremium.supplemental,
                  narratives: publishableShowData.generatedPremium.narratives,
                });
                await runPremiumPublishOperation({
                  showId: id,
                  mode: 'draft',
                  intentKey: premiumPublishDraftKey({
                    premium,
                    inkSaver: Boolean(publishableShowData.inkSaver),
                  }),
                  inkSaver: Boolean(publishableShowData.inkSaver),
                  createPremium: async () => premium,
                });
              } catch (error) {
                const classified = classifyPremiumPublishError(error, 'experience-snapshot');
                throw new PremiumPublishError(
                  premiumPublishFailureMessage(classified),
                  classified.stage,
                  classified.code,
                  error
                );
              }
              queryClient.invalidateQueries({ queryKey: ['shows', id, 'publish-info'] });
              queryClient.invalidateQueries({ queryKey: showPublishBlockersQueryKey(id) });
              queryClient.invalidateQueries({
                queryKey: ['shows', id, 'published-experience-content'],
              });
              queryClient.invalidateQueries({ queryKey: showQueryKeys.detail(id) });
              queryClient.invalidateQueries({ queryKey: showQueryKeys.lists() });
            } else {
              await persistShowChanges();
            }
          }
          // The panel closes itself once every part has saved (MYK9-3680); closing here would
          // shut it before Officials saved, or under the move view.
        }}
      />
    </>
  );
}
