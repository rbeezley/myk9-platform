import { motion } from 'framer-motion';
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { SubscriptionManager } from '@/components/subscription/SubscriptionManager';
import { Card, CardContent } from '@/components/ui/card';
import { CreditCard, Crown, Star, Award, CheckCircle, Loader2 } from 'lucide-react';
import { useSubscriptionGate } from '@/hooks/useSubscriptionGate';

export default function SubscriptionPage() {
  // Both values come from the entitlement resolver via the gate — the founding
  // end date used to be read straight off `people.early_adopter_until`, which
  // no longer exists (task 8.2).
  const {
    isEarlyAdopter,
    foundingUntil,
    premiumIncluded,
    hasPaidSubscription,
    isPaidStatusPending,
    isLoading,
  } = useSubscriptionGate();
  const [searchParams] = useSearchParams();
  // Stripe checkout redirects here with ?checkout=success after payment.
  const justCheckedOut = searchParams.get('checkout') === 'success';
  // Locked-view return target persisted by PricingPage before the Stripe
  // redirect (React Router state cannot cross it). Read once into state and
  // clear so a later unrelated visit never resurrects a stale target.
  const [postCheckoutReturnTo] = useState<string | null>(() => {
    if (!justCheckedOut) return null;
    const stored = sessionStorage.getItem('postCheckoutReturnTo');
    sessionStorage.removeItem('postCheckoutReturnTo');
    return stored && stored.startsWith('/') ? stored : null;
  });

  // MYK9-2598: while the premium_included switch is on there is nothing to buy
  // or manage, so the page hands off to /account unless the account still has
  // a paid subscription (which keeps its billing controls to cancel it). It
  // waits for the paid result itself, not just for enough to display Premium.
  if (
    premiumIncluded === null ||
    (premiumIncluded === true && (isLoading || isPaidStatusPending))
  ) {
    return (
      <div
        role="status"
        aria-label="Loading subscription"
        className="flex min-h-[50vh] items-center justify-center"
      >
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
      </div>
    );
  }
  if (premiumIncluded === true && !hasPaidSubscription) {
    return <Navigate to="/account" replace />;
  }

  return (
    <motion.div
      className="pt-6 pb-8 px-4 sm:px-6 lg:px-8"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="text-center">
          <h1 className="text-3xl font-bold flex items-center justify-center gap-3">
            <CreditCard className="h-8 w-8 text-blue-600" />
            Subscription Management
          </h1>
          <p className="text-muted-foreground mt-2">
            Manage your subscription, billing, and account preferences
          </p>
        </div>

        {/* Post-checkout confirmation (Stripe redirect) */}
        {justCheckedOut && (
          <Card className="border-green-500/60">
            <CardContent className="flex items-center gap-3 p-4">
              <CheckCircle className="h-6 w-6 shrink-0 text-green-600" />
              <div className="text-sm">
                <p>
                  <span className="font-semibold">Payment received!</span> Your premium subscription
                  is activating — this can take a few seconds. If your plan below still shows the
                  old one, refresh the page.
                </p>
                {postCheckoutReturnTo && (
                  <Link
                    to={postCheckoutReturnTo}
                    className="mt-2 inline-block font-medium text-primary hover:underline"
                  >
                    ← Back to your dog
                  </Link>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Founding member banner */}
        {isEarlyAdopter && foundingUntil && (
          <Card className="border-amber-400/60">
            <CardContent className="flex items-center gap-3 p-4">
              <Award className="h-6 w-6 shrink-0 text-amber-500" />
              <p className="text-sm">
                <span className="font-semibold">Founding member</span> — premium is on us until{' '}
                {new Date(foundingUntil).toLocaleDateString()}. Thank you for being here early.
              </p>
            </CardContent>
          </Card>
        )}

        {/* Feature Highlights */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <Card>
            <CardContent className="p-6 text-center">
              <Star className="h-8 w-8 mx-auto mb-3 text-amber-500" />
              <h3 className="font-semibold">Title Tracking</h3>
              <p className="text-sm text-muted-foreground">
                Automatic title progress and performance statistics for every dog
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6 text-center">
              <Crown className="h-8 w-8 mx-auto mb-3 text-purple-500" />
              <h3 className="font-semibold">Health &amp; Training</h3>
              <p className="text-sm text-muted-foreground">
                Health records, vaccinations, training journal, and pedigree management
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6 text-center">
              <CreditCard className="h-8 w-8 mx-auto mb-3 text-green-500" />
              <h3 className="font-semibold">Flexible Billing</h3>
              <p className="text-sm text-muted-foreground">
                Monthly or annual plans with easy cancellation
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Main Subscription Manager */}
        <SubscriptionManager />
      </div>
    </motion.div>
  );
}
