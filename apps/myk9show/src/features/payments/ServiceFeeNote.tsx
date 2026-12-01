/**
 * The service fee, said once and quietly (MYK9-1963, MYK9-2646): one line beside the
 * entry fee on a browsing page, before the exhibitor starts the wizard. It names no
 * percentage; the exact amount appears only where money changes hands (checkout, receipt).
 * One component, so the wording lives in one place for the show page and every landing style.
 *
 * The line appears only when the live `platform_settings` read is `ready` and the rate is
 * above zero: while it loads, offline, or after a failed read we do not know whether a fee
 * applies, and a club on a no-fee rate has nothing to disclose.
 *
 * It also appears only where an exhibitor could still enter online: the show
 * takes online entries (the fee is a card-payment fee) and its entry window is
 * open or opens later. A closed or window-less show has nothing to enter.
 */
import { Link } from 'react-router-dom';
import { usePlatformFeeRatesQuery } from '@/hooks/queries/usePlatformFeeRates';
import { formatPlatformFeeLabel } from '@/store/cartStore.helpers';
import { getEntryStatus } from '@/utils/entryStatusUtils';
import { acceptsOnlineEntries } from '@/features/payments/onlineEntryGate';
import type { Show } from '@/types/show-types';

interface ServiceFeeNoteProps {
  show: Show;
  className?: string;
}

/** True while an exhibitor could still enter this show online (open, or opening later). */
function exhibitorCouldEnterOnline(show: Show): boolean {
  // A row whose value is not known yet (a partial or stale read) quotes no fee. The entry
  // status alone does not cover it: a future window reads `not_yet_open` before the status
  // looks at this value.
  if (!acceptsOnlineEntries(show)) return false;
  const { status } = getEntryStatus(show);
  return status === 'accepting' || status === 'closing_soon' || status === 'not_yet_open';
}

/**
 * True when the line may show: the show offers online entry to attach a fee to, the live
 * rates are read, and the rate is above zero.
 */
export function useServiceFeeApplies(show: Show): boolean {
  const { rates, state } = usePlatformFeeRatesQuery();
  if (state !== 'ready' || !rates || !exhibitorCouldEnterOnline(show)) return false;
  return formatPlatformFeeLabel(rates) !== '0%';
}

/** The quiet line itself, with no gating: callers decide whether a fee applies. */
export function ServiceFeeLine({ className }: { className?: string }) {
  return (
    <span className={className}>
      A service fee applies when you pay online.{' '}
      <Link to="/fees" className="underline underline-offset-2">
        How fees work
      </Link>
    </span>
  );
}

export function ServiceFeeNote({ show, className }: ServiceFeeNoteProps) {
  if (!useServiceFeeApplies(show)) return null;
  return <ServiceFeeLine {...(className ? { className } : {})} />;
}
