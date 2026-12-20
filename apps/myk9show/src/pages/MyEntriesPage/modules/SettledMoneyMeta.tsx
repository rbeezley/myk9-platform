import { Check } from 'lucide-react';
import type { MyEntry } from './my-entries-types';
import { deriveSettledMoneyWord, settledMoneyFacts } from './settledMoneyWord';

/**
 * The show header's money words once nothing is owed on any order. "Paid"
 * needs a row that was paid: an open waitlist offer is unpaid whatever the
 * balances say (MYK9-2816), and a waitlisted entry owes nothing yet without
 * having paid anything (MYK9-3287). Each fact is its own span, because the
 * meta line separates facts by gap, not by punctuation.
 */
export function SettledMoneyMeta({ orders }: { orders: MyEntry[] }) {
  return (
    <>
      {settledMoneyFacts(deriveSettledMoneyWord(orders)).map(fact =>
        fact === 'Paid' ? (
          <span key={fact} className="inline-flex items-center gap-1">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Paid
          </span>
        ) : (
          <span key={fact}>{fact}</span>
        )
      )}
    </>
  );
}
