import React from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { DetailHero } from '@/components/common/DetailHero';
import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { ShowDateBlock } from '@/components/shows/ShowDateBlock';
import { QuickInfoCards } from '@/components/shows/overview/QuickInfoCards';
import {
  ShowDetailTabs,
  type ShowDetailTabsProps,
} from '@/components/shows/ShowDetails/ShowDetailTabs';
import type { EntryStatus, EntryStatusInfo } from '@/utils/entryStatusUtils';
import type { Show } from '@/types/show-types';
import { showHeroParent } from './showHeroParent';
import type { HeroViewer } from '@/components/common/heroParentLink';

const ENTRY_STATUS_HERO_VARIANT: Record<
  EntryStatus,
  'success' | 'warning' | 'destructive' | 'default'
> = {
  accepting: 'success',
  closing_soon: 'warning',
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
  tabs: ShowDetailTabsProps;
  /** Whether the hero's parent links may be followed (see `heroParentLink`). Safe default: no. */
  heroViewer?: HeroViewer;
}

/**
 * The authenticated, non-staff exhibitor surface: the show hero with the entry
 * CTAs plus the shared tabbed body. No management chrome (nav, publish row,
 * edit/delete) — that lives in ShowManagementShell.
 */
export function ShowExhibitorView({
  show,
  breadcrumbs,
  catalogEntryCount,
  entryStatus,
  hasUserEntries,
  onRegister,
  isManagementSection,
  isWaitingForEntryDefault,
  tabs,
  heroViewer = 'public',
}: ShowExhibitorViewProps) {
  const hasClasses = tabs.classes.length > 0;
  const navigate = useNavigate();
  const { search } = useLocation();
  // "See classes" opens Details at its Classes section (phase 1b: Classes is no longer a tab).
  const seeClasses = () => {
    const params = new URLSearchParams(search);
    params.set('tab', 'details');
    navigate({ search: `?${params.toString()}`, hash: '#classes' }, { replace: true });
  };

  return (
    <PageShell>
      <PageHeader breadcrumbs={breadcrumbs} title={show.name || 'Show Details'} omitTitle />

      <DetailHero
        cover={
          show.startDate ? (
            <ShowDateBlock startDate={show.startDate} endDate={show.endDate} />
          ) : undefined
        }
        name={show.name || 'Untitled Show'}
        headingLevel={1}
        parent={showHeroParent(show, { viewer: heroViewer })}
        badges={[
          ...(show.organization ? [{ label: show.organization, variant: 'default' as const }] : []),
          {
            label: entryStatus.label,
            variant: ENTRY_STATUS_HERO_VARIANT[entryStatus.status],
          },
        ]}
        metadata={[]}
        closedMessage={!entryStatus.canEnter ? entryStatus.description : undefined}
        secondaryActions={
          <div className="flex flex-wrap items-center justify-end gap-3">
            {/* INTENT: let an exhibitor confirm their dog fits the offered
                classes/levels BEFORE committing to registration. Deep-links
                the Classes section of Details — no new eligibility surface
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
              // Primary entry CTA: the shared Button (default = filled
              // var(--primary)) so it honors the user's accent and the
              // semantic focus ring, instead of a hardcoded Clay hex that
              // broke under Grove/Dusk/Heather. Filled vs the outline
              // siblings keeps it the dominant action.
              <Button size="sm" className="min-h-[44px] sm:min-h-8" onClick={onRegister}>
                {/* UX walk 4.D — the label states what the tap does. "Manage
                    Entry" was vague (and singular when they may hold several).
                    "Add or Change Entries" replaced it, but the wizard is
                    add-only: existing classes render disabled with no
                    withdraw/move-up path. Audit row 11 (exhibitor-elderly-novice
                    2026-07-23) flagged the promise as false. "Add Classes"
                    replaced it but named the secretary's show-building
                    gesture: picking classes creates an ENTRY, not a class.
                    Rule and the "Enter This Show" exception:
                    docs/reference/ui-vocabulary.md. */}
                {hasUserEntries ? 'Add Entry' : 'Enter This Show'}
              </Button>
            ) : hasUserEntries ? (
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
        footer={<QuickInfoCards show={show} canManageShow={false} entryCount={catalogEntryCount} />}
      />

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
        <ShowDetailTabs {...tabs} />
      )}
    </PageShell>
  );
}
