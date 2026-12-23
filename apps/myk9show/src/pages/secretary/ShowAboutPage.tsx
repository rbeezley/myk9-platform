import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { PremiumDownloadCard } from '@/features/premium/PremiumDownloadCard';
import { OwnPremiumCard } from '@/features/premium/OwnPremiumCard';
import { publishAnchorFromHash } from '@/features/show-workbench/setupReadinessSignals';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import { useShowWithLiveUses } from '@/features/show-workbench/useShowWithLiveUses';
import { getShowStyle } from '@/features/registries';
import { getPublishRequirementsHref } from '@/features/publishing/publishAttention';
import { ShowAboutEntries, ShowAboutWhere } from '@/components/shows/about/ShowAboutFacts';
import {
  ShowAboutWithdrawal,
  WITHDRAWAL_POLICY_ANCHOR,
} from '@/components/shows/about/ShowAboutWithdrawal';
import { ShowAboutClasses } from '@/components/shows/about/ShowAboutClasses';
import { ShowAboutPeople } from '@/components/shows/about/ShowAboutPeople';
import { ShowAboutTools } from '@/components/shows/about/ShowAboutTools';
import { useDetailsAnchorNavigation } from '@/components/shows/about/useDetailsAnchorNavigation';
import { ShowDetailsHeader } from '@/components/shows/about/ShowDetailsHeader';
import { ShowPublishingSection } from '@/components/shows/about/ShowPublishingSection';
import { DETAILS_PANEL, DETAILS_SECTION_HEADING } from '@/components/shows/about/detailsStyles';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';
import { useShowManagementOutlet } from '@/components/shows/ShowDetails/showManagementOutlet';

/** The anchors a link may land on here: the publish rows, and the withdrawal policy. */
function detailsAnchorFromHash(hash: string): string | null {
  if (hash === `#${WITHDRAWAL_POLICY_ANCHOR}`) return WITHDRAWAL_POLICY_ANCHOR;
  return publishAnchorFromHash(hash);
}

/**
 * The Details tab (MYK9-1683, MYK9-1608 part B; laid out by MYK9-3253): Edit show, View as
 * exhibitor and Copy link at the top, then Publishing and sharing, At a glance (venue and people
 * beside entries, fees and policy, then the classes offered) and Tools & logs. READ-ONLY by design: nothing here edits in
 * place, and it is not a revival of the Setup tab MYK9-957 deleted. Changing a fact is "Edit show".
 * Manager-only: the route (`ShowManagementSectionRoute`) admits no one else.
 *
 * INTENT: the publish controls' ONE home is Details (owner decision, 2026-11-03; it was the
 * Overview tab, decision 2). They were an always-on row on every section, which put the same two
 * cards in front of a secretary who had navigated to Reports or Results to do something else.
 * MYK9-1298 removed the header Actions menu's "Generate & publish premium" row on purpose: these
 * rows are the ONE publish verb, reached from the status-line nudge and the readiness line, which
 * both land here and scroll to the right row. The trade-off: off Details there is no publish
 * shortcut.
 */
export default function ShowAboutPage() {
  const { show, trials, classes, classListReadState, canManageShow, judges, managerEntryCount } =
    useShowManagementOutlet();
  const { hash, navigationKey } = useDetailsAnchorNavigation();
  const anchor = detailsAnchorFromHash(hash);
  const liveShow = useShowWithLiveUses(show);
  const { publishesOwnPremium } = resolveShowUses(liveShow);
  const showStyle = getShowStyle(show);

  // A router link to `#anchor` is a pushState, not fragment navigation, so the browser never
  // scrolls on its own. Keyed on the navigation so a repeat click scrolls again; opening or
  // closing a tool over Details is not such a navigation (useDetailsAnchorNavigation).
  useEffect(() => {
    if (!anchor) return;
    document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
  }, [anchor, navigationKey]);

  return (
    <div className="space-y-6">
      <ShowDetailsHeader showId={show.id} />
      <ShowPublishingSection
        show={show}
        notice={
          canManageShow &&
          show.status === 'draft' && (
            // MYK9-2643: the "what is still needed" list lives in ONE place. MYK9-3285: that place
            // is Needs Attention (#publish-requirements), not Show Desk. Only a pointer stays
            // here, and only while the show is still a draft.
            <p className="text-sm text-muted-foreground">
              Anything still needed before you publish is listed in{' '}
              <Link
                to={getPublishRequirementsHref(show.id)}
                className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-2 hover:underline"
              >
                Needs Attention
              </Link>
              .
            </p>
          )
        }
        premiumRow={
          publishesOwnPremium ? (
            <OwnPremiumCard
              showId={show.id}
              canManageShow={canManageShow}
              entryCount={managerEntryCount}
            />
          ) : (
            <PremiumDownloadCard
              showId={show.id}
              showStaleBadge={true}
              canManageShow={canManageShow}
              entryCount={managerEntryCount}
              showStyle={showStyle}
            />
          )
        }
      />
      <section aria-labelledby="details-glance-heading" className="space-y-2">
        <h2 id="details-glance-heading" className={DETAILS_SECTION_HEADING}>
          At a glance
        </h2>
        {/* Two independent columns, classes full width below them. Stacked, the classes follow
            venue and people, ahead of fees: that is the order of the DOM. */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <div className={DETAILS_PANEL}>
            <ShowAboutWhere show={show} />
            <ShowAboutPeople showId={show.id} judges={judges ?? show.assignedJudges} />
          </div>
          <div className={`${DETAILS_PANEL} lg:order-last lg:col-span-2`}>
            <ShowAboutClasses trials={trials} classes={classes} readState={classListReadState} />
          </div>
          <div className={DETAILS_PANEL}>
            <ShowAboutEntries show={show} entryCount={managerEntryCount ?? null} />
            <ShowAboutWithdrawal showId={show.id} />
          </div>
        </div>
      </section>
      <ShowAboutTools
        showId={show.id}
        showName={show.name}
        showDate={show.startDate}
        timeZone={getEntryWindowTimezone(trials)}
        canManageShow={canManageShow}
        usesDeviceScoring={liveShow.usesDeviceScoring}
      />
    </div>
  );
}
