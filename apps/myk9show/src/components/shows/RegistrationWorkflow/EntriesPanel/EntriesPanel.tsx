import React, { useEffect, useState } from 'react';
import { ChevronDown, ClipboardList } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PlatformFeeRates } from '@/store/cartStore.helpers';
import { usePlatformFeeRates } from '@/hooks/queries/usePlatformFeeRates';
import { useRegisterActionBar } from '@/hooks/useRegisterActionBar';
import { useRegistrationShellChrome } from '../RegistrationShellChrome';
import type { PaymentMethod } from '@/types/show-registration-types';
import { CLOSES_ENTRY_DETAILS_ATTR, type FeeCalculationResult } from '../PaymentStep/types';
import {
  computePaymentTotals,
  countPanelLines,
  formatAmountDue,
  getBarAmountNote,
  sumPanelFeeCents,
  type PanelDogGroup,
} from './EntriesPanel.helpers';
import { EntriesPanelLines } from './EntriesPanel.lines';
import { useRemoveLineConfirm } from './EntriesPanel.removeConfirm';
import { EntriesPanelTotals } from './EntriesPanel.totals';
import { useUnpinWhenTooTall } from './useUnpinWhenTooTall';

/** CSS variable the shell pads the content with so the bar covers nothing. */

export interface EntriesPanelProps {
  /** Itemised cart, from `groupCartByDogAndDay`. */
  groups: PanelDogGroup[];
  /** `payment` adds subtotal / service fee / total due and the remove controls. */
  variant?: 'default' | 'payment';
  /** Back/Next for the phone bar (below `lg`). */
  navigation?: React.ReactNode;
  /**
   * Back/Next for the sticky aside from `lg` up (MYK9-1742): the aside stays in
   * view while a long dog list scrolls, so Next is never a scroll away. The
   * page passes exactly one of this and `navigation`, so one copy renders.
   */
  asideNavigation?: React.ReactNode;
  paymentMethod?: PaymentMethod | '' | undefined;
  feeCalculation?: FeeCalculationResult | undefined;
  capacityReady?: boolean | undefined;
  capacityUnavailable?: boolean | undefined;
  /**
   * Whether the show's entry-window timezone — which decides the fee tier — is
   * known. The panel is mounted on every step except the Receipt, and when the
   * zone is unknown `calculateTotalFees` falls through to the $25 class default:
   * a third value that is neither tier, rendered beside the Payment step's own
   * alert saying nothing is totalled (MYK9-642 N-F1). Money is withheld exactly
   * as it is for an unresolved capacity check, and `isUnavailable` picks the
   * failed-read copy over the still-reading one.
   */
  feeTier?: { isReady: boolean; isUnavailable: boolean } | undefined;
  waitlistClassIds?: ReadonlySet<string> | undefined;
  /** MYK9-2673: every selected class is a waitlist request; no payment instructions. */
  waitlistOnly?: boolean | undefined;
  /** MYK9-1931: selected classes with no entry fee set (not sellable online). */
  noEntryFeeClassIds?: ReadonlySet<string> | undefined;
  onRemoveLine?: ((dogId: string, classId: string) => void | Promise<void>) | undefined;
  removingLineKey?: string | null | undefined;
  /** MYK9-2020: a secretary keying in someone's entry (no service fee line). */
  staffWorkflow?: boolean | undefined;
  /** Injectable for tests; defaults to the live platform-fee rates. */
  rates?: PlatformFeeRates | undefined;
}

/**
 * "Your entries" — the wizard's single running total.
 *
 * One component, two renderings of the SAME numbers: a sticky 320px aside from
 * `lg` up, and a fixed bottom bar below it that owns Back/Next (design.md
 * decisions 3 and 4). It is read-only over the cart store and the replicated
 * dog/class/trial records the wizard already holds — no new data path.
 *
 * INTENT: exhibitor — "that took 30 seconds". The cost of the entry is never
 * something you have to go and look for.
 */
/** The phone bar's disclosure is the itemized review on the payment step (MYK9-3176). */
const detailsLabel = (isPayment: boolean): string => (isPayment ? 'Review and pay' : 'Details');

