import { useQuery } from '@tanstack/react-query';
import { DEFAULT_PLATFORM_FEE_RATES, type PlatformFeeRates } from '@/store/cartStore.helpers';
import { platformFeeRatesQueryOptions } from './platformFeeRatesQuery';
import { readPlatformFeeRates } from './platformFeeRatesRead';

/**
 * Why a nominal union and not `{ rates, isLoading, isError }`: those three
 * booleans cannot express the two states that actually matter here, and both
 * resolve toward the confident answer if you let them.
 *
 *  - 'unavailable' covers BOTH a failed read and a PAUSED one. React Query keeps
 *    the last good `data` when a refetch fails, so `isError` alongside stale
 *    values would let the card show them as current and let an admin overwrite
 *    the live checkout rates from them. And with networkMode:'online' an
 *    offline load is neither loading nor errored, so anything keyed on those two
 *    booleans reads a never-executed query as a definite answer.
 *  - 'absent' is the one genuine fact in that neighbourhood: the row resolved and
 *    holds no usable rate. It is the only arm that may say so to the operator.
 */
export type PlatformFeeRateState = 'loading' | 'unavailable' | 'absent' | 'ready';

export interface PlatformFeeRatesQuery {
  /** Non-null ONLY when `state` is 'ready'. Never a cached value from a failed read. */
  rates: PlatformFeeRates | null;
  state: PlatformFeeRateState;
}

/** The fee rates WITH their query state, for the surface that edits them. */
export function usePlatformFeeRatesQuery(): PlatformFeeRatesQuery {
  const { data, isPending, isError, fetchStatus } = useQuery(
    platformFeeRatesQueryOptions(readPlatformFeeRates)
  );

  // Exhaustive over the two things that can make the rates untrustworthy, BEFORE
  // any arm that exposes a number. Both discard cached data, because React Query
  // retains the last good `data` through a failed refetch AND through a paused
  // one — and these rates can be overwritten by the caller, so a stale value is
  // not a harmless placeholder here the way it is in the cart preview.
  //
  //   isError            a refetch failed; the cached rates may be out of date
  //   fetchStatus paused offline. With refetchOnMount:'always' a remount while
  //                      offline pauses WITH data still cached, so testing for
  //                      `data === undefined` here would miss the case that
  //                      matters most: an editor re-enabled on stale rates.
  if (isError) return { rates: null, state: 'unavailable' };
  if (fetchStatus === 'paused') return { rates: null, state: 'unavailable' };
  if (isPending) return { rates: null, state: 'loading' };
  if (data === null || data === undefined) return { rates: null, state: 'absent' };
  return { rates: data, state: 'ready' };
}

/** The fee rates for DISPLAY, with the cart-preview fallback baked in. */
export function usePlatformFeeRates(): PlatformFeeRates {
  const { data } = useQuery(platformFeeRatesQueryOptions(readPlatformFeeRates));
  return data ?? DEFAULT_PLATFORM_FEE_RATES;
}
