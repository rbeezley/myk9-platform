import type { Show } from '@/types/show-types';
import { Badge } from '@/components/ui/badge';
import { formatFee } from '@/utils/format';
import { offeredDayOfFee } from '@/features/_shared/dayOfFee';
import { FactCell } from '@/components/common/FactCell';
import { ServiceFeeNote } from '@/features/payments/ServiceFeeNote';
import { acceptsOnlineEntries } from '@/features/payments/onlineEntryGate';
import { entryWindowPhase } from '@/features/_shared/entryWindowMoment';
import { useLandingEntryWindow } from '@/features/_shared/landing/entryWindowContext';
import { entryCloseLabel, entryFeeToday, type EntryFeeToday } from './quickInfoLabels';

/** Blank means unset. A fee of 0 is a real (free) fee, so this is not a truthiness check. */
function isBlank(value: string | number | null | undefined): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}

/** MYK9-3179 (C7): name the price that applies today, so the show page matches the wizard. */
function feeTodayNote(fee: EntryFeeToday, offeredFee: number | null): string | null {
  if (fee.tier === 'day_of_show') {
    return `Day-of-show price, in effect today. The pre-entry price was ${formatFee(fee.preEntryFee)}.`;
  }
  if (fee.tier === 'early_discount_over') {
    return `Regular price. The early-entry price of ${formatFee(fee.preEntryFee)} has ended.`;
  }
  // MYK9-3416: a day-of price still to come is named only when the show offers one.
  return offeredFee !== null && fee.dayOfShowFee !== null
    ? `Day-of-show price: ${formatFee(offeredFee)}`
    : null;
}

const PAYMENT_BADGE_CLASS = 'bg-[#e8e6dc] border-[#d1cfc5] text-[#4d4c48] font-normal';

interface QuickInfoCardsProps {
  show: Show;
  canManageShow?: boolean;
  entryCount?: number | null;
  /** Off where the page already shows the venue, as Show Info does above these facts. */
  showLocation?: boolean;
}

export function QuickInfoCards({
  show,
  canManageShow,
  entryCount,
  showLocation = true,
}: QuickInfoCardsProps) {
  const entryWindow = useLandingEntryWindow(show);
  // MYK9-3179 (C5): the close carries its clock time and the show's zone, not a bare day.
  const close = entryCloseLabel(entryWindow);
  const dayOfFee = offeredDayOfFee(show);
  // While an exhibitor can still enter, they read the price that applies today. The secretary,
  // and anyone once entries have closed, keep the two prices side by side.
  const feeToday =
    canManageShow || entryWindowPhase(entryWindow, new Date()) === 'closed'
      ? null
      : entryFeeToday(show, entryWindow.timeZone);
  const feeNote = feeToday ? feeTodayNote(feeToday, dayOfFee) : null;

  return (
    <div className="flex flex-wrap">
      {canManageShow && entryCount !== undefined ? (
        <FactCell
          label="Total Entries"
          value={entryCount === null ? 'Unavailable' : String(entryCount)}
          {...(close ? { secondary: close.sentence } : {})}
        />
      ) : (
        <FactCell label={close?.label ?? 'Entries Close'} value={close?.value ?? null} />
      )}
      {showLocation && (
        <FactCell label="Location" value={isBlank(show.location) ? null : show.location} />
      )}
      <FactCell
        label="Entry Fee"
        value={
          isBlank(show.preEntryFee)
            ? null
            : formatFee(feeToday ? feeToday.todayFee : show.preEntryFee)
        }
        secondary={
          <>
            {feeToday
              ? feeNote && <div>{feeNote}</div>
              : dayOfFee !== null && <div>Day of show: {formatFee(dayOfFee)}</div>}
            {/* MYK9-1963: the card service fee, said beside the fee it adds to. */}
            {!canManageShow && <ServiceFeeNote show={show} />}
          </>
        }
      />
      <div className="flex-1 min-w-[120px] px-4 py-2.5">
        <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1.5">
          Payment Methods
        </div>
        <div className="flex flex-wrap gap-1.5">
          {/* Every show takes card, but a row whose value is not known yet (a partial or
              stale read) claims nothing, like the fee note and the Enter button. */}
          {acceptsOnlineEntries(show) && (
            <Badge variant="outline" className={PAYMENT_BADGE_CLASS}>
              Card
            </Badge>
          )}
          {show.acceptCheckPayments && (
            <Badge variant="outline" className={PAYMENT_BADGE_CLASS}>
              Check
            </Badge>
          )}
          {show.acceptCashPayments && (
            <Badge variant="outline" className={PAYMENT_BADGE_CLASS}>
              Cash
            </Badge>
          )}
        </div>
      </div>
    </div>
  );
}