export const EntriesPanel: React.FC<EntriesPanelProps> = ({
  groups,
  variant = 'default',
  navigation,
  asideNavigation,
  paymentMethod = '',
  feeCalculation,
  capacityReady: capacityReadyProp = true,
  capacityUnavailable: capacityUnavailableProp,
  feeTier,
  waitlistClassIds,
  waitlistOnly = false,
  noEntryFeeClassIds,
  onRemoveLine,
  removingLineKey,
  rates,
  staffWorkflow = false,
}) => {
  // One pair for every money read this panel makes. Two different unresolved
  // reads (class availability, the show's timezone) blank the same figures, so
  // they are combined once here rather than at each of the six call sites.
  const feeTierReady = feeTier?.isReady ?? true;
  const feeTierUnavailable = feeTier?.isUnavailable ?? false;
  const capacityReady = capacityReadyProp && feeTierReady;
  const capacityUnavailable = capacityUnavailableProp || feeTierUnavailable;
  // Which read is the reason decides the copy: "Checking availability" beside a
  // "Loading show details" alert names the wrong thing. Availability wins when
  // both are unresolved, because it is the one with a retry affordance.
  const moneyPlaceholder = capacityReadyProp
    ? feeTierUnavailable
      ? 'Not available'
      : 'Checking fees'
    : undefined;

  const liveRates = usePlatformFeeRates();
  const resolvedRates = rates ?? liveRates;
  const isPayment = variant === 'payment' && !!feeCalculation;
  // Closed on arrival at every step: open, it covered the payment choices and the
  // entry agreement on a phone (MYK9-3886). The bar already names the total.
  const [detailsOpen, setDetailsOpen] = useState(false);
  // One panel stays mounted across the wizard steps, so a list opened on one kind of step
  // is closed again when the kind changes.
  const [openedOnPayment, setOpenedOnPayment] = useState(isPayment);
  if (openedOnPayment !== isPayment) {
    setOpenedOnPayment(isPayment);
    setDetailsOpen(false);
  }
  const totals = isPayment
    ? computePaymentTotals({
        paymentMethod,
        feeCalculation,
        capacityReady,
        rates: resolvedRates,
      })
    : undefined;

  const classCount = countPanelLines(groups);
  // ALWAYS the sum of the lines rendered above it (Codex #2210 round 6 P2). The
  // lines carry the server's per-line price and Total due the computed total;
  // any gap between them (junior minimum fee, a wait-list line, rounding, a
  // stale line price) is reconciled as its own "Adjustment" row (MYK9-1822).
  const entryFeeCents = sumPanelFeeCents(groups);
  const adjustmentCents = totals ? totals.entryFeeCents - entryFeeCents : 0;
  // The SAME string the totals block shows — one derivation, two widths.
  const headline = formatAmountDue({
    capacityReady,
    capacityUnavailable,
    placeholder: moneyPlaceholder,
    totals,
    entryFeeCents,
    classCount,
  });

  const amountNote = getBarAmountNote({ capacityReady, classCount, totals });

  // Removing a line asks first; `requestRemove` opens the confirmation and the
  // confirmation calls `onRemoveLine` with the very same arguments.
  const { requestRemove, dialog: removeConfirmDialog } = useRemoveLineConfirm(groups, onRemoveLine);
  // The shell is the scrollport; it pads its scroll-padding-bottom by this bar (MYK9-1138).
  const { setBarHeight } = useRegistrationShellChrome();
  // An unpinned bar covers nothing, so the shell must not pad for it (MYK9-3885). The height is
  // held here because a bar that re-pins without resizing reports nothing new.
  const [footerRef, unpinned] = useUnpinWhenTooTall();
  const [barHeight, setMeasuredBarHeight] = useState(0);
  const actionBarRef = useRegisterActionBar<HTMLDivElement>({
    onHeightChange: setMeasuredBarHeight,
  });
  useEffect(() => {
    setBarHeight(unpinned ? 0 : barHeight);
  }, [unpinned, barHeight, setBarHeight]);
  useEffect(() => () => setBarHeight(0), [setBarHeight]);
  const showRemove = isPayment && !!onRemoveLine;

  const lines = (
    <EntriesPanelLines
      groups={groups}
      capacityReady={capacityReady}
      capacityUnavailable={capacityUnavailable}
      placeholder={moneyPlaceholder}
      waitlistClassIds={waitlistClassIds}
      noEntryFeeClassIds={noEntryFeeClassIds}
      {...(showRemove ? { onRemoveLine: requestRemove, removingLineKey } : {})}
    />
  );

  const totalsBlock = (
    <EntriesPanelTotals
      classCount={classCount}
      entryFeeCents={entryFeeCents}
      capacityReady={capacityReady}
      capacityUnavailable={capacityUnavailable}
      placeholder={moneyPlaceholder}
      {...(isPayment ? { discounts: feeCalculation.discounts } : {})}
      {...(adjustmentCents !== 0 ? { adjustmentCents } : {})}
      staffWorkflow={staffWorkflow}
      {...(totals
        ? { payment: { totals, paymentMethod, rates: resolvedRates, waitlistOnly } }
        : {})}
    />
  );

  return (
    <>
      {/* The aside STRETCHES to the row height (the grid's default alignment,
          which is why the shell must not set `items-start`); the card inside it
          is the sticky element. A sticky box can only travel inside its
          containing block, so a content-height column would scroll away with
          the page however the sticky is written. */}
      <aside data-testid="entries-panel" aria-label="Your entry" className="hidden h-full lg:block">
        <div className="sticky top-[calc(var(--registration-header-height,0px)+1.5rem)] space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold text-foreground">Your entry</h2>
          </div>
          {/* Back/Next sit at the TOP of the card (MYK9-1742): a long entry list
              or the payment summary grows below them, so nothing can push the
              buttons off a laptop screen. */}
          {asideNavigation && (
            <div data-testid="entries-panel-aside-navigation">{asideNavigation}</div>
          )}
          <div className="max-h-[50vh] overflow-y-auto">{lines}</div>
          {totalsBlock}
        </div>
      </aside>

      <div
        // Sticky to the bottom of the wizard's OWN scrollport (the shell root),
        // not fixed to the viewport: it stays inside the main area, so it can never
        // paint over the app sidebar at tablet widths, and it occupies flow space
        // at the end of the step, so nothing needs to reserve its height.
        //
        // The PAGE does not need to reserve that height; the sonner stack does.
        // Back/Next live in this bar below 1024px and the toaster is docked to
        // the same bottom edge, so a toast landed on Next and intercepted the tap
        // (MYK9-517). Registering here is the mechanism that already
        // exists for exactly this (`actionBarStore`); it beats a route-scoped
        // toaster position, and it costs nothing at lg, where the bar is
        // display:none and therefore measures 0.
        ref={actionBarRef}
        data-testid="entries-panel-bar"
        aria-label="Your entry"
        className={cn(
          'z-40 border-t border-border bg-card/95 backdrop-blur lg:hidden',
          !unpinned && 'sticky bottom-0'
        )}
      >
        {detailsOpen && (
          <div
            id="entries-panel-details-list"
            data-testid="entries-panel-details-list"
            // A short (landscape) screen leaves less than 65vh above the bar's own buttons.
            className="max-h-[max(8rem,min(65vh,calc(100dvh-16rem)))] space-y-4 overflow-y-auto border-b border-border px-4 py-3"
          >
            {/* On a tall screen a long list scrolls in its own box, so the fee lines are in view
                as the drawer opens. A short screen scrolls the drawer as one, under the pinned
                total, so no row is squeezed (MYK9-3886). */}
            <div className="[@media(min-height:501px)]:max-h-[18vh] [@media(min-height:501px)]:overflow-y-auto">
              {lines}
            </div>
            {totalsBlock}
          </div>
        )}
        <div
          ref={footerRef}
          // The open list is tall enough to cover what the footer just scrolled to (MYK9-3887).
          onClickCapture={event => {
            const target = event.target as Element;
            if (target.closest(`[${CLOSES_ENTRY_DETAILS_ATTR}]`)) setDetailsOpen(false);
          }}
        >
          {/* No vertical padding on a phone: the 44px Details button already sets
            the row height, and every pixel here is taken from the step (MYK9-622). */}
          <div className="flex min-h-11 flex-wrap items-center gap-x-2 px-4 sm:py-1.5">
            <ClipboardList className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span
              data-testid="entries-panel-total"
              className="min-w-0 flex-1 basis-36 text-sm font-medium"
            >
              <span className={cn('break-words', isPayment && 'block')}>
                {classCount} {isPayment ? '' : 'new '}class{classCount === 1 ? '' : 'es'} ·{' '}
                <span className="tabular-nums">{headline}</span>
              </span>
              {/* Before payment it finishes the sentence; on payment it gets its own line,
                so a narrow phone can never clip the label beside Details. */}
              {amountNote && (
                <>
                  {' '}
                  <span
                    data-testid="entries-panel-amount-note"
                    className={cn(
                      'break-words text-xs font-normal text-muted-foreground',
                      isPayment ? 'block' : 'lowercase'
                    )}
                  >
                    {amountNote}
                  </span>
                </>
              )}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="touch"
              data-testid="entries-panel-details"
              aria-expanded={detailsOpen}
              aria-controls="entries-panel-details-list"
              onClick={() => setDetailsOpen(!detailsOpen)}
              className="ml-auto h-auto max-w-full gap-1 whitespace-normal px-2 text-sm"
            >
              {detailsLabel(isPayment)}
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', detailsOpen && 'rotate-180')}
              />
            </Button>
          </div>
          {navigation && <div className="px-4 pb-3 max-[359px]:px-2">{navigation}</div>}
        </div>
      </div>

      {/* Once per panel: the line list above is rendered twice (aside + bar). */}
      {showRemove && removeConfirmDialog}
    </>
  );
};
