import { useCallback, useEffect, useRef, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { requestEntryPaymentLink } from '@/components/entries/management/requestEntryPaymentLink';
import { fetchDeskFormDueCents, type DeskFormOutcome } from '@/features/registration/deskFormDue';
import {
  handOffStaffCard,
  type StaffCardRequest,
} from '@/pages/RegistrationWizardPage/staffCardHandoff';
import { DeskFormOutcomeNotice } from './DeskFormOutcomeNotice';

interface StaffCardPaymentPanelProps {
  showId: string;
  request: StaffCardRequest;
}

type Phase =
  | { kind: 'opening' }
  | { kind: 'ready'; error: string | null }
  | { kind: 'notOpened'; outcome: DeskFormOutcome }
  | { kind: 'nothingDue' };

/**
 * MYK9-2931: the secretary took the entry with "Credit or debit card". It is saved, unpaid, under
 * the dog's owner. This panel is the ONE place that opens Stripe's card page for it (the same page
 * Request payment sends), so every opening passes the form-balance check in `handOffStaffCard`.
 * It starts on its own as the receipt shows, so the secretary's one press takes her there, as an
 * exhibitor's Pay does; "Open the card page" is the retry. The card numbers never touch myK9, and
 * the entries are marked paid when Stripe says the payment went through.
 */
export function StaffCardPaymentPanel({ showId, request }: StaffCardPaymentPanelProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'opening' });
  const inFlightRef = useRef(false);
  // agy PR 5115 round 3: she may leave the receipt (Entry Forms, Add another entry) while the
  // link is being made; a panel no longer on screen never sends the tab to Stripe.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const open = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setPhase({ kind: 'opening' });
    try {
      const handoff = await handOffStaffCard({
        showId,
        formId: request.formId,
        created: request.created,
        origin: window.location.origin,
        readFormDueCents: () => fetchDeskFormDueCents(showId, request.ownerId),
        requestLink: requestEntryPaymentLink,
        goTo: url => {
          if (mountedRef.current) window.location.assign(url);
        },
      });
      if (!mountedRef.current) return;
      // Leaving for Stripe: the button stays "Opening" until the page goes, or Back restores it.
      if (handoff.kind === 'redirecting') return;
      if (handoff.kind === 'failed') setPhase({ kind: 'ready', error: handoff.message });
      else if (handoff.kind === 'notOpened') setPhase(handoff);
      else setPhase({ kind: 'nothingDue' });
    } finally {
      inFlightRef.current = false;
    }
  }, [showId, request]);

  useEffect(() => {
    void open();
  }, [open]);

  // Back from Stripe can restore this page from the back-forward cache mid-"Opening"; offer the
  // button again so she can reopen the page.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setPhase({ kind: 'ready', error: null });
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  if (phase.kind === 'nothingDue') return null;
  if (phase.kind === 'notOpened') {
    return <DeskFormOutcomeNotice showId={showId} outcome={phase.outcome} />;
  }

  const opening = phase.kind === 'opening';
  return (
    <div
      role="region"
      aria-label="Take the card payment"
      className="space-y-3 rounded-md border border-primary/30 bg-primary/5 p-4"
    >
      <p className="text-sm font-semibold text-foreground">Take the card payment</p>
      <p className="text-sm text-muted-foreground">
        The entry is saved and waiting for payment. On the card page, type the card number, the name
        on the card, and the exhibitor&rsquo;s email for their receipt. The entry is marked paid as
        soon as the payment goes through.
      </p>
      <Button type="button" size="touch" onClick={() => void open()} disabled={opening}>
        <CreditCard className="mr-2 h-4 w-4" />
        {opening ? 'Opening the card page…' : 'Open the card page'}
      </Button>
      {phase.kind === 'ready' && phase.error && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{phase.error}</AlertDescription>
        </Alert>
      )}
      <p className="text-xs text-muted-foreground">
        Closed it by mistake? Use Request payment on this entry in Entries to open it again.
      </p>
    </div>
  );
}
