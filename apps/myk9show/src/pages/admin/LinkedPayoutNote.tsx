/**
 * Says why the payout a reminder link named is not one of the cards below
 * (MYK9-3745).
 */
import { useOnlineStatus } from '@/lib/networkUtils';
import type { ReminderPayouts } from '@/features/admin-system-health/payoutReminder';

export function LinkedPayoutNote({
  payoutId,
  payouts,
  finishedReason,
}: {
  payoutId: string;
  payouts: ReminderPayouts;
  /** Why the payout needs nothing more; null while it does or may. */
  finishedReason: string | null;
}) {
  const online = useOnlineStatus();

  let text: string;
  if (!payouts) {
    text = online
      ? 'We could not check the payout from your reminder.'
      : 'Offline. The payout from your reminder cannot be checked.';
  } else {
    text = finishedReason
      ? `From your reminder: ${finishedReason}`
      : 'The payout from your reminder still needs you, but it is not shown below. Restart the app.';
  }
  return (
    <p role="status" className="rounded-xl border border-border bg-muted p-3 text-sm">
      {text} <span className="font-mono text-xs">Payout {payoutId.slice(0, 8)}</span>
    </p>
  );
}
