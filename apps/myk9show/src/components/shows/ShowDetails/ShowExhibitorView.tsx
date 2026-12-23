import React from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useNow } from '@/hooks/useNow';
import { getTrialTimezone } from '@/features/registries';
import { isTrialDayToday } from '@/pages/MyEntriesPage/modules/dayCheckIn';
import { parseLocalDateString } from '@/utils/dateLocal';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { badgeStyles } from '@/components/common/heroBadgeStyles';
import { ShowHeader } from '@/components/shows/ShowDetails/ShowHeader';
import { cn } from '@/lib/utils';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { QuickInfoCards } from '@/components/shows/overview/QuickInfoCards';
import type { ShowPageTabsProps } from '@/components/shows/ShowDetails/showPageTabsProps';
import { PrimaryTabs } from '@/components/common/PrimaryTabs';
import { TabsContent } from '@/components/ui/tabs';
import { ExhibitorDetailsTab } from '@/components/shows/tabs/ExhibitorDetailsTab';
import { YourShowResults } from '@/components/shows/tabs/showResults/YourShowResults';
import { MyEntriesTab } from '@/components/shows/tabs/MyEntriesTab';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { SuspenseWrapper } from '@/routes/utils/SuspenseWrapper';
import type { EntryStatus, EntryStatusInfo } from '@/utils/entryStatusUtils';
import type { Show } from '@/types/show-types';
import { showHeroParent } from './showHeroParent';
import { showHeaderAccent } from './showHeaderAccent';
import { VolunteerOfferBar, showTakesVolunteerOffers } from './VolunteerOfferBar';
import type { HeroViewer } from '@/components/common/heroParentLink';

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
  catalogEntryCount: number | null;
  entryStatus: EntryStatusInfo;
  hasUserEntries: boolean;
  /** On the wait list with or without an entry: the header is theirs too (MYK9-3365). */
  hasWaitlistPlace?: boolean;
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
 * CTAs, the fee strip, plus the shared tabbed body. No management chrome (nav, publish row,
 * edit/delete) — that lives in ShowManagementShell.
 */
export function ShowExhibitorView({
  show,
  breadcrumbs,
  catalogEntryCount,
  entryStatus,
  hasUserEntries,
  hasWaitlistPlace = false,
  onRegister,
  isManagementSection,
  isWaitingForEntryDefault,
  tabs,
  heroViewer = 'public',
}: ShowExhibitorViewProps) {
  const hasClasses = tabs.classes.length > 0;
  const navigate = useNavigate();
  const { search } = useLocation();
  const now = new Date(useNow(60_000));
  const isShowDay =
    hasUserEntries &&
    tabs.trials.some(
      trial =>
        !!trial.trialDate &&
        isTrialDayToday(parseLocalDateString(trial.trialDate), getTrialTimezone(trial), now)
    );

  // "See classes" opens Details at its Classes section (phase 1b: Classes is no longer a tab).
  const seeClasses = () => {
    const params = new URLSearchParams(search);
    params.set('tab', 'details');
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
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* INTENT: let an exhibitor confirm their dog fits the offered
                classes/levels BEFORE committing to registration. Deep-links
                the Classes section of Details, no new eligibility surface
                (UX-P2-04). */}
            {hasClasses && (
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px] sm:min-h-8"
                onClick={seeClasses}
              >
                See classes
              </Button>
            )}
            {entryStatus.canEnter ? (
              // Primary entry CTA: filled so it stays the dominant action and honors the
              // user's accent and the semantic focus ring.
              <Button size="sm" className="min-h-[44px] sm:min-h-8" onClick={onRegister}>
                {/* The label states what the tap does. The wizard is add-only, so "Add Entry"
                    (not "Manage Entry" or "Add Classes"); rule and the "Enter This Show"
                    exception: docs/reference/ui-vocabulary.md. */}
                {hasUserEntries ? 'Add Entry' : 'Enter This Show'}
              </Button>
            ) : hasUserEntries && show.status !== 'draft' ? (
              // Not on a hidden show: the wizard cannot submit, and their entries are on this page.
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px] sm:min-h-8"
                onClick={onRegister}
              >
                View Entry
              </Button>
            ) : null}
          </div>
        }
      />
      {!isManagementSection && showTakesVolunteerOffers(show) && (
        <div className="mt-3">
          <VolunteerOfferBar showId={show.id} className="mx-0 max-w-none px-0" />
        </div>
      )}
      {!entryStatus.canEnter && (
        <p data-testid="closed-message" className="mt-2 text-sm text-muted-foreground">
          {entryStatus.description}
        </p>
      )}
      {/* On a trial day an entered exhibitor's next run comes first; these facts stay on Details. */}
      {(!isShowDay || tabs.activeTab === 'details') && (
        <div className="mt-3 overflow-hidden rounded-xl border border-border/50 bg-muted/30">
          <QuickInfoCards show={show} canManageShow={false} entryCount={catalogEntryCount} />
        </div>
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
        <PrimaryTabs tabs={tabs.tabs} value={tabs.activeTab} onValueChange={tabs.onTabChange}>
          <TabsContent value="details">
            <ExhibitorDetailsTab
              show={show}
              isAuthenticated={tabs.isAuthenticated}
              judges={tabs.judges}
              classes={tabs.classes}
              trials={tabs.trials}
              trialStats={tabs.trialStats}
              hasUserEntries={hasUserEntries}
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
        </PrimaryTabs>
      )}
    </PageShell>
  );
}
