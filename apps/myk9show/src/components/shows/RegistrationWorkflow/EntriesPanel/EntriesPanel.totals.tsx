import React from 'react';
import { Calendar, Info, Tag } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { formatCartCurrency, type PlatformFeeRates } from '@/store/cartStore.helpers';
import { PlatformFeeNotes, PlatformFeeSplitLines } from '@/features/payments/PlatformFeeSplitLines';
import { getPaymentMethodLabel } from '../PaymentStep/utils';
import { availabilityPlaceholder } from '../PaymentStep/types';
import type { PaymentMethod } from '@/types/show-registration-types';
import { formatAmountDue, type PaymentTotals } from './EntriesPanel.helpers';

export interface EntriesPanelTotalsProps {
  classCount: number;
  /** Entry fees only, in integer cents. */
  entryFeeCents: number;
  capacityReady: boolean;
  capacityUnavailable?: boolean | undefined;
  /** Overrides the availability copy when another read is the reason. */
  placeholder?: string | undefined;
  /** Discounts applied to the entry. Always empty today; see MEMORY. */
  discounts?: readonly { amount: number; description: string }[] | undefined;
  /**
   * Signed gap between the computed total and the itemised line sum. Zero
   * (omitted) when they match.
   */
  adjustmentCents?: number | undefined;
  /**
   * MYK9-2020: a secretary keying in someone's entry. On-behalf entries are
   * never paid by card, so there is no service fee to promise.
   */
  staffWorkflow?: boolean | undefined;
  /** Payment step only — when present the money block is the payable one. */
  payment?:
    | {
        totals: PaymentTotals;
        paymentMethod: PaymentMethod | '';
        rates: PlatformFeeRates;
        /** MYK9-2673: nothing is due, so no method is named and no at-show payment is asked for. */
        waitlistOnly?: boolean | undefined;
      }
    | undefined;
}

function moneyOrPlaceholder(
  capacityReady: boolean,
  capacityUnavailable: boolean | undefined,
  cents: number,
  placeholder?: string | undefined
): string {
  if (capacityReady) return formatCartCurrency(cents);
  return placeholder ?? availabilityPlaceholder(capacityUnavailable);
}

/**
 * The panel's money footer.
 *
 * Before payment it shows entry fees only and says where the service fee
 * appears. On the payment step it adds subtotal / service fee / total due,
 * computed by `computePaymentTotals` — the predicate and rounding lifted out of
 * the retired `PaymentSummaryCard`, so the two cannot disagree (MYK9-367).
 */
export const EntriesPanelTotals: React.FC<EntriesPanelTotalsProps> = ({
  classCount,
  entryFeeCents,
  capacityReady,
  capacityUnavailable,
  placeholder,
  discounts,
  adjustmentCents,
  staffWorkflow = false,
  payment,
}) => {
  const totals = payment?.totals;
  // Shared with the phone bar's headline so the two can never disagree.
  const amountDue = formatAmountDue({
    capacityReady,
    capacityUnavailable,
    // The row the eye goes to, and the one `placeholder` had not reached: it
    // read "Checking availability" while every other row in the same card read
    // "Checking fees", which also split it from the phone bar's headline that
    // is supposed to be the SAME string (MYK9-642 P-F2).
    placeholder,
    totals,
    entryFeeCents: totals?.amountDueCents ?? 0,
    classCount,
    omitFormMoneySuffix: true,
  });

  return (
    // `contents` below lg: the phone drawer is then the total row's containing block, so the
    // row can pin to the drawer's bottom edge from anywhere in the list (MYK9-3886).
    <div className="space-y-2 max-lg:contents">
      <Separator />
      <p className="text-sm text-muted-foreground">
        {classCount} class{classCount === 1 ? '' : 'es'}
      </p>
      <div className="flex items-baseline justify-between gap-2 text-base font-semibold">
        <span>Entry fees</span>
        <span className="tabular-nums">
          {moneyOrPlaceholder(capacityReady, capacityUnavailable, entryFeeCents, placeholder)}
        </span>
      </div>

      {!payment ? (
        // MYK9-2673: no service fee is charged on $0 (a waitlist-only selection).
        !staffWorkflow &&
        !(capacityReady && entryFeeCents === 0) && (
          <p className="text-xs text-muted-foreground">
            Plus an online service fee, shown at payment.
          </p>
        )
      ) : (
        <>
          {!payment.waitlistOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground">Payment method</span>
              <Badge variant="outline">
                {payment.paymentMethod
                  ? getPaymentMethodLabel(payment.paymentMethod)
                  : 'Not selected'}
              </Badge>
            </div>
          )}
          {(discounts ?? []).map((discount, index) => (
            <div key={index} className="flex justify-between gap-2 text-sm text-success">
              <span className="flex min-w-0 items-center gap-1">
                <Tag className="h-3 w-3 shrink-0" />
                <span className="break-words">{discount.description}</span>
              </span>
              <span className="shrink-0">
                {capacityReady ? `-$${discount.amount.toFixed(2)}` : '—'}
              </span>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="tabular-nums">
              {moneyOrPlaceholder(capacityReady, capacityUnavailable, entryFeeCents, placeholder)}
            </span>
          </div>
          {/* The gap, said out loud. Without this row the total simply disagrees
              with every line above it and nothing explains why. */}
          {!!adjustmentCents && (
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="text-muted-foreground">Adjustment</span>
              <span className="tabular-nums">
                {capacityReady
                  ? `${adjustmentCents > 0 ? '+' : '-'}${formatCartCurrency(Math.abs(adjustmentCents))}`
                  : '—'}
              </span>
            </div>
          )}
          {totals?.isPayableCard && (
            <PlatformFeeSplitLines
              subtotalCents={totals.entryFeeCents}
              rates={payment.rates}
              showNotes={false}
            />
          )}
          <Separator />
          {/* `-bottom-3` covers the drawer's padding. */}
          <div className="flex items-baseline justify-between gap-2 text-lg font-semibold max-lg:sticky max-lg:-bottom-3 max-lg:bg-card max-lg:py-1">
            {/* MYK9-1966: with the form's money chosen nothing may be owed, so the row names the fees. */}
            <span>{totals?.isFormMoney ? 'Total entry fees' : 'Total due'}</span>
            <span className="tabular-nums">{amountDue}</span>
          </div>
          {totals?.isPayableCard && (
            <PlatformFeeNotes subtotalCents={totals.entryFeeCents} rates={payment.rates} />
          )}
          {totals?.requiresPaymentMethod && (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertDescription>Choose a payment method to continue.</AlertDescription>
            </Alert>
          )}
          {!payment.waitlistOnly && ['check', 'cash'].includes(payment.paymentMethod) && (
            <Alert>
              <Calendar className="h-4 w-4" />
              <AlertDescription>
                Payment must be completed at the show before check-in.
              </AlertDescription>
            </Alert>
          )}
        </>
      )}
    </div>
  );
};
