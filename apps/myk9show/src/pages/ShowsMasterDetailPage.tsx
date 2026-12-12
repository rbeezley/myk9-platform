import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Outlet, useMatch } from 'react-router-dom';
import { List, PanelLeftClose } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { MasterDetailLayout, MASTER_DETAIL_QUERY } from '@/components/layout/MasterDetailLayout';
import { readSavedListPercent } from '@/components/layout/masterDetailStorage';
import { ShowsPaneList } from '@/components/shows/browse/ShowsPaneList';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useViewPreference } from '@/hooks/useViewPreference';
import { isAccountSession } from '@/hooks/guestServerRead';
import { UserRole } from '@/types/auth-types';
import { SHOW_MANAGEMENT_SECTIONS } from '@/routes/showManagementSections';
import { ShowsPaneToggleContext } from '@/components/shows/ShowDetails/showsPaneToggleSlot';
import {
  SHOWS_LIST_DEFAULT_PX,
  SHOWS_LIST_MAX_PX,
  SHOWS_LIST_MIN_PX,
  showsListWidth,
  showsPaneFolds,
  type ShowPaneTab,
} from './showsPaneFold';

const PANE_MODES = ['open', 'folded'] as const;
// The show tabs by path (`showWidthNeeded`); any other path under a show is Overview's.
const PANE_TABS: ReadonlySet<string> = new Set(
  SHOW_MANAGEMENT_SECTIONS.map(section => section.path)
);
type PaneMode = (typeof PANE_MODES)[number];

// The people who run shows. An exhibitor or judge has no show-management list to switch between;
// their own shows list is phase 4 (docs/plan-sidebar-browse-pane.md).
const PANE_ROLES: ReadonlySet<string> = new Set([
  UserRole.SECRETARY,
  UserRole.CLUB_ADMIN,
  UserRole.CHAIRMAN,
  UserRole.STEWARD,
  UserRole.SITE_ADMIN,
]);

// The spike measured a 320px list; dragging stays within a range that leaves the show its width.
const SHOWS_LIST_SIZE = {
  default: `${SHOWS_LIST_DEFAULT_PX}px`,
  min: `${SHOWS_LIST_MIN_PX}px`,
  max: `${SHOWS_LIST_MAX_PX}px`,
};
// The fixed header and page padding are the only chrome; each pane scrolls on its own. Folded with
// the "Shows" button on its own row (2.75rem button + 0.75rem gap), that row comes off the height too.
// `--pane-scroll-h` (PANE_SCROLL_HEIGHT_VAR) republishes the same height for the focused-class panel,
// which sizes itself to the pane it scrolls in; it must be declared here, above PANE_TOP_INSET.
const SPLIT_HEIGHT =
  'h-[calc(100dvh-var(--app-top-inset,3rem)-2rem)] min-h-[28rem] [--pane-scroll-h:calc(100dvh-var(--app-top-inset,3rem)-2rem)]';
const FOLDED_HEIGHT =
  'h-[calc(100dvh-var(--app-top-inset,3rem)-5.5rem)] min-h-[28rem] [--pane-scroll-h:calc(100dvh-var(--app-top-inset,3rem)-5.5rem)]';
// Inside a pane, the show page's sticky header and tab strip pin to the pane's top, not under the
// app header: every sticky offset there is written against `--app-top-inset`.
const PANE_TOP_INSET = { '--app-top-inset': '0px' } as CSSProperties;

/**
 * The layout route around `/shows` and `/shows/:id/*`. One element for both, so the list stays
 * mounted (scroll, search) while shows open and close.
 *
 * - `/shows` itself, signed-out visitors, exhibitors and judges, and windows under `lg`: no list
 *   (Find Shows is the full-width page; a row tap is a page hop).
 * - From `lg`, with a show open, wherever the show beside the list still gets the cockpit's split
 *   (`showsPaneFolds`, measured on this page's own width): the list beside the open show.
 * - Narrower than that, with a show open, the list starts folded behind a "Shows" button, so the show
 *   keeps its full width. The rule is the same on every show tab, so switching tabs never moves the list.
 * - Hide is offered beside an open show at every width, and the viewer's open/folded choice is
 *   remembered separately for each regime (`shows-pane` where the list does not fit, default
 *   folded; `shows-pane-wide` where it fits, default folded since MYK9-2974 so the working area
 *   starts at full width; the Shows button opens the list and the choice is remembered). History: a Hide where the list fits was tried and removed in
 *   review (docs/plan-sidebar-browse-pane.md, phase 2) because one shared choice overrode the
 *   automatic fold on every other screen; the owner's 2026-11-10 request (MYK9-1868) reinstated
 *   it for Show Desk, with the second preference so that cannot happen. Reopening a hidden list
 *   at a width where it fits narrows the show, and the cockpit stacks until it is hidden again.
 *
 * The route always renders in the same tree position, so folding, unfolding and crossing the fold
 * width never remount the open show (its forms, scroll and reads survive).
 */
