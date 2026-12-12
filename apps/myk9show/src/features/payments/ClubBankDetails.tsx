import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { AlertCircle } from 'lucide-react';
import { useClubBankDetails, startChangeClubBank, type ClubPayoutDestination } from './clubBank';

interface ClubBankDetailsProps {
  clubId: string;
}

function destinationLine(destination: ClubPayoutDestination): string {
  const fallback = destination.kind === 'card' ? 'Debit card' : 'Bank account';
  const name = destination.name ?? fallback;
  const suffix = destination.kind === 'card' && destination.name ? ' debit card' : '';
  return `${name}${suffix} ending in ${destination.last4}`;
}

/**
 * The club's bank once set-up is finished (MYK9-1984, owner decision 2026-11-14 "show it, and link
 * to Stripe to change it"). Shown to this club's admins only; a site admin who is not the
 * club's admin reads the status card instead (MYK9-2542).
 *
 * INTENT: a treasurer can check where the money goes, and change it, without asking anyone.
 * The app never shows or keeps a full account or routing number: the name and last four come
 * from Stripe on each visit, and the change happens on Stripe's own page.
 */
export function ClubBankDetails({ clubId }: ClubBankDetailsProps) {
  const details = useClubBankDetails(clubId, true);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const inFlightRef = useRef(false);

  // Back from Stripe can restore this page from the back-forward cache mid-"Opening": offer the
  // button again, and read the bank afresh in case it was just changed.
  const { refetch } = details;
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setIsOpening(false);
      void refetch();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [refetch]);

  const handleChange = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsOpening(true);
    setChangeError(null);
    try {
      window.location.assign(await startChangeClubBank(clubId));
    } catch (error) {
      setChangeError(error instanceof Error ? error.message : 'Something went wrong');
      // Released only on failure: on success the browser is leaving for Stripe.
      setIsOpening(false);
    } finally {
      inFlightRef.current = false;
    }
  };

  const destination = details.data?.destination ?? null;
  const signInEmail = details.data?.sign_in_email ?? null;

  return (
    <div className="space-y-3">
      {details.isLoading && <Skeleton className="h-5 w-64" />}

      {details.isError && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Couldn&apos;t load your bank details from Stripe.
          </p>
          <Button variant="outline" size="touch" onClick={() => void details.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {details.isSuccess && (
        <dl className="space-y-1 text-sm">
          <div>
            <dt className="sr-only">Paid to</dt>
            <dd className="font-medium">
              {destination
                ? destinationLine(destination)
                : 'Stripe didn’t say which account your deposits go to. Check it with Change bank account.'}
            </dd>
          </div>
          {signInEmail && (
            <div className="text-muted-foreground">
              <dt className="inline">Stripe sign-in email: </dt>
              <dd className="inline break-all">{signInEmail}</dd>
            </div>
          )}
        </dl>
      )}

      {changeError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{changeError}</AlertDescription>
        </Alert>
      )}

      <Button variant="outline" onClick={() => void handleChange()} disabled={isOpening}>
        {isOpening ? 'Opening Stripe' : 'Change bank account'}
      </Button>
      <p className="text-sm text-muted-foreground">
        You&apos;ll confirm your password, then change the bank on Stripe&apos;s page. Stripe sends
        a code to the phone of the person who connected the bank
        {signInEmail ? ', or to the email above' : ''}. If they have left the club, choose &ldquo;I
        no longer have access to this phone number&rdquo; on Stripe&apos;s page, or email{' '}
        <a className="underline" href="mailto:support@myk9show.com">
          support@myk9show.com
        </a>
        .
      </p>
    </div>
  );
}
