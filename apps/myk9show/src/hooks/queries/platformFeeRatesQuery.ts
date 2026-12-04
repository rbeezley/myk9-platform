import type { PlatformFeeRates } from '@/store/cartStore.helpers';

/**
 * The live platform fee rates from the `platform_settings` singleton, which a
 * site admin can change with no deploy: the percent, the flat per-checkout
 * component, and the floor (MYK9-197). flat/min are 0 unless deliberately set,
 * so by default this is the percentage-only rate it has always been.
 *
 * TWO hooks over one query, because the two callers need different things from
 * rates that have not been read:
 *
 *  - `usePlatformFeeRates()` collapses loading / failure / absent into the
 *    fallback defaults. Correct for the CART PREVIEW: a plausible number beats a
 *    blank, and stripe-checkout reads the same row server-side (authoritative
 *    for the actual charge), so the preview only has to agree, not decide.
 *  - `usePlatformFeeRatesQuery()` keeps `null` for "not read" and reports the
 *    query state. Required by the surface that EDITS the rates, where the
 *    constants would be a fabricated fact — and where a "has this changed?"
 *    comparison against them silently inverts (MYK9 impeccable p11 / B3).
 *
 * `read` is passed in so the read module stays separate from this file (MYK9-2584; the
 * landing page no longer reads the rate, MYK9-2765). The queryFn itself returns `PlatformFeeRates | null` so the distinction is
 * made ONCE, at the read, rather than re-derived by each caller.
 */
export function platformFeeRatesQueryOptions(read: () => Promise<PlatformFeeRates | null>) {
  return {
    queryKey: ['platform-settings', 'fee-rates'] as const,
    queryFn: read,
    // Payment-facing: the server charges the live platform_settings rates, so the
    // preview must not show a stale fee. Keep it short-lived and revalidate when
    // the cart is opened / refocused, rather than caching for minutes.
    staleTime: 30 * 1000,
    gcTime: 5 * 60 * 1000,
    refetchOnMount: 'always' as const,
    refetchOnWindowFocus: true,
  };
}
