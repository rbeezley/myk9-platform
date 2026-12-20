import { Check } from 'lucide-react';
import type { MyEntry } from './my-entries-types';
import { deriveSettledMoneyWord } from './settledMoneyWord';

function PaidWord() {
  return (
    <span className="inline-flex items-center gap-1">
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
      Paid
    </span>
  );
}

/**
 * The show header's money words once nothing is owed on any order. "Paid"
 * needs a row that was paid: an open waitlist offer is unpaid whatever the
 * balances say (MYK9-2816), and a dog waiting on the waitlist owes nothing
 * yet without having paid anything (MYK9-3287). Each fact is its own span,
 * because the meta line separates facts by gap, not by punctuation.
 */
export function SettledMoneyMeta({ orders }: { orders: MyEntry[] }) {
  switch (deriveSettledMoneyWord(orders)) {
    case 'payment-needed':
      return <span>Payment needed</span>;
    case 'paid':
      return <PaidWord />;
    case 'paid-and-waitlisted':
      return (
        <>
          <PaidWord />
          <span>Waitlist: nothing due now</span>
        </>
      );
    case 'waitlisted':
      return (
        <>
          <span>Waitlisted</span>
          <span>Nothing due now</span>
        </>
      );
    case 'free':
      return <span>Free entry</span>;
    case 'nothing-due':
      return <span>Nothing due now</span>;
  }
}
