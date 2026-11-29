import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Landmark, AlertCircle } from 'lucide-react';
import type { ClubStripeAccount } from './useClubStripeAccount';

interface ClubBankStatusCardProps {
  account: ClubStripeAccount | null | undefined;
  isLoading: boolean;
  isSuccess: boolean;
  onRetry: () => void;
}

/** Where the club stands with bank set-up, in third-person words. */
function clubBankStatusSentence(account: ClubStripeAccount | null): string {
  if (!account) return 'This club has not connected a bank account yet.';
  if (!account.onboarding_complete) return 'This club has not finished bank set-up.';
  if (!account.payouts_enabled) {
    // The flags say only that set-up was submitted and payouts are off, not why: Stripe may
    // still be verifying, want more information, or have switched payouts off.
    return 'This club has finished bank set-up, and payouts to its bank account are currently off.';
  }
  return 'This club’s bank account is connected, and payouts are switched on.';
}

/**
 * The Bank account card for a viewer who is not this club's admin (MYK9-2542, owner decision
 * 2026-11-28 "No, status only"). A site admin reads where the club stands; set-up stays with the
 * club's own admins, so there is no set-up button and the card never speaks as the club.
 */
export function ClubBankStatusCard({
  account,
  isLoading,
  isSuccess,
  onRetry,
}: ClubBankStatusCardProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Landmark className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <CardTitle role="heading" aria-level={2}>
            Bank account
          </CardTitle>
        </div>
        <CardDescription>Only this club’s admins can set up its bank account.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && <Skeleton className="h-4 w-72" />}
        {/* Anything short of a real answer that is not loading: failed, or paused offline with no
            cached result. Names no cause and claims nothing about the club's account. */}
        {!isLoading && !isSuccess && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription className="space-y-3">
              <p>Couldn&apos;t load this club&apos;s bank account status.</p>
              <Button variant="outline" size="touch" onClick={onRetry}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {isSuccess && <p className="text-sm">{clubBankStatusSentence(account ?? null)}</p>}
      </CardContent>
    </Card>
  );
}
