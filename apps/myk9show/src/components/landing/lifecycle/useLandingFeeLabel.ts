import { useQuery } from '@tanstack/react-query';
import { platformFeeRatesQueryOptions } from '@/hooks/queries/platformFeeRatesQuery';
import { formatPlatformFeeLabel } from '@/store/cartStore.helpers';

// The read (and with it the database client) is fetched on demand, not with the landing page's
// startup file (MYK9-2584), so the page paints without the client. The full app's idle preload
// fetches the same chunk later, so this costs no extra download.
const readLandingFeeRates = () =>
  import('@/hooks/queries/platformFeeRatesRead').then(module => module.readPlatformFeeRates());

/**
 * The live fee label ("7%"), or null until it has been read. Same query as the `/fees` page
 * (`usePlatformFeeRatesQuery`), never the compiled-in fallback printed as if it had been read
 * (MYK9-229). `enabled` is the section being near the viewport; a paused or failed read is null.
 */
export function useLandingFeeLabel(enabled: boolean): string | null {
  const { data, isError, fetchStatus } = useQuery({
    ...platformFeeRatesQueryOptions(readLandingFeeRates),
    enabled,
  });
  if (isError || fetchStatus === 'paused' || !data) return null;
  return formatPlatformFeeLabel(data);
}
