/**
 * One rule for "is this read current": it succeeded, is not a cached answer left after a failed
 * re-read, is not parked, and (for a server read) the device is online. A cached answer that fails
 * this rule may still be SHOWN, but a count built from it is a floor, never a calm total.
 */
export function isQueryCurrent(
  query: { isSuccess: boolean; isRefetchError: boolean; fetchStatus: string },
  isOnline = true
): boolean {
  return query.isSuccess && !query.isRefetchError && query.fetchStatus !== 'paused' && isOnline;
}
