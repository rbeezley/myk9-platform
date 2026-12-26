import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { type ReactNode, useMemo } from 'react';
import { getShowStyle } from '@/features/registries';
import type { EntryWindow } from '@/features/_shared/entryWindowMoment';
import {
  EntryWindowProvider,
  showEntryWindow,
} from '@/features/_shared/landing/entryWindowContext';
import { CancelledClassIdsContext } from '@/features/_shared/landing/publicJudges';
import { STYLED_LANDING_BY_STYLE } from '@/features/_shared/styledLandingRegistry';
import { ShowStyleControl } from '@/features/premium/stylePicker/ShowStyleControl';
import { useSavedStyle } from '@/features/premium/stylePicker/savedStyle';
import { StaleShowNotice } from './StaleShowNotice';
import { useServiceFeeApplies } from '@/features/payments/ServiceFeeNote';
import { ServiceFeeLineContext } from '@/features/_shared/landing/serviceFeeLineContext';
import { acceptsOnlineEntries } from '@/features/payments/onlineEntryGate';
import {
  cardEntriesLanding,
  useShowCardEntriesPaused,
} from '@/features/payments/useShowCardEntriesPaused';
import { PendingEntryCopyProvider } from '@/features/_shared/landing/PendingEntryCopyContext';
import { FullShowNotice } from '@/features/_shared/landing/FullShowNotice';
import { usePaperEntryRoom, useLandingFullness } from '@/features/_shared/landing/publicFullness';
import { ShowFullStateContext } from '@/features/_shared/landing/showWaitlistContext';
import { pendingEntryCopy } from '@/features/_shared/landing/pendingEntryCopy';
import { ShowResultsSection } from '@/features/_shared/landing/ShowResultsSection';
import { buildShowResults, hasShowHappened } from '@/features/_shared/landing/showResults';
import {
  LateEntryContactContext,
  ShowHasHappenedContext,
  pickLateEntryContact,
} from '@/features/_shared/landing/lateEntryContactContext';
import { useShowOfficials } from '@/hooks/queries/useShowOfficials';
import { usePublicEntryBlanks } from '@/features/_shared/landing/usePublicEntryBlanks';
import {
  PublicSubmissionContext,
  paperEntryMethods,
} from '@/features/_shared/landing/publicSubmission';
import { PreviewExitBar } from './PreviewExitBar';
import { AllShowsBar, useScrollToTopOnShow, untilClosed } from './ShowPublicLanding.frame';
import { VolunteerOfferBar, showTakesVolunteerOffers } from './VolunteerOfferBar';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { ClassInfo } from '@/components/shows/tabs/classInfo';
import { CLASS_STATUS, normalizeClassStatus } from '@myk9/core';

export interface ShowPublicLandingProps {
  /** The resolved show (already narrowed non-null by the page). */
  show: Show;
  /** Trials for the landing — store rows when warm, anon public rows when cold. */
  landingTrials: Trial[];
  /** Anonymous-safe class identity rows for the shared public preview. */
  offeredClasses?: ClassInfo[];
  /**
   * The class list the results block reads: the warm store's rows when the replica holds the
   * show, else the public read. Separate from `offeredClasses` so a signed-in exhibitor whose
   * replica is warm still sees released results. Defaults to `offeredClasses`.
   */
  resultClasses?: ClassInfo[];
  /**
   * Whether the show's offered classes are known yet. `null` while unresolved;
   * the styled landing uses it to gate its "find your class" affordances. The
   * page always resolves this to `boolean | null` before rendering the landing,
   * so it is required (no `undefined`) to keep the null-means-unresolved contract
   * explicit.
   */
  hasEntryClassInventory: boolean | null;
  /** The show's entry window, resolved once by the page that owns the show (MYK9-2686). */
  entryWindow?: EntryWindow | undefined;
  /** Why entries are not open yet (MYK9-649), from `entryPendingReasonFor(status)`. */
  entryPendingReason: EntryPendingReason | undefined;
  /** True when a cached show is being shown because the refresh failed. */
  refreshFailed?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  /** Which persisted experience should drive this landing. */
  styleMode?: 'public' | 'manager-draft-preview';
  /** Drawn inside the style picker: no bars, style row, tab title or scrolling of its own. */
  embedded?: boolean | undefined;
  /**
   * A page notice (MYK9-3509: the payment-link return) drawn under the top bars, so it clears
   * the fixed signed-out header the way the All shows bar does.
   */
  topNotice?: ReactNode;
}

