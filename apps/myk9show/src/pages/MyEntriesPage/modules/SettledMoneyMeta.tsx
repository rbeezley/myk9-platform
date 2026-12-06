import { Check } from 'lucide-react';

/**
 * The show header's money word once nothing is owed on any order. An open
 * wait-list offer is unpaid whatever the balances say, so "Paid" never speaks
 * over it (MYK9-2816).
 */
export function SettledMoneyMeta({ hasOpenOffer }: { hasOpenOffer: boolean }) {
  if (hasOpenOffer) return <span>Payment needed</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
      Paid
    </span>
  );
}
