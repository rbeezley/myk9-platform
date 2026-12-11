import { useRef, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { requestEntryPaymentLink } from '@/components/entries/management/requestEntryPaymentLink';

interface StaffCardPaymentPanelProps {
  showId: string;
  /** The entries this submission created, all filed under the dog's owner and awaiting payment. */
  entryIds: string[];
}

/**
 * MYK9-2931: the secretary took the entry with "Credit or debit card". It is saved, unpaid,
 * under the dog's owner; this opens Stripe's own card page for exactly those entries (the same
 * page Request payment sends), in a new tab so this receipt stays put. She types the card the
 * exhibitor read out or wrote on the form; the card numbers never touch myK9, and the entries
 * are marked paid when Stripe says the payment went through.
 */
export function StaffCardPaymentPanel({ showId, entryIds }: StaffCardPaymentPanelProps) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const openCardPage = async () => {
    if (inFlightRef.current || entryIds.length === 0) return;
    inFlightRef.current = true;
    setOpening(true);
    setError(null);
    // Opened now, inside the press, so the browser does not block it as a pop-up; it is
    // pointed at Stripe once the link exists, or closed if no link was made.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const back = `${window.location.origin}/shows/${encodeURIComponent(showId)}/entries`;
      const link = await requestEntryPaymentLink({
        entryIds,
        successUrl: back,
        cancelUrl: back,
      });
      if (!link.ok) {
        tab?.close();
        setError(link.message);
        return;
      }
      if (tab) tab.location.href = link.url;
      else window.location.assign(link.url);
    } finally {
      inFlightRef.current = false;
      setOpening(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Take the card payment"
      className="space-y-3 rounded-md border border-primary/30 bg-primary/5 p-4"
    >
      <p className="text-sm font-semibold text-foreground">Next: take the card payment</p>
      <p className="text-sm text-muted-foreground">
        The entry is saved and waiting for payment. Open the card page and type the card number, the
        name on the card, and the exhibitor&rsquo;s email for their receipt. The entry is marked
        paid as soon as the payment goes through.
      </p>
      <Button
        type="button"
        size="touch"
        onClick={() => void openCardPage()}
        disabled={opening || entryIds.length === 0}
      >
        <CreditCard className="mr-2 h-4 w-4" />
        {opening ? 'Opening the card page…' : 'Open the card page'}
      </Button>
      {error && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <p className="text-xs text-muted-foreground">
        Closed it by mistake? Use Request payment on this entry in Entries to open it again.
      </p>
    </div>
  );
}
