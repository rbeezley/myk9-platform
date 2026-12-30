/**
 * Says why the payout a reminder link named is not one of the cards below
 * (MYK9-3745).
 */
import { Button } from '@/components/ui/button';
import { useOnlineStatus } from '@/lib/networkUtils';
import type { ReminderPayouts } from '@/features/admin-system-health/payoutReminder';

export function LinkedPayoutNote({
  payoutId,
  payouts,
  finishedReason,
  checking,
  onRetry,
}: {
  payoutId: string;
  payouts: ReminderPayouts;
  /** Why the payout needs nothing more; null while it does or may. */
  finishedReason: string | null;
  /** The read has not answered; the payout's card is withheld meanwhile. */
  checking: boolean;
  onRetry: () => void;
}) {
  const online = useOnlineStatus();

  let text: string;
  if (checking) {
    text = 'Checking the payout from your reminder. It may be waiting for your approval.';
  } else if (!payouts) {
    text = online
      ? 'We could not check the payout from your reminder. It may be waiting for your approval.'
      : 'Offline. The payout from your reminder cannot be checked. It may be waiting for your approval.';
  } else {
    text = finishedReason
      ? `From your reminder: ${finishedReason}`
      : 'The payout from your reminder still needs you, but it is not shown below. Restart the app.';
  }
  // A read that has not answered can be asked again; offline it retries itself.
  const canRetry = online && (checking || !payouts);
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted p-3 text-sm"
    >
      <p className="min-w-0">
        {text} <span className="font-mono text-xs">Payout {payoutId.slice(0, 8)}</span>
      </p>
      {canRetry && (
        <Button variant="outline" className="min-h-11" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