const ShowsMasterDetailPage: React.FC = () => {
  const { user, userWithRoles } = useAuthContext();
  const isWide = useMediaQuery(MASTER_DETAIL_QUERY);
  const showId = useMatch('/shows/:id/*')?.params.id;
  const section = useMatch('/shows/:id/:section/*')?.params.section;
  const tab = PANE_TABS.has(section ?? '') ? (section as ShowPaneTab) : undefined;

  // Roles are null only until RBAC first loads (refreshes keep them), so a cold open of a show URL
  // mounts the show once more when the list arrives; after that the tree position is fixed.
  const runsShows = (userWithRoles?.roles ?? []).some(role => PANE_ROLES.has(role));
  // The list pane appears only beside an open show; at `/shows` Find Shows is the full-width page,
  // like Dogs, People and Clubs with nothing open.
  if (!showId || !isAccountSession(user) || !runsShows || !isWide) return <Outlet />;
  return <ShowsPaneSplit showId={showId} tab={tab} />;
};

// Its own component so the width is measured from the moment the split mounts, which can be after
// the page's first render (roles arriving, the window crossing `lg`).
function ShowsPaneSplit({ showId, tab }: { showId: string; tab: ShowPaneTab }) {
  // Measured inside the page padding, on a box whose width folding never changes.
  const { ref: splitRef, width: splitWidth } = useElementWidth<HTMLDivElement>();
  const focusAfterToggle = useRef<'list' | 'shows-button' | null>(null);

  // Read each render (a resize, a tab or show change), not on drag: dragging the list wider where
  // it fits narrows the show rather than folding the list out from under the pointer.
  const listWidth =
    splitWidth === null ? undefined : showsListWidth(splitWidth, readSavedListPercent('shows'));
  const canFold = showsPaneFolds(splitWidth, tab, listWidth);
  // Two remembered choices, one per regime, so neither changes what the other shows: where the
  // list does not fit it starts folded (`shows-pane`); where it fits it also starts folded, so the
  // show gets the full width, and stays as the viewer left it (`shows-pane-wide`, MYK9-1868, MYK9-2974).
  const [paneMode, setPaneMode] = useViewPreference<PaneMode>(
    canFold ? 'shows-pane' : 'shows-pane-wide',
    'folded',
    PANE_MODES
  );
  const folded = paneMode === 'folded';

  // The control that was clicked unmounts on toggle; put focus where the reader now is.
  useEffect(() => {
    const target = focusAfterToggle.current;
    focusAfterToggle.current = null;
    const root = splitRef.current;
    if (!target || !root) return;
    const selector =
      target === 'shows-button'
        ? '[data-shows-pane-toggle]'
        : '[aria-label="Shows list"] a[aria-current="page"], [aria-label="Search the shows list"]';
    root.querySelector<HTMLElement>(selector)?.focus();
  }, [folded, splitRef]);

  const toggle = (next: PaneMode) => {
    focusAfterToggle.current = next === 'open' ? 'list' : 'shows-button';
    setPaneMode(next);
  };

  const hideButton = (
    <Button
      variant="ghost"
      aria-label="Hide shows list"
      title="Hide shows list"
      className="shrink-0 gap-1.5 px-3"
      onClick={() => toggle('folded')}
    >
      <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
      {/* MYK9-1727: on a narrow list only the icon shows, leaving the search box room. */}
      <span className="hidden [@container(min-width:19rem)]:inline">Hide</span>
    </Button>
  );

  // Folded, the open show's header may take the "Shows" button beside its name (MYK9-1989); this
  // row is only for a detail that does not (a loading or error state, the exhibitor view).
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims(count => count + 1);
    return () => setClaims(count => count - 1);
  }, []);
  const openList = useCallback(() => {
    focusAfterToggle.current = 'list';
    setPaneMode('open');
  }, [setPaneMode]);
  const showsButton = useMemo(
    () => (
      <Button variant="outline" data-shows-pane-toggle onClick={openList}>
        <List className="mr-2 h-4 w-4" aria-hidden="true" />
        Shows
      </Button>
    ),
    [openList]
  );
  const ownRow = folded && claims === 0;
  // Offered (and claimed) whether or not the list is folded, so folding never waits a render for
  // the claim and the button is never drawn twice.
  const slot = useMemo(
    () => ({ toggle: folded ? showsButton : null, claim }),
    [folded, showsButton, claim]
  );

  return (
    <div className="px-[var(--app-shell-page-padding,1rem)] py-4 sm:px-6">
      <div ref={splitRef}>
        {/* A fixed slot ahead of the split, so showing the button never shifts the split's position. */}
        <div className={ownRow ? 'pb-3' : 'hidden'}>{ownRow && showsButton}</div>
        <MasterDetailLayout
          id="shows"
          listLabel="Shows list"
          detailLabel="Show"
          listSize={SHOWS_LIST_SIZE}
          heightClassName={ownRow ? FOLDED_HEIGHT : SPLIT_HEIGHT}
          listHidden={folded}
          list={
            // A list that fails to render must never take the open show down with it.
            <ErrorBoundary
              level="component"
              context="Shows list"
              fallback={() => (
                <div role="alert" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
                  <p>The shows list couldn&apos;t be shown.</p>
                  {hideButton}
                </div>
              )}
            >
              <ShowsPaneList selectedId={showId} headerAction={hideButton} />
            </ErrorBoundary>
          }
          detail={
            <div style={PANE_TOP_INSET}>
              {/* Mounted only once this page has measured itself (a layout effect, before paint),
                  so the show mounts once, at its final width: a first frame at full width that
                  then narrows would move the rows a returning anchor scrolls to. */}
              <ShowsPaneToggleContext.Provider value={slot}>
                {splitWidth !== null && <Outlet />}
              </ShowsPaneToggleContext.Provider>
            </div>
          }
        />
      </div>
    </div>
  );
}

export default ShowsMasterDetailPage;
