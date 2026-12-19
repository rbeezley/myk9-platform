import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

import { PUBLISH_STEPS_ANCHOR } from './BeforeYouCanPublishSection';

import { getTrialTimezone } from '@/features/registries';
import { isInOfflinePromptWindow } from '@/features/offline-readiness/offlinePromptWindow';
import { useOfflineReadiness } from '@/features/offline-readiness/useOfflineReadiness';
import { usePublishInfo } from '@/features/premium/usePublishInfo';
import { usePremiumRequirements } from '@/features/premium/usePremiumRequirements';
import { PremiumRequirementsNotice } from '@/features/premium/PremiumRequirementsNotice';
import { ShowPublishBlockers } from '@/features/publishing/ShowPublishBlockers';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';
import type { ShowMapClassInput, ShowMapTrialInput } from '../showMapTypes';
import { useShowWithLiveUses } from '@/features/show-workbench/useShowWithLiveUses';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Show } from '@/types/show-types';

import {
  buildReadyForShowDay,
  isReadyForShowDayWindow,
  rollUpFirstDayPaperwork,
  type ReadyLine,
} from './readyForShowDay';
import type { SecretaryCockpitPaperwork } from './secretaryCockpitTypes';
import { ShowUsesSuggestionNote } from './ShowUsesSuggestionNote';

interface ReadyForShowDaySectionProps {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  now: Date;
  entryBreakdownByClassId: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  paperwork: {
    byClassId: ReadonlyMap<string, readonly SecretaryCockpitPaperwork[]>;
    available: boolean;
  };
  /** From the cockpit snapshot (MYK9-1620). */
  printTrackingInUse: boolean;
  /** The show's judge roster, so judge requirements are listed here; absent leaves them unchecked. */
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
}

const ICON_CLASS = 'mt-0.5 h-5 w-5 shrink-0';

function LineIcon({ status }: { status: ReadyLine['status'] }) {
  if (status === 'pass') {
    return <CheckCircle2 className={`${ICON_CLASS} text-success`} aria-hidden="true" />;
  }
  if (status === 'fail') {
    return <AlertTriangle className={`${ICON_CLASS} text-warning`} aria-hidden="true" />;
  }
  return <CircleHelp className={`${ICON_CLASS} text-muted-foreground`} aria-hidden="true" />;
}

function LineRow({ line, children }: { line: ReadyLine; children?: ReactNode }) {
  const text = (
    <>
      <span className="font-medium">{line.label}</span>
      {line.detail && <span className="block text-muted-foreground">{line.detail}</span>}
    </>
  );
  return (
    <li className="flex items-start gap-3 text-sm">
      <LineIcon status={line.status} />
      <div>
        {line.status === 'fail' && line.href && line.linkLabel ? (
          <>
            {text}
            <Link
              to={line.href}
              className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
            >
              {line.linkLabel}
            </Link>
          </>
        ) : line.status === 'fail' && line.href ? (
          <Link to={line.href} className="underline-offset-4 hover:underline">
            {text}
          </Link>
        ) : (
          text
        )}
        {/* Any status but pass: an unchecked premium line (offline, first load) still lists the
            missing facts, which come from the show itself, not from the publish read. */}
        {line.status !== 'pass' && children ? <div className="mt-1">{children}</div> : null}
      </div>
    </li>
  );
}

