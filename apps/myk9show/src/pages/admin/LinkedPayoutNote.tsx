/**
 * Says why the payout a reminder link named is not one of the cards below
 * (MYK9-3745).
 */
import { useMemo } from 'react';
import { useOnlineStatus } from '@/lib/networkUtils';
import { payoutNotWaitingReason } from '@/features/admin-system-health/payoutReminder';
import { useReminderPayoutStatuses } from '@/features/admin-system-health/useReminderPayouts';

export function LinkedPayoutNote({ payoutId }: { payoutId: string }) {
  const online = useOnlineStatus();
  const ids = useMemo(() => [payoutId], [payoutId]);
  const { payouts, isLoading } = useReminderPayoutStatuses(ids);
  if (isLoading) return null;

  let text: string;
  if (!payouts) {
    text = online
      ? 'We could not check the payout from your reminder.'
      : 'Offline. The payout from your reminder cannot be checked.';
  } else {
    const status = payouts.statuses.get(payoutId);
    // A held or approved payout stays in the list, so missing from it is not an answer.
    const reason =
      status === 'held' || status === 'approved' ? null : payoutNotWaitingReason(status);
    text = reason
      ? `From your reminder: ${reason}`
      : 'The payout from your reminder still needs you, but it is not shown below. Reload the page.';
  }
  return (
    <p role="status" className="rounded-xl border border-border bg-muted p-3 text-sm">
      {text} <span className="font-mono text-xs">Payout {payoutId.slice(0, 8)}</span>
    </p>
  );
}
