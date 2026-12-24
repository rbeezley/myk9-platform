import React from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { badgeStyles } from '@/components/common/heroBadgeStyles';
import { ShowHeader } from '@/components/shows/ShowDetails/ShowHeader';
import { cn } from '@/lib/utils';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import type { ShowPageTabsProps } from '@/components/shows/ShowDetails/showPageTabsProps';
import { TabsContent } from '@/components/ui/tabs';
import { ExhibitorScheduleTab } from '@/components/shows/tabs/ExhibitorScheduleTab';
import { ExhibitorShowInfoTab } from '@/components/shows/tabs/ExhibitorShowInfoTab';
import { YourShowResults } from '@/components/shows/tabs/showResults/YourShowResults';
import { MyEntriesTab } from '@/components/shows/tabs/MyEntriesTab';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { SuspenseWrapper } from '@/routes/utils/SuspenseWrapper';
import type { EntryStatus, EntryStatusInfo } from '@/utils/entryStatusUtils';
import type { Show } from '@/types/show-types';
import { showHeroParent } from './showHeroParent';
import { showHeaderAccent } from './showHeaderAccent';
import { ExhibitorStateCard } from './ExhibitorStateCard';
import { focusEntryRow } from './focusEntryRow';
import { ExhibitorTabs } from './ExhibitorTabs';
import { showTakesVolunteerOffers } from './VolunteerOfferBar';
import { ExhibitorHeaderMenu, VolunteerOfferNote } from './ExhibitorHeaderMenu';
import type { HeroViewer } from '@/components/common/heroParentLink';

const NO_ENTRY_ROWS: readonly never[] = [];

// Lazy so the charts library (recharts, via the stats sub-tabs) stays out of the show page's
// static import graph; the page mounts sooner on a slow connection (MYK9-2999).
const ShowResultsTab = lazyWithRetry(() =>
  import('@/components/results/ShowResultsTab').then(m => ({ default: m.ShowResultsTab }))
);

const ENTRY_STATUS_HERO_VARIANT: Record<
  EntryStatus,
  'success' | 'warning' | 'destructive' | 'default'
> = {
  accepting: 'success',
  closing_soon: 'warning',
  cancelled: 'destructive',
  closed: 'destructive',
  submitted: 'default',
  not_yet_open: 'default',
  setup_incomplete: 'default',
  window_unknown: 'default',
};

export interface ShowExhibitorViewProps {
  show: Show;
  breadcrumbs: React.ComponentProps<typeof PageHeader>['breadcrumbs'];
  entryStatus: EntryStatusInfo;
  hasUserEntries: boolean;
  /** On the wait list with or without an entry: the header is theirs too (MYK9-3365). */
  hasWaitlistPlace?: boolean;
  /** Staff, judge or passcode standing at this show. */
  hasRingsideAccess?: boolean;
  onRegister: () => void;
  /**
   * True when the URL targets a management section — even a non-staff visitor on
   * such a URL renders the section `<Outlet/>` (the section guards itself), as in
   * the pre-split shared body.
   */
  isManagementSection: boolean;
  /** True while the my-entries default-tab decision is still resolving. */
  isWaitingForEntryDefault: boolean;
  /** The fully-built tab props (shared with the management shell). */
  tabs: ShowPageTabsProps;
  /** Whether the hero's parent links may be followed (see `heroParentLink`). Safe default: no. */
  heroViewer?: HeroViewer;
}

/**
 * The authenticated, non-staff exhibitor surface: the show header with the entry
 * CTAs, plus the shared tabbed body. No management chrome (nav, publish row,
 * edit/delete) — that lives in ShowManagementShell.
 */
