import { useEffect, useRef, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { requestEntryPaymentLink } from '@/components/entries/management/requestEntryPaymentLink';
import { staffCardReturnUrl } from '@/pages/RegistrationWizardPage/staffCardHandoff';

interface StaffCardPaymentPanelProps {
  showId: string;
  /** The entries this submission created, all filed under the dog's owner and awaiting payment. */
  entryIds: string[];
}

/**
 * MYK9-2931: the secretary took the entry with "Credit or debit card". It is saved, unpaid,
 * under the dog's owner. The save press normally goes straight to Stripe's card page; this panel
 * is shown only when that did not happen (the link could not be made), to try again. It opens
 * the same page Request payment sends, for exactly those entries. She types the card the
 * exhibitor read out or wrote on the form; the card numbers never touch myK9, and the entries
 * are marked paid when Stripe says the payment went through.
 */
export function StaffCardPaymentPanel({ showId, entryIds }: StaffCardPaymentPanelProps) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Back from Stripe can restore this page from the back-forward cache mid-"Opening"; release
  // the button so she can open the page again (as useReleaseSubmitOnPageRestore does for Pay).
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const openCardPage = async () => {
    if (inFlightRef.current || entryIds.length === 0) return;
    inFlightRef.current = true;
    setOpening(true);
    setError(null);
    let leaving = false;
    try {
      const back = staffCardReturnUrl(window.location.origin, showId);
      const link = await requestEntryPaymentLink({ entryIds, successUrl: back, cancelUrl: back });
      if (!link.ok) {
        setError(link.message);
        return;
      }
      // In this tab, as the save press and an exhibitor's Pay do.
      leaving = true;
      window.location.assign(link.url);
    } finally {
      inFlightRef.current = false;
      if (!leaving) setOpening(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Take the card payment"
      className="space-y-3 rounded-md border border-primary/30 bg-primary/5 p-4"
    >
      <p className="text-sm font-semibold text-foreground">Take the card payment</p>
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