/**
 * The public / anonymous marketing landing for a show.
 *
 * Renders the styled landing page that matches the show's (published) style.
 * Audience gating — *whether* a visitor sees this vs. the exhibitor tabs or the
 * management shell — is the page's job; this component owns only the styled
 * landing render once that decision is made.
 */
export function ShowPublicLanding({
  show,
  landingTrials,
  offeredClasses = [],
  resultClasses,
  hasEntryClassInventory,
  entryPendingReason,
  entryWindow: entryWindowProp,
  refreshFailed,
  onRetry,
  styleMode = 'public',
  embedded = false,
  topNotice,
}: ShowPublicLandingProps) {
  useScrollToTopOnShow(show.id, !embedded);
  useDocumentTitle(`${show.name} | myK9Show`, !embedded);
  const savedStyle = useSavedStyle(show.id);
  // Inside the picker the style being looked at wins over the one just saved.
  const draftStyle = (embedded ? undefined : savedStyle) ?? getShowStyle(show);
  const publishedStyle =
    show.experienceIsPublished && show.experiencePublishedStyle
      ? getShowStyle({ style: show.experiencePublishedStyle })
      : null;
  const isManagerDraftPreview = styleMode === 'manager-draft-preview';
  // A failed or pending officials read leaves the contact null: the page says the club
  // has not listed a secretary rather than breaking.
  const officialsQuery = useShowOfficials(show.id);
  const lateEntryContact = useMemo(
    () => (officialsQuery.isSuccess ? pickLateEntryContact(officialsQuery.data) : undefined),
    [officialsQuery.data, officialsQuery.isSuccess]
  );
  const showResults = buildShowResults(show, resultClasses ?? offeredClasses);
  // Unknown (a stale cached row) is never online-capable: no Enter CTA until known.
  const onlineEntriesOpen = acceptsOnlineEntries(show);
  const showServiceFee = useServiceFeeApplies(show);
  // MYK9-2192: the server's answer on card entries (anon-readable), so this page and the
  // checkout refusal cannot disagree. Enter waits for it; it never reads loading as open.
  // Asked whenever every other input of the styled landing's Enter decision
  // (inventory !== false && !entryClosed && !entryPendingReason) would offer Enter. The close
  // part is left to the landing's own countdown: the ask is not skipped on a close this page
  // works out separately, so no clock or zone mismatch can offer Enter without an answer.
  const cardState = useShowCardEntriesPaused(
    show,
    entryPendingReason === undefined && onlineEntriesOpen && hasEntryClassInventory !== false
  );
  const cardLanding = cardEntriesLanding(cardState, show);
  // An online fee beside "card payments are paused" contradicts it; the landing's fee line shows only while card is not paused.
  const showServiceFeeNote = showServiceFee && cardState !== 'paused';
  // The pay-by-check line only while entries are open. Read at render, with no timer of its
  // own: the landing's countdown already ticks, and a note outliving the close by a few minutes
  // offers nothing the closed Enter does not.
  // The one window, resolved by the owning page (or here, once, for a mount with no owner) from
  // the ORIGINAL show: `previewShow` below rebuilds trial rows without zones and must never
  // decide the zone (MYK9-2686).
  const entryWindow = useMemo(
    () => entryWindowProp ?? showEntryWindow(show),
    [entryWindowProp, show]
  );
  const cardNote = untilClosed(entryWindow.closesAt, cardLanding.note);

  // Public visitors render the last published experience. Managers in Preview
  // intentionally render the current draft instead; changing the draft must
  // not make the public URL look ahead of its published snapshot.
  const publicLandingShow = useMemo(
    () => ({ ...show, style: publishedStyle ?? draftStyle }),
    [draftStyle, publishedStyle, show]
  );
  const previewLandingShow = useMemo(
    () => (isManagerDraftPreview ? { ...publicLandingShow, style: draftStyle } : publicLandingShow),
    [draftStyle, isManagerDraftPreview, publicLandingShow]
  );

  // Not offered, as on the Details tab (MYK9-3493): read by the class list and the judge read.
  // A warm replica lists its classes in resultClasses, a cold guest in offeredClasses.
  const cancelledClassIds = useMemo(
    () =>
      new Set(
        [...offeredClasses, ...(resultClasses ?? [])]
          .filter(c => normalizeClassStatus(c.status) === CLASS_STATUS.CANCELLED)
          .map(c => c.id)
      ),
    [offeredClasses, resultClasses]
  );

  // A trial with every class cancelled, so it is not read as one whose classes are unknown.
  const cancelledTrialIds = useMemo(() => {
    const classes = [...offeredClasses, ...(resultClasses ?? [])];
    const offeredTrialIds = new Set(
      classes.filter(c => !cancelledClassIds.has(c.id)).map(c => c.trialId)
    );
    return new Set(classes.map(c => c.trialId).filter(id => !offeredTrialIds.has(id)));
  }, [offeredClasses, resultClasses, cancelledClassIds]);

  const previewShow = useMemo(() => {
    if (offeredClasses.length === 0) {
      if (cancelledClassIds.size === 0) return previewLandingShow;
      return {
        ...previewLandingShow,
        trials: previewLandingShow.trials?.map(trial => ({
          ...trial,
          classes: trial.classes?.filter(c => !cancelledClassIds.has(c.id)),
          allClassesCancelled: cancelledTrialIds.has(trial.id),
        })),
      };
    }

    const offeredClassesByTrial = new Map<string, ClassInfo[]>();
    for (const classInfo of offeredClasses) {
      if (cancelledClassIds.has(classInfo.id)) continue;
      const classes = offeredClassesByTrial.get(classInfo.trialId) ?? [];
      classes.push(classInfo);
      offeredClassesByTrial.set(classInfo.trialId, classes);
    }

    return {
      ...previewLandingShow,
      trials: landingTrials.map(trial => ({
        id: trial.id,
        name: trial.name || trial.trialNumber || 'Trial',
        date: trial.trialDate || '',
        trialNumber: trial.trialNumber || '',
        status: trial.status || '',
        registryId: trial.registryId,
        allClassesCancelled: cancelledTrialIds.has(trial.id),
        classes: (offeredClassesByTrial.get(trial.id) ?? []).map(classInfo => ({
          id: classInfo.id,
          name: classInfo.name,
          element: classInfo.element,
          level: classInfo.level,
          section: classInfo.section,
        })),
      })),
    };
  }, [landingTrials, offeredClasses, cancelledClassIds, cancelledTrialIds, previewLandingShow]);

  // INTENT: null/default style uses the product's committed Monogram default
  // for public visitors. That keeps the shareable show URL on a brand landing
  // without adding another default surface; management users still get the
  // tabbed product UI where show operations live unless a manager explicitly
  // opens the public preview, which composes the style editor here.
  const publicShowStyle = getShowStyle(previewLandingShow);
  // The registry is exhaustive over every ShowStyle value (typecheck
  // enforces it), and getShowStyle() falls back to the committed
  // Monogram default for null/default/unknown values.
  const StyledLanding = STYLED_LANDING_BY_STYLE[publicShowStyle];

  // Built once here, not per style page: a style's countdown re-renders every second, and the
  // copy (a date formatted in the trial's zone) only changes with these inputs.
  const statusReason =
    entryPendingReason ??
    (onlineEntriesOpen ? cardLanding.pendingReason : 'online_setting_unknown');
  const { fullState, entryPendingReason: effectivePendingReason } = useLandingFullness(show, {
    statusReason,
    hasEntryClassInventory,
    entryWindow,
  });
  // The copy follows `entryPendingReason`, which the page re-derives when the opening
  // boundary passes (useEntryOpenBoundaryTick), so the copy, the reason and the Enter action
  // change together.
  const pendingCopy = useMemo(
    () =>
      pendingEntryCopy({
        hasEntryClassInventory,
        entryPendingReason: effectivePendingReason,
        entryOpenDate: show.entryOpenDate,
        entryOpenTime: show.entryOpenTime,
        timezone: entryWindow.timeZone,
      }),
    [
      hasEntryClassInventory,
      effectivePendingReason,
      show.entryOpenDate,
      show.entryOpenTime,
      entryWindow.timeZone,
    ]
  );

  // Paper entries follow the show's window, not the online switches: a club with card payments
  // paused still takes a mailed check.
  const secretary = officialsQuery.data?.secretaries[0];
  const methods = paperEntryMethods(show, secretary);
  const paperRoom = usePaperEntryRoom(
    show,
    entryWindow,
    (methods.mail || methods.email) &&
      show.status !== 'cancelled' &&
      entryPendingReason !== 'window_unknown'
  );
  const blanks = usePublicEntryBlanks({
    show,
    style: publicShowStyle,
    trials: landingTrials,
    secretary,
    methods,
    timeZone: entryWindow.timeZone,
    enabled: paperRoom && !hasShowHappened(previewShow),
  });
  const submission = { ...methods, blanks };

  return (
    <>
      {isManagerDraftPreview && !embedded && <PreviewExitBar showId={show.id} />}
      {!isManagerDraftPreview && <AllShowsBar />}
      {topNotice}
      {!isManagerDraftPreview && showTakesVolunteerOffers(show) && (
        <VolunteerOfferBar showId={show.id} />
      )}
      {isManagerDraftPreview && !embedded && (
        <div className="mx-auto mb-4 w-full max-w-5xl rounded-lg border bg-card p-4">
          <ShowStyleControl showId={show.id} />
        </div>
      )}
      {showResults && <ShowResultsSection released={showResults.released} />}
      {refreshFailed && onRetry && <StaleShowNotice onRetry={onRetry} />}
      {cardNote && (
        <div
          className="border-b border-border bg-muted px-4 py-3 text-sm text-foreground sm:px-6"
          role="note"
          aria-label="Card payments paused"
        >
          {cardNote}
        </div>
      )}
      <LateEntryContactContext.Provider value={lateEntryContact}>
        <CancelledClassIdsContext.Provider value={cancelledClassIds}>
          <ShowHasHappenedContext.Provider value={hasShowHappened(previewShow)}>
            <ServiceFeeLineContext.Provider value={showServiceFeeNote}>
              <EntryWindowProvider value={entryWindow}>
                <PendingEntryCopyProvider value={pendingCopy}>
                  <ShowFullStateContext.Provider value={fullState}>
                    <PublicSubmissionContext.Provider value={submission}>
                      {fullState === 'waitlist' && <FullShowNotice />}
                      <StyledLanding
                        show={previewShow}
                        trial={landingTrials[0] ?? null}
                        allTrials={landingTrials}
                        hasEntryClassInventory={hasEntryClassInventory}
                        entryPendingReason={effectivePendingReason}
                      />
                    </PublicSubmissionContext.Provider>
                  </ShowFullStateContext.Provider>
                </PendingEntryCopyProvider>
              </EntryWindowProvider>
            </ServiceFeeLineContext.Provider>
          </ShowHasHappenedContext.Provider>
        </CancelledClassIdsContext.Provider>
      </LateEntryContactContext.Provider>
    </>
  );
}