export function ShowExhibitorView({
  show,
  breadcrumbs,
  entryStatus,
  hasUserEntries,
  hasWaitlistPlace = false,
  hasRingsideAccess = false,
  onRegister,
  isManagementSection,
  isWaitingForEntryDefault,
  tabs,
  heroViewer = 'public',
}: ShowExhibitorViewProps) {
  const hasClasses = tabs.classes.length > 0;
  const offersVolunteering = !isManagementSection && showTakesVolunteerOffers(show);
  const navigate = useNavigate();
  const { search } = useLocation();

  // "See classes" opens the Schedule tab at its Classes section.
  const seeClasses = () => {
    const params = new URLSearchParams(search);
    params.set('tab', 'schedule');
    navigate({ search: `?${params.toString()}`, hash: '#classes' }, { replace: true });
  };

  return (
    <PageShell>
      <PageHeader breadcrumbs={breadcrumbs} title={show.name || 'Show Details'} omitTitle />

      {/* ONE header for both roles (docs/plan-one-show-page.md, owner decision 2): the secretary's
          ShowHeader, with the exhibitor's entry status and entry buttons in its slots. */}
      <ShowHeader
        wrapName
        accent={hasUserEntries || hasWaitlistPlace ? showHeaderAccent(show) : undefined}
        name={show.name || 'Untitled Show'}
        organization={show.organization}
        startDate={show.startDate}
        endDate={show.endDate}
        parent={showHeroParent(show, { viewer: heroViewer })}
        linkParent
        entryCount={null}
        status={
          <span
            data-testid="entry-status"
            className={cn(
              'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
              badgeStyles[ENTRY_STATUS_HERO_VARIANT[entryStatus.status]]
            )}
          >
            {entryStatus.label}
          </span>
        }
        controls={
          // Entering is the one action a newcomer came for, so it stays a button (MYK9-3462).
          entryStatus.canEnter && !hasUserEntries ? (
            <Button size="sm" className="min-h-[44px] sm:min-h-8" onClick={onRegister}>
              Enter This Show
            </Button>
          ) : null
        }
        menu={
          <ExhibitorHeaderMenu
            showId={show.id}
            showName={show.name || 'this show'}
            // INTENT: let an exhibitor confirm their dog fits the offered classes/levels
            // BEFORE committing to registration (UX-P2-04).
            onSeeClasses={hasClasses ? seeClasses : undefined}
            entry={
              // Not on a hidden show once entries are closed: the wizard cannot submit, and their
              // entries are on this page.
              hasUserEntries && (entryStatus.canEnter || show.status !== 'draft')
                ? // The wizard is add-only, so the label is "Add entry" while entries are open
                  // (docs/reference/ui-vocabulary.md).
                  { label: entryStatus.canEnter ? 'Add entry' : 'View entry', onSelect: onRegister }
                : undefined
            }
            offersVolunteering={offersVolunteering}
          />
        }
      />
      {offersVolunteering && <VolunteerOfferNote showId={show.id} />}
      {/* Why this show cannot be entered. Plain "closed" is already the header's badge, and the
          closing time is on Show Info. */}
      {!entryStatus.canEnter && entryStatus.status !== 'closed' && (
        <p data-testid="closed-message" className="mt-2 text-sm text-muted-foreground">
          {entryStatus.description}
        </p>
      )}

      {/* Guests admitted by passcode reach this view too, and need Ringside on a show day. */}
      {!isManagementSection && !isWaitingForEntryDefault && (
        <ExhibitorStateCard
          show={show}
          trials={tabs.trials}
          classes={tabs.classes}
          canEnter={entryStatus.canEnter}
          hasRingsideAccess={hasRingsideAccess}
          entryRows={tabs.exhibitorEntryRows}
          entryDataState={tabs.exhibitorEntryDataState ?? 'ready'}
          onShowEntry={entryId => {
            tabs.onTabChange('my-entries');
            focusEntryRow(entryId);
          }}
        />
      )}

      {isManagementSection ? (
        // The `<Outlet/>` must exist here even though no manager renders this
        // surface any more (MYK9-630 phase 3 gave club admins the management
        // shell too). React Router only mounts a child route when its PARENT
        // renders an outlet, and the child IS `ShowManagementSectionRoute` --
        // the thing that redirects a non-manager back to `/shows/:id`. Drop
        // this branch and a non-manager deep-linking `/shows/:id/setup` would
        // sit on the exhibitor tabs at a management URL, never bounced.
        //
        // It carries the SAME context object the management shell supplies, so
        // a section page can never depend on which surface mounted it.
        <Outlet context={tabs} />
      ) : isWaitingForEntryDefault ? (
        <div className="mt-6">
          <LoadingSkeleton variant="cards" count={2} />
        </div>
      ) : (
        <ExhibitorTabs tabs={tabs.tabs} value={tabs.activeTab} onValueChange={tabs.onTabChange}>
          <TabsContent value="schedule">
            <ExhibitorScheduleTab
              showId={show.id}
              classes={tabs.classes}
              trials={tabs.trials}
              trialStats={tabs.trialStats}
              hasUserEntries={hasUserEntries}
              entryRows={tabs.exhibitorEntryRows ?? NO_ENTRY_ROWS}
            />
          </TabsContent>

          <TabsContent value="info">
            <ExhibitorShowInfoTab
              show={show}
              isAuthenticated={tabs.isAuthenticated}
              judges={tabs.judges}
            />
          </TabsContent>

          {tabs.isAuthenticated && (
            <TabsContent value="my-entries">
              <MyEntriesTab
                showId={show.id}
                canonicalEntries={tabs.exhibitorEntryRows}
                entryDataState={tabs.exhibitorEntryDataState ?? 'ready'}
                holdsWaitlistSpot={hasWaitlistPlace}
              />
            </TabsContent>
          )}

          <TabsContent value="results">
            {/* Their history, not `hasUserEntries`: that drops finished runs, when results matter most. */}
            {tabs.isAuthenticated &&
              (!!tabs.exhibitorEntryRows?.length || tabs.exhibitorEntryDataState === 'error') && (
                <div className="mb-3">
                  <YourShowResults
                    showId={show.id}
                    showStatus={show.status}
                    canonicalEntries={tabs.exhibitorEntryRows}
                    entryDataState={tabs.exhibitorEntryDataState ?? 'ready'}
                  />
                </div>
              )}
            <SuspenseWrapper>
              <ShowResultsTab showId={show.id} showStatus={show.status} />
            </SuspenseWrapper>
          </TabsContent>
        </ExhibitorTabs>
      )}
    </PageShell>
  );
}