function ReadyForShowDayContent({
  show: routeShow,
  trials,
  classes,
  entryBreakdownByClassId,
  paperwork,
  printTrackingInUse,
  judges,
  offlinePromptOpen,
}: Omit<ReadyForShowDaySectionProps, 'now'> & { offlinePromptOpen: boolean }) {
  const show = useShowWithLiveUses(routeShow);
  const publishInfo = usePublishInfo(show.id, true);
  // MYK9-2643: the registry's missing premium facts, counted for the line and listed under it
  // with each Fix it (they used to sit in boxes on the Details tab).
  const premiumRequirements = usePremiumRequirements(
    show,
    trials,
    classes,
    judges ?? null,
    !resolveShowUses(show).publishesOwnPremium
  );
  const premiumMissingFacts = premiumRequirements.items.length;
  const { readiness } = useOfflineReadiness(show.id);

  const result = useMemo(() => {
    // Only a resolved, online read counts: a paused query keeps stale `data`, and a disabled or
    // placeholder one reads as empty -- neither is evidence the premium is published.
    const info =
      publishInfo.fetchStatus === 'paused' || publishInfo.isError ? undefined : publishInfo.data;
    return buildReadyForShowDay({
      setup: { show, trials, classes, premiumMissingFacts },
      premiumInfo: info
        ? {
            publishedPremiumUrl: info.publishedLocator || info.publishedPath,
            publishedPremiumAt: info.publishedAt,
            updatedAt: info.updatedAt,
            factsChanged: info.factsChanged,
            experienceIsPublished: info.experienceIsPublished,
          }
        : null,
      entryBreakdownByClassId,
      paperwork: rollUpFirstDayPaperwork({
        trials,
        classes,
        byClassId: paperwork.byClassId,
        // The paperwork map is built from the entries: with them unread it is empty, not printed.
        available: paperwork.available && entryBreakdownByClassId !== undefined,
      }),
      // Unreadable entries leave the line as "can't check" rather than hiding it.
      printTrackingInUse: printTrackingInUse || entryBreakdownByClassId === undefined,
      offline: readiness,
      offlinePromptOpen,
    });
  }, [
    classes,
    entryBreakdownByClassId,
    paperwork.available,
    paperwork.byClassId,
    printTrackingInUse,
    premiumMissingFacts,
    publishInfo.data,
    publishInfo.fetchStatus,
    publishInfo.isError,
    readiness,
    offlinePromptOpen,
    show,
    trials,
  ]);

  // In the last week this list replaces the publish list, so the Entry Forms status card's
  // "Finish steps" link (#before-you-can-publish) lands here instead (MYK9-3246).
  const sectionRef = useRef<HTMLElement>(null);
  const wantedByLink = useLocation().hash === `#${PUBLISH_STEPS_ANCHOR}`;
  useEffect(() => {
    if (wantedByLink) sectionRef.current?.scrollIntoView?.({ block: 'start' });
  }, [wantedByLink]);

  if (result.allClear) {
    return (
      <>
        <section
          aria-label="Ready for show day"
          role="status"
          className="flex items-center gap-3 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-medium text-success"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          Everything is handled.
        </section>
        <ShowUsesSuggestionNote show={show} />
      </>
    );
  }

  return (
    <section
      ref={sectionRef}
      aria-labelledby="ready-for-show-day-title"
      className="scroll-mt-20 space-y-3 rounded-xl border bg-card px-4 py-4"
    >
      <h2 id="ready-for-show-day-title" className="text-sm font-semibold">
        Ready for show day
      </h2>
      <ul className="space-y-3">
        {result.lines.map(line => (
          <LineRow key={line.id} line={line}>
            {line.id === 'premium' ? (
              <PremiumRequirementsNotice
                items={premiumRequirements.items}
                registry={premiumRequirements.registry}
                published={show.status !== 'draft'}
              />
            ) : line.id === 'visible' ? (
              <ShowPublishBlockers showId={show.id} clubId={show.clubId} status={show.status} />
            ) : null}
          </LineRow>
        ))}
      </ul>
      <ShowUsesSuggestionNote show={show} />
    </section>
  );
}

/**
 * The night-before checklist (MYK9-1145): green ticks for what is handled, a link for what is
 * not. Manager-only and time-windowed, so the hooks live in the inner component and never run
 * outside the window.
 */
export function ReadyForShowDaySection({ now, ...rest }: ReadyForShowDaySectionProps) {
  const timeZone = getTrialTimezone(rest.trials[0]);
  if (!isReadyForShowDayWindow({ startDate: rest.show.startDate, now, timeZone })) return null;
  // Keyed by show: the offline probe keeps its last answer until it re-measures, so a reused
  // instance would show the previous show's readiness.
  const offlinePromptOpen = isInOfflinePromptWindow({
    firstDay: rest.show.startDate,
    lastDay: rest.show.endDate,
    timeZone,
    now,
  });
  return (
    <ReadyForShowDayContent key={rest.show.id} {...rest} offlinePromptOpen={offlinePromptOpen} />
  );
}
